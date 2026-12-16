import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  approxMbOf, computeFileDigests, packageChartPack, stampManifestDigests,
} from "./package-pack.mjs";

function writePack(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "base.pmtiles"), "base-bytes");
  writeFileSync(
    path.join(dir, "manifest.json"),
    JSON.stringify({
      name: "Ionian",
      bbox: [19, 38, 21, 40],
      maxzoom: 12,
      layers: ["base"],
      attribution: "© OpenStreetMap",
      licence: "ODbL",
      files: { base: "base.pmtiles" },
    }),
  );
}

test("approxMbOf rounds up to at least 1", () => {
  assert.equal(approxMbOf(100), 1);
  assert.equal(approxMbOf(2.4 * 1024 * 1024), 2);
});

test("stampManifestDigests writes file hashes and navigation disclaimer", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pkg-stamp-"));
  writePack(dir);
  const pack = await stampManifestDigests(dir, "ionian");
  const expected = createHash("sha256").update("base-bytes").digest("hex");
  assert.equal(pack.sha256.base, expected);
  assert.match(pack.attribution, /Not for navigation/i);
  const digests = await computeFileDigests(dir, pack.files);
  assert.equal(digests.base, expected);
});

test("packageChartPack zips via injected zipFn and writes catalog snippet", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pkg-pack-"));
  const outDir = mkdtempSync(path.join(tmpdir(), "pkg-out-"));
  writePack(dir);
  let zippedFrom = "";
  const result = await packageChartPack(dir, {
    id: "ionian",
    outDir,
    downloadUrl: "https://example.test/ionian.zip",
    zipFn: async (sourceDir, zipPath) => {
      zippedFrom = sourceDir;
      // Fake zip contents = marker; digest is of this file.
      writeFileSync(zipPath, "fake-zip-bytes");
    },
  });
  assert.match(zippedFrom.replace(/\\/g, "/"), /\/ionian$/);
  assert.equal(result.id, "ionian");
  assert.equal(result.sha256, createHash("sha256").update("fake-zip-bytes").digest("hex"));
  assert.equal(result.catalogSnippet.downloadUrl, "https://example.test/ionian.zip");
  assert.equal(result.catalogSnippet.sha256, result.sha256);
  const local = await packageChartPack(dir, {
    id: "ionian",
    outDir,
    stampDigests: false,
    zipFn: async (_sourceDir, zipPath) => writeFileSync(zipPath, "fake-zip-bytes-2"),
  });
  assert.equal(local.catalogSnippet.downloadUrl, "/charts/artifacts/ionian.zip");
  const snippet = JSON.parse(readFileSync(result.snippetPath, "utf8"));
  assert.equal(snippet.id, "ionian");
  assert.match(snippet.notes, /Not for navigation/i);
  // Manifest on disk was stamped.
  const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
  assert.ok(manifest.sha256.base);
});
