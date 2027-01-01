import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { bytesPath, cell, coveragePath, digest, withCoverage } from "../src/map/archive.js";
import { clip } from "../src/map/clip.js";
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
