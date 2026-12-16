import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boundsFromPoints, holdCancelledByMove, lineFromPoints, pointsToFeatureCollection,
} from "../src/voyage-wizard-ml-map.ts";
import { MOVE_TOLERANCE } from "../src/voyage-wizard-map.ts";

test("lineFromPoints builds a LineString for two or more pins", () => {
  assert.equal(lineFromPoints([]).features.length, 0);
  assert.equal(lineFromPoints([{ latitude: 39, longitude: 20 }]).features.length, 0);
  const line = lineFromPoints([
    { latitude: 38.93, longitude: 20.68 },
    { latitude: 39.65, longitude: 19.88 },
  ]);
  assert.equal(line.features.length, 1);
  const geom = line.features[0].geometry as { type: string; coordinates: [number, number][] };
  assert.equal(geom.type, "LineString");
  assert.deepEqual(geom.coordinates[0], [20.68, 38.93]);
  assert.deepEqual(geom.coordinates[1], [19.88, 39.65]);
});

test("boundsFromPoints pads a single point and spans a pair", () => {
  assert.equal(boundsFromPoints([]), undefined);
  const one = boundsFromPoints([{ latitude: 39, longitude: 20 }])!;
  assert.ok(one[0][0] < 20 && one[1][0] > 20);
  const two = boundsFromPoints([
    { latitude: 38, longitude: 19 },
    { latitude: 40, longitude: 21 },
  ])!;
  assert.deepEqual(two, [[19, 38], [21, 40]]);
});

test("holdCancelledByMove matches SVG map tolerance", () => {
  assert.equal(holdCancelledByMove(0, 0), false);
  assert.equal(holdCancelledByMove(MOVE_TOLERANCE, 0), false);
  assert.equal(holdCancelledByMove(MOVE_TOLERANCE + 1, 0), true);
});

test("pointsToFeatureCollection maps detour / choice pins", () => {
  const geo = pointsToFeatureCollection([{ latitude: 39.1, longitude: 20.2 }]);
  assert.equal(geo.features.length, 1);
  assert.equal(geo.features[0].geometry.type, "Point");
  assert.deepEqual(
    (geo.features[0].geometry as { coordinates: number[] }).coordinates,
    [20.2, 39.1],
  );
});
