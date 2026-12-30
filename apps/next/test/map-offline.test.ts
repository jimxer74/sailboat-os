import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { bytesPath, cell, coveragePath, digest, withCoverage } from "../src/map/archive.js";
import config from "../vite.config.js";

const location = (name: string) => new URL("../" + name, import.meta.url);
const read = (name: string) => readFileSync(location(name), "utf8");

test("only map.html may start a local worker and read its own origin", () => {
  const plugin = config.plugins![0] as { transformIndexHtml: (html: string, context: { path: string }) => { attrs: { content: string } }[] };
  const policy = (path: string) => plugin.transformIndexHtml("", { path })[0]!.attrs.content;
  const simulation = "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  for (const path of ["/", "/index.html", "/controls.html", "/nested/map.html"]) assert.equal(policy(path), simulation);
  assert.equal(policy("/map.html"), simulation.replace("connect-src 'none'", "connect-src 'self'") + "; worker-src 'self'");
  assert.match(read("map.html"), /Not for navigation/);
});

test("viewer entry and local assets are bounded and the overview matches its pinned transform", () => {
  assert.deepEqual(readdirSync(location("public/map/")), ["NOTICE.txt"]);
  assert.deepEqual(readdirSync(location("src/map/")).sort(), ["archive.ts","land.json","main.ts","map.css","shared.ts","viewer.ts"]);
  const land = read("src/map/land.json").trim() + "\n";
  assert.equal(createHash("sha256").update(land).digest("hex"), "993a13809a6408a04561104fbb5bb84dee2cdf7c4eff7517f038d58a9dfe16b7");
  assert.equal(JSON.parse(land).length, 127);
  const imports = new Set(["maplibre-gl","maplibre-gl/dist/maplibre-gl-worker.mjs?url",
    "maplibre-gl/dist/maplibre-gl.css","pmtiles","./land.json","./viewer.js","./archive.js","./map.css","./shared.js"]);
  assert.equal(coveragePath, "/map-source/v1/coverage");
  assert.equal(bytesPath, "/map-source/v1/ionian/" + digest);
  for (const file of ["map.html","src/map/viewer.ts","src/map/main.ts","src/map/archive.ts","src/map/map.css","src/map/shared.ts"]) {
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
