import assert from "node:assert/strict";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { INPUT_DIRS, INPUT_FILES, OUTPUT_FILES, ensureBuild, needsBuild, outputsAreStale } from "./ensure-build.mjs";

test("a missing or older dist is stale, and a newer dist is not", () => {
  assert.equal(outputsAreStale([10, 20], [20, 20, 20, null]), true);
  assert.equal(outputsAreStale([10, 30], [20, 20, 20, 20]), true);
  assert.equal(outputsAreStale([10, 20], [20, 21, 22, 23]), false);
  assert.equal(outputsAreStale([5], []), true);
});

test("ensureBuild runs the build when package-lock is newer than dist", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "sailboat-build-"));
  touch(root, INPUT_FILES, 1_000);
  for (const dir of INPUT_DIRS) touch(root, [path.join(dir, "index.ts")], 1_000);
  touch(root, OUTPUT_FILES, 2_000);
  const skipped = [];
  assert.equal(needsBuild(root), false);
  assert.equal(ensureBuild(root, () => {
    skipped.push("ran");
    return 0;
  }, () => skipped.push("logged")), false);
  assert.deepEqual(skipped, []);

  touch(root, ["package-lock.json"], 5_000);
  assert.equal(needsBuild(root), true);
  const logs = [];
  assert.equal(ensureBuild(root, () => 0, (line) => logs.push(line)), true);
  assert.match(logs[0], /Building Sailboat OS because dist is missing or older/);
  await rm(root, { recursive: true, force: true });
});

function touch(root, files, mtimeMs) {
  const when = new Date(mtimeMs);
  for (const file of files) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, "x");
    utimesSync(full, when, when);
  }
}
