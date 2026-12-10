import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseByteRange } from "./byte-range.mjs";
import { discoverPacks } from "./charts-index.mjs";

test("byte ranges cover a slice, a suffix, and a range the file cannot satisfy", () => {
  assert.equal(parseByteRange(undefined, 100), null);
  assert.deepEqual(parseByteRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseByteRange("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange("bytes=-5", 100), { start: 95, end: 99 });
  assert.deepEqual(parseByteRange("bytes=0-500", 100), { start: 0, end: 99 });
  assert.equal(parseByteRange("bytes=100-110", 100).unsatisfiable, true);
  assert.equal(parseByteRange("bytes=junk", 100).unsatisfiable, true);
});

test("a chart directory is discovered from manifest files", () => {
  const root = mkdtempSync(path.join(tmpdir(), "charts-"));
  const ionian = path.join(root, "ionian");
  const broken = path.join(root, "notes");
  writeFileSync(path.join(root, "readme.txt"), "not a pack");
  mkdirSync(ionian);
  mkdirSync(broken);
  writeFileSync(path.join(broken, "manifest.json"), "{");
  writeFileSync(
    path.join(ionian, "manifest.json"),
    JSON.stringify({
      name: "Ionian",
      bbox: [19.4, 38, 21.3, 39.6],
      maxzoom: 14,
      layers: ["base", "seamarks", "contours"],
      attribution: "test",
      built: "2026-12-10",
      files: { base: "base.pmtiles", seamarks: "../secret" },
    }),
  );
  const packs = discoverPacks(root);
  assert.equal(packs.length, 1);
  assert.equal(packs[0].id, "ionian");
  assert.equal(packs[0].name, "Ionian");
  assert.equal(packs[0].maxzoom, 14);
  assert.deepEqual(packs[0].files, { base: "base.pmtiles" });
  assert.equal(discoverPacks(path.join(root, "missing")).length, 0);
});

test("the static server answers a range with 206", async () => {
  const { createReadStream, statSync } = await import("node:fs");
  const file = path.join(mkdtempSync(path.join(tmpdir(), "range-")), "blob.bin");
  writeFileSync(file, "abcdefghijklmnopqrstuvwxyz");
  const server = createServer((request, response) => {
    const size = statSync(file).size;
    const range = parseByteRange(request.headers.range, size);
    if (range?.unsatisfiable) {
      response.writeHead(416, { "content-range": `bytes */${size}` });
      response.end();
      return;
    }
    if (range) {
      response.writeHead(206, {
        "content-type": "application/octet-stream",
        "accept-ranges": "bytes",
        "content-range": `bytes ${range.start}-${range.end}/${size}`,
        "content-length": range.end - range.start + 1,
      });
      createReadStream(file, { start: range.start, end: range.end }).pipe(response);
      return;
    }
    response.writeHead(200);
    createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const response = await fetch(`http://127.0.0.1:${port}/blob.bin`, { headers: { range: "bytes=0-3" } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 0-3/26");
  assert.equal(await response.text(), "abcd");
  server.close();
});
