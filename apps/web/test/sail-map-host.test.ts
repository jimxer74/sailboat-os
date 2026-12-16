import assert from "node:assert/strict";
import { test } from "node:test";
import { coastRingsToGeoJSON } from "../src/sail-map-geo.ts";
import { SAIL_MAP_DAY, SAIL_MAP_NIGHT, sailMapTheme } from "../src/sail-map-theme.ts";

test("sail map day theme uses gray land and cool water", () => {
  const day = sailMapTheme(false);
  assert.equal(day.land, SAIL_MAP_DAY.land);
  assert.equal(day.background, SAIL_MAP_DAY.background);
  assert.equal(day.background, day.water, "ocean is the style background");
  assert.ok(day.land !== "#efe6d2", "not the old cream land");
  assert.ok(day.background !== "#d5e4ec", "not the old cream water");
  assert.equal(sailMapTheme(true).land, SAIL_MAP_NIGHT.land);
});

test("coastRingsToGeoJSON closes open rings and skips stubs", () => {
  const geo = coastRingsToGeoJSON([
    [[20, 39], [20.1, 39], [20.1, 39.1]],
    [[1, 2]],
  ]);
  assert.equal(geo.features.length, 1);
  const ring = (geo.features[0].geometry as { type: "Polygon"; coordinates: [number, number][][] }).coordinates[0];
  assert.deepEqual(ring[0], [20, 39]);
  assert.deepEqual(ring.at(-1), [20, 39]);
  assert.equal(ring.length, 4);
});
