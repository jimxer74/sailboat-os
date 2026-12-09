import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apparentWindFromTrue,
  degreesToRadians,
  knotsToMetersPerSecond,
  metersPerSecondToKnots,
  radiansToDegrees,
  trueWindFromApparent,
  wrapDegrees,
} from "../src/units.ts";

test("converts speed and angle between SI and display units", () => {
  assert.ok(Math.abs(metersPerSecondToKnots(1) - 1.943844) < 1e-5);
  assert.ok(Math.abs(knotsToMetersPerSecond(1) - 1852 / 3600) < 1e-9);
  assert.ok(Math.abs(metersPerSecondToKnots(knotsToMetersPerSecond(12.4)) - 12.4) < 1e-9);
  assert.equal(radiansToDegrees(Math.PI / 2), 90);
  assert.ok(Math.abs(degreesToRadians(180) - Math.PI) < 1e-12);
  assert.equal(wrapDegrees(190), -170);
  assert.equal(wrapDegrees(-190), 170);
  assert.equal(wrapDegrees(540), 180);
});

test("true wind on the nose is apparent wind minus boat speed", () => {
  const wind = trueWindFromApparent(0, 10, 4);
  assert.ok(Math.abs(wind.twaRad) < 1e-9);
  assert.ok(Math.abs(wind.twsMps - 6) < 1e-9);
});

test("a stopped boat feels the true wind as apparent wind", () => {
  const awa = degreesToRadians(-35);
  const wind = trueWindFromApparent(awa, 7.5, 0);
  assert.ok(Math.abs(wind.twaRad - awa) < 1e-9);
  assert.ok(Math.abs(wind.twsMps - 7.5) < 1e-9);
});

test("starboard apparent wind resolves to a true angle further aft", () => {
  const awa = degreesToRadians(40);
  const wind = trueWindFromApparent(awa, 8, 3);
  assert.ok(wind.twaRad > awa, "true wind should be aft of the apparent wind while sailing");
  assert.ok(wind.twsMps > 0);
  const back = apparentWindFromTrue(wind.twaRad, wind.twsMps, 3);
  assert.ok(Math.abs(back.twaRad - awa) < 1e-9);
  assert.ok(Math.abs(back.twsMps - 8) < 1e-9);
});

test("port and starboard are mirrors", () => {
  const starboard = trueWindFromApparent(degreesToRadians(25), 6, 2);
  const port = trueWindFromApparent(degreesToRadians(-25), 6, 2);
  assert.ok(Math.abs(port.twaRad + starboard.twaRad) < 1e-9);
  assert.ok(Math.abs(port.twsMps - starboard.twsMps) < 1e-9);
});
