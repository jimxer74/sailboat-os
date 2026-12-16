import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { discoverPacks, isSafePackId, normalizeSha256 } from "./charts-index.mjs";
import {
  artifactPathFromUrl, downloadPackToInbox, installFromInbox, listInbox, promotePackDir,
  resolvePackDownloadUrl, sha256File, stageArtifactToInbox, validatePackDir, verifyFileSha256,
  verifyPackFileHashes,
} from "./charts-install.mjs";

function writePack(dir, id, files = { base: "base.pmtiles" }) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "manifest.json"),
    JSON.stringify({
      name: id[0].toUpperCase() + id.slice(1),
      bbox: [19, 38, 21, 40],
      maxzoom: 12,
      layers: ["base"],
      attribution: "test",
      files,
    }),
  );
  for (const file of Object.values(files)) {
    writeFileSync(path.join(dir, file), "pmtiles-stub");
  }
}

test("isSafePackId rejects reserved and path-like names", () => {
  assert.equal(isSafePackId("ionian"), true);
  assert.equal(isSafePackId("inbox"), false);
  assert.equal(isSafePackId("../x"), false);
  assert.equal(isSafePackId(".staging"), false);
});

test("discoverPacks skips inbox, artifacts, and staging folders", () => {
  const root = mkdtempSync(path.join(tmpdir(), "charts-disc-"));
  writePack(path.join(root, "ionian"), "ionian");
  writePack(path.join(root, "inbox"), "inbox");
  writePack(path.join(root, "artifacts"), "artifacts");
  mkdirSync(path.join(root, ".staging"), { recursive: true });
  writePack(path.join(root, ".staging", "fake"), "fake");
  const packs = discoverPacks(root);
  assert.deepEqual(packs.map((p) => p.id), ["ionian"]);
});

test("resolvePackDownloadUrl and artifactPathFromUrl", () => {
  assert.equal(resolvePackDownloadUrl("https://x.test/a.zip"), "https://x.test/a.zip");
  assert.equal(
    resolvePackDownloadUrl("/charts/artifacts/sicily.zip", "http://127.0.0.1:8080"),
    "http://127.0.0.1:8080/charts/artifacts/sicily.zip",
  );
  const root = mkdtempSync(path.join(tmpdir(), "art-"));
  assert.equal(
    artifactPathFromUrl(root, "/charts/artifacts/sicily.zip"),
    path.join(root, "sicily.zip"),
  );
  assert.equal(artifactPathFromUrl(root, "/charts/artifacts/../secret"), null);
});

test("stageArtifactToInbox copies zip and checks sha256", async () => {
  const charts = mkdtempSync(path.join(tmpdir(), "charts-art-"));
  const artifacts = path.join(charts, "artifacts");
  mkdirSync(artifacts, { recursive: true });
  const zip = path.join(artifacts, "demo.zip");
  writeFileSync(zip, "zip-bytes");
  const digest = createHash("sha256").update("zip-bytes").digest("hex");
  const bad = await stageArtifactToInbox(charts, "demo", zip, { expectedSha256: "0".repeat(64) });
  assert.equal(bad.ok, false);
  const ok = await stageArtifactToInbox(charts, "demo", zip, { expectedSha256: digest });
  assert.equal(ok.ok, true);
  assert.equal(listInbox(charts).map((i) => i.name).join(), "demo.zip");

  const viaUrl = await downloadPackToInbox(charts, "demo2", "/charts/artifacts/demo.zip", {
    artifactsDir: artifacts,
    expectedSha256: digest,
  });
  assert.equal(viaUrl.ok, true);
});

test("validatePackDir requires manifest and tile files", () => {
  const root = mkdtempSync(path.join(tmpdir(), "charts-val-"));
  const dir = path.join(root, "sicily");
  mkdirSync(dir);
  writeFileSync(path.join(dir, "manifest.json"), "{");
  assert.equal(validatePackDir(dir, "sicily").ok, false);

  writePack(dir, "sicily");
  assert.equal(validatePackDir(dir, "sicily").ok, true);

  writePack(dir, "sicily", { base: "missing.pmtiles" });
  // overwrite manifest to point at a missing file without creating it
  writeFileSync(
    path.join(dir, "manifest.json"),
    JSON.stringify({
      name: "Sicily",
      bbox: [12, 36, 16, 39],
      maxzoom: 12,
      layers: ["base"],
      files: { base: "nope.pmtiles" },
    }),
  );
  assert.match(validatePackDir(dir, "sicily").error, /Missing file/);
});

test("promotePackDir stages then installs without leaving a half pack", async () => {
  const charts = mkdtempSync(path.join(tmpdir(), "charts-prom-"));
  const source = mkdtempSync(path.join(tmpdir(), "pack-src-"));
  writePack(source, "sicily");
  const result = await promotePackDir(charts, source, "sicily");
  assert.equal(result.ok, true);
  assert.equal(discoverPacks(charts).length, 1);
  assert.equal(discoverPacks(charts)[0].id, "sicily");

  const again = await promotePackDir(charts, source, "sicily");
  assert.equal(again.ok, false);
  assert.match(again.error, /already installed/);
});

test("normalizeSha256 and file digest verification", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "charts-hash-"));
  const file = path.join(root, "base.pmtiles");
  writeFileSync(file, "pmtiles-stub");
  const digest = createHash("sha256").update("pmtiles-stub").digest("hex");
  assert.equal(normalizeSha256(`SHA256:${digest.toUpperCase()}`), digest);
  assert.equal(await sha256File(file), digest);
  assert.equal((await verifyFileSha256(file, digest)).ok, true);
  assert.equal((await verifyFileSha256(file, "0".repeat(64))).ok, false);

  writePack(root, "ionian");
  const good = createHash("sha256").update(readFileSync(path.join(root, "base.pmtiles"))).digest("hex");
  writeFileSync(
    path.join(root, "manifest.json"),
    JSON.stringify({
      name: "Ionian",
      bbox: [19, 38, 21, 40],
      maxzoom: 12,
      layers: ["base"],
      files: { base: "base.pmtiles" },
      sha256: { base: good },
    }),
  );
  const pack = validatePackDir(root, "ionian").pack;
  assert.equal((await verifyPackFileHashes(root, pack)).ok, true);
  writeFileSync(
    path.join(root, "manifest.json"),
    JSON.stringify({
      name: "Ionian",
      bbox: [19, 38, 21, 40],
      maxzoom: 12,
      layers: ["base"],
      files: { base: "base.pmtiles" },
      sha256: { base: "0".repeat(64) },
    }),
  );
  const bad = validatePackDir(root, "ionian").pack;
  assert.match((await verifyPackFileHashes(root, bad)).error, /Checksum mismatch/);
});

test("installFromInbox promotes a folder and moves it to inbox/.done", async () => {
  const charts = mkdtempSync(path.join(tmpdir(), "charts-inb-"));
  const inbox = path.join(charts, "inbox", "aegean-west");
  writePack(inbox, "aegean-west");
  assert.equal(listInbox(charts).length, 1);

  const result = await installFromInbox(charts);
  assert.equal(result.installed.length, 1);
  assert.equal(result.installed[0].id, "aegean-west");
  assert.equal(result.errors.length, 0);
  assert.equal(listInbox(charts).length, 0);
  assert.equal(discoverPacks(charts).map((p) => p.id).join(), "aegean-west");
  const doneNames = readdirSync(path.join(charts, "inbox", ".done"));
  assert.ok(doneNames.some((name) => name.includes("aegean-west")));
});
