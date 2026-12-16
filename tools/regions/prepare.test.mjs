import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  bboxInside, chartStatus, checkCoast, loadRegionManifest,
} from "./prepare.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("greece-aegean manifest loads", () => {
  const manifest = loadRegionManifest(path.join(root, "tools/regions/greece-aegean.json"));
  assert.equal(manifest.id, "greece-aegean");
  assert.ok(manifest.packs.some(p => p.id === "crete"));
  assert.ok(manifest.packs.some(p => p.id === "peloponnese"));
});

test("bboxInside and coast check against Mediterranean", async () => {
  assert.equal(bboxInside({ west: -6, south: 29, east: 37, north: 47 }, [21, 36, 24, 38]), true);
  assert.equal(bboxInside({ west: -6, south: 29, east: 37, north: 47 }, [0, 60, 1, 61]), false);
  const manifest = loadRegionManifest(path.join(root, "tools/regions/greece-aegean.json"));
  const coast = await checkCoast(manifest, [
    { name: "Mediterranean", west: -6, south: 29, east: 37, north: 47 },
  ]);
  assert.equal(coast.ok, true);
  assert.deepEqual(coast.regions, ["Mediterranean"]);
});

test("chartStatus reports missing packs without throwing", () => {
  const manifest = loadRegionManifest(path.join(root, "tools/regions/greece-aegean.json"));
  const status = chartStatus(manifest, path.join(root, "data/charts-missing"));
  assert.equal(status.length, manifest.packs.length);
  assert.equal(status.every(s => s.installed === false), true);
  assert.match(status[0].buildCmd, /build-pack\.sh/);
});
