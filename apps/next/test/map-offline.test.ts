import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { bytesPath, cell, coveragePath, digest, withCoverage } from "../src/map/archive.js";
import { clip, isCut, partsOf, thin } from "../src/map/clip.js";
import config, { workerPolicy } from "../vite.config.js";

const location = (name: string) => new URL("../" + name, import.meta.url);
const read = (name: string) => readFileSync(location(name), "utf8");

test("only the map page and the app may read their own origin and start a local worker", () => {
  const plugin = config.plugins![0] as { transformIndexHtml: (html: string, context: { path: string }) => { attrs: { content: string } }[] };
  const policy = (path: string) => plugin.transformIndexHtml("", { path })[0]!.attrs.content;
  const simulation = "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  for (const path of ["/", "/controls.html", "/nested/map.html", "/nested/index.html"]) assert.equal(policy(path), simulation);
  assert.equal(policy("/index.html"), simulation.replace("connect-src 'none'", "connect-src 'self'") + "; worker-src 'self'");
  assert.equal(policy("/map.html"), simulation.replace("connect-src 'none'", "connect-src 'self'") + "; worker-src 'self'");
  assert.match(read("map.html"), /Not for navigation/);
});

test("viewer entry and local assets are bounded and the overview matches its pinned transform", () => {
  assert.deepEqual(readdirSync(location("public/map/")), ["NOTICE.txt"]);
  assert.deepEqual(readdirSync(location("src/map/")).sort(), ["archive.ts","clip.ts","embed.ts","land.json","main.ts","map.css","plan-map.ts","renderer.ts","shared.ts","viewer.ts"]);
  const land = read("src/map/land.json").trim() + "\n";
  assert.equal(createHash("sha256").update(land).digest("hex"), "993a13809a6408a04561104fbb5bb84dee2cdf7c4eff7517f038d58a9dfe16b7");
  assert.equal(JSON.parse(land).length, 127);
  const imports = new Set(["maplibre-gl","maplibre-gl/dist/maplibre-gl-worker.mjs?url",
    "maplibre-gl/dist/maplibre-gl.css","pmtiles","./land.json","./viewer.js","./archive.js","./map.css","./shared.js","./renderer.js","./plan-map.js","./clip.js","./embed.js","../hold.js"]);
  assert.equal(coveragePath, "/map-source/v1/coverage");
  assert.equal(bytesPath, "/map-source/v1/ionian/" + digest);
  for (const file of ["map.html","src/map/viewer.ts","src/map/main.ts","src/map/archive.ts","src/map/map.css","src/map/shared.ts","src/map/renderer.ts","src/map/plan-map.ts","src/map/clip.ts","src/map/embed.ts"]) {
    let source = read(file);
    if (file === "src/map/shared.ts") {
      assert.match(source, /mode: "same-origin", credentials: "omit", redirect: "error"/);
      for (const path of ["coveragePath","bytesPath"]) {
        const allowed = "fetch(" + path + ", { ...local,";
        assert.ok(source.includes(allowed));
        source = source.replace(allowed, "");
      }
    }
    assert.doesNotMatch(source, /https?:\/\/(?!www\.w3\.org\/2000\/svg)|\b(fetch|WebSocket|XMLHttpRequest|EventSource|sendBeacon|geolocation|localStorage|indexedDB)\b|@import|url\(/);
    for (const [,name] of source.matchAll(/(?:from |import |import\()["']([^"']+)["']/g))
      assert.ok(imports.has(name!), name);
  }
});

test("only complete Ionian cells inside the envelope can request local detail", () => {
  assert.deepEqual(cell("localmap://ionian/10/570/392"), [10,570,392]);
  for (const url of ["https://example.invalid/10/570/392","localmap://other/10/570/392",
    "localmap://ionian/10/570/392?x", "localmap://ionian/10/570/392/..",
    "localmap://ionian/7/71/49","localmap://ionian/15/18262/12546",
    "localmap://ionian/10/567/392","localmap://ionian/10/0/0"]) assert.equal(cell(url),null);
  for (const payload of [undefined, new ArrayBuffer(0)]) assert.equal(withCoverage(payload,10).byteLength,0);
  const original = Uint8Array.of(26,0);
  const tile = new Uint8Array(withCoverage(original.buffer,10));
  assert.deepEqual(tile.slice(0,2), original);
  assert.equal(tile[2],26);
  assert.equal(tile[3],tile.length-4);
  assert.equal(tile[22],10);
});

test("the map in Plan reads no archive and has no way to ask for anything", () => {
  for (const file of ["plan-map.ts", "embed.ts", "clip.ts", "renderer.ts"]) assert.doesNotMatch(read("src/map/" + file), /shared|archive|pmtiles|addProtocol|coveragePath|bytesPath|tiles:/, file);
});

test("the server allows the one worker file to the app, and nothing at all to the worker", () => {
  const ask = (url: string, host: string | undefined, files = ["index-a1.js", "maplibre-gl-worker-Ab_1-x.mjs"]) => {
    let value: unknown = null;
    let passed = false;
    workerPolicy(() => files)({ url, headers: { host } } as never, { setHeader: (_: string, text: string) => (value = text) } as never, () => (passed = true));
    assert.ok(passed);
    return value;
  };
  const worker = "/assets/maplibre-gl-worker-Ab_1-x.mjs";
  assert.equal(ask("/", "127.0.0.1:5180"), "worker-src http://127.0.0.1:5180" + worker + "; connect-src http://127.0.0.1:5180/weather-archive/ http://127.0.0.1:5180/land-source/v1/");
  assert.equal(ask("/index.html?x", "192.168.1.3:5182"), "worker-src http://192.168.1.3:5182" + worker + "; connect-src http://192.168.1.3:5182/weather-archive/ http://192.168.1.3:5182/land-source/v1/");
  assert.equal(ask(worker, "127.0.0.1:5180"), "default-src 'none'");
  for (const host of [undefined, "example.invalid", "127.0.0.1; script-src *", "a b"]) assert.equal(ask("/", host), "worker-src 'none'; connect-src 'none'");
  assert.equal(ask("/", "localhost:5180", []), "worker-src 'none'; connect-src http://localhost:5180/weather-archive/ http://localhost:5180/land-source/v1/", "nor when the file is not there");
  assert.equal(ask("/", "localhost:5180", ["maplibre-gl-worker-a.mjs", "maplibre-gl-worker-b.mjs"]), "worker-src 'none'; connect-src http://localhost:5180/weather-archive/ http://localhost:5180/land-source/v1/");
  assert.equal(ask("/controls.html", "127.0.0.1:5180"), null);
});

test("the detailed coastline is cut at the edge of what is known", () => {
  const box = [0, 0, 10, 10] as const;
  const inside = [[2, 2], [4, 2], [4, 4], [2, 2]] as const;
  assert.deepEqual(clip(inside, box), inside);
  assert.deepEqual(clip([[20, 20], [30, 20], [30, 30], [20, 20]], box), []);
  const across = clip([[5, 5], [15, 5], [15, 8], [5, 8], [5, 5]], box);
  assert.deepEqual([Math.min(...across.map(([x]) => x)), Math.max(...across.map(([x]) => x)), Math.min(...across.map(([, y]) => y)), Math.max(...across.map(([, y]) => y))], [5, 10, 5, 8]);
  assert.deepEqual(across[0], across.at(-1));
  const around = clip([[-5, -5], [15, -5], [15, 15], [-5, 15], [-5, -5]], box);
  assert.equal(new Set(around.map(String)).size, 4, "land all round fills the box");
});

test("a cut in the source is no shore, at any latitude, and a real straight shore is", () => {
  // As they are in the kept cells: the farther north, the wider in longitude.
  for (const [lon, lat] of [[22.99936, 38.2], [23.00064, 38.2], [6.0009, 59.2], [-9.00064, 38.6], [18.0011, 62.9]] as const) assert.ok(isCut([lon, lat], [lon, lat + 0.2]), `${lon} ${lat}`);
  assert.ok(isCut([22.3, 38.0005], [22.7, 38.0005]));
  assert.ok(isCut([22.3, -38.0005], [22.7, -38.0005]));
  assert.ok(!isCut([22.3, 38.0011], [22.7, 38.0011]), "latitude does not widen");
  assert.ok(!isCut([23.00064, 2.2], [23.00064, 2.4]), "nor longitude at the equator");
  assert.ok(!isCut([103.64, 1.26], [103.61, 1.26]));
  assert.ok(!isCut([23.0006, 38.2], [24.0006, 38.2]), "two cuts are not one");
});

test("cells beside each other are drawn whole, each outline once, and with no shore between them", () => {
  const left = [[22.5, 38.2], [23.00064, 38.2], [23.00064, 38.6], [22.5, 38.6], [22.5, 38.2]] as const;
  const right = [[22.99936, 38.2], [23.5, 38.2], [23.5, 38.6], [22.99936, 38.6], [22.99936, 38.2]] as const;
  // Each cell of the source has every outline that touches it.
  const [a, b] = [[22, 38, 23, 39], [23, 38, 24, 39]].map((area) => partsOf({ area: area as [number, number, number, number], rings: [left, right] }));
  assert.deepEqual([a!.rings, b!.rings], [[left], [right]], "they overlap, so nothing shows between them");
  for (const { shores } of [a!, b!]) for (const shore of shores) for (let i = 1; i < shore.length; i++) assert.ok(!(Math.abs(shore[i]![0] - 23) < 0.001 && Math.abs(shore[i - 1]![0] - 23) < 0.001));
  assert.equal(a!.shores.flat().length, 5, "the rest of the outline is there");
  const other = partsOf({ area: [22.6, 38.1, 22.8, 38.5], rings: [left] });
  assert.deepEqual(other.rings[0]!.map(([x]) => x).sort().at(-1), 22.8, "another area is still cut at its edge");
  assert.ok(other.shores.every((shore) => shore.every(([, y]) => y === 38.2)), "and that edge is no shore");
});

test("thinning only takes away what cannot be seen", () => {
  const coast = Array.from({ length: 4000 }, (_, i) => [20 + i * 2e-5, 39 + Math.sin(i / 90) * 0.004] as const);
  const drawn = thin(coast);
  assert.ok(drawn.length < 1000 && drawn[0] === coast[0] && drawn.at(-1) === coast.at(-1));
  const [east, north] = [111_320 * Math.cos((39 * Math.PI) / 180), 110_574];
  for (const [x, y] of coast) assert.ok(drawn.some(([x1, y1], i) => {
    const [x0, y0] = drawn[i - 1] ?? [x1, y1], dx = (x1 - x0) * east, dy = (y1 - y0) * north, px = (x - x0) * east, py = (y - y0) * north;
    const part = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - dx * part, py - dy * part) < 3;
  }), `${x} ${y}`);
  const islet = [[20, 39], [20.00001, 39], [20.00001, 39.00001], [20, 39.00001], [20, 39]] as const;
  assert.deepEqual(thin(islet), islet, "the smallest islet stays");
  const spit = [[20, 39], [20.001, 39], [20.002, 39], [20.001, 39.000001], [20, 39.000002], [20, 39.01], [20, 39]] as const;
  assert.ok(thin(spit).some(([x]) => x === 20.002), "and so does the end of a spit");
});
