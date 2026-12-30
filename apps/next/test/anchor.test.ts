import assert from "node:assert/strict";
import { test } from "node:test";
import { haversineM, watchRadiusM } from "../../../services/alarm-engine/src/geo.js";
import { changeRadius, circleRadiusM, currentPosition, startWatch, viewAnchor } from "../src/anchor.js";
import { bearingDeg, distanceM, isInside, outlineOf, placeOf, positionAt, type Place } from "../src/angle.js";
import type { Evidence } from "../src/evidence.js";
import { anchorReachM } from "../src/scene.js";

const NOW = 1_000_000_000;
const MINUTE = 60_000;
const DROP = { latDeg: 38.4, lonDeg: 20.6 };
const fix = (place: Place, ageMs = 0) => ({ observedAt: NOW - ageMs, ...positionAt(DROP, place) });
const view = (changes: Partial<Evidence>) =>
  viewAnchor({ now: NOW, position: null, track: [], anchor: { ...DROP, state: "on" as const, rode: { rodeM: 35, toleranceM: 10 }, radiusM: null }, ais: [], instruments: { depth: { value: 5, observedAt: NOW } }, ...changes } as unknown as Evidence, 20 * MINUTE);

test("the circle and distances agree with v0.1's anchor alarm", () => {
  for (const rode of [0, 5, 35, 80]) for (const depth of [null, 0, 4.8, 5, 40]) assert.ok(Math.abs(circleRadiusM(rode, depth, 10) - watchRadiusM(rode, depth, 10)) < 1e-9);
  for (const place of [[30, 0], [0, -45], [-200, 150]] as Place[]) {
    const there = positionAt(DROP, place);
    const old = haversineM({ latitude: DROP.latDeg, longitude: DROP.lonDeg }, { latitude: there.latDeg, longitude: there.lonDeg });
    assert.ok(Math.abs(old - distanceM([0, 0], place)) < 0.05);
    assert.ok(distanceM(placeOf(DROP, there), place) < 0.001);
  }
  assert.deepEqual([[0, 1], [1, 0], [0, -1], [-1, 0]].map((place) => bearingDeg([0, 0], place as unknown as Place)), [0, 90, 180, 270]);
});

test("inside, outside, no position and no watch are told apart", () => {
  assert.equal(view({ position: fix([0, 44]) }).state, "inside");
  assert.equal(view({ position: fix([0, 45]) }).state, "outside");
  assert.equal(view({ position: fix([0, 10], 21 * MINUTE) }).state, "no-position");
  assert.equal(view({}).state, "no-position");
  assert.equal(view({ position: fix([0, 10]), anchor: null }).state, "not-set");
});

test("the alarm can be paused, turned off, resized and started again", () => {
  const set = { ...DROP, state: "on" as const, rode: { rodeM: 35, toleranceM: 10 }, radiusM: null };
  const position = fix([0, 100]);
  assert.equal(view({ position, anchor: { ...set, state: "paused" } }).state, "paused");
  const off = view({ position, anchor: { ...set, state: "off" } });
  assert.deepEqual([off.state, off.radiusM, off.distanceM], ["not-set", null, null]);
  assert.equal(view({ position, anchor: { ...set, radiusM: 120 } }).state, "inside");
  assert.deepEqual([changeRadius(44.4, 1), changeRadius(44.4, -1), changeRadius(45, 1), changeRadius(10, -1), changeRadius(300, 1)], [45, 40, 50, 10, 300]);
  assert.deepEqual(startWatch({ ...set, state: "off" }, position), set, "the anchor has not moved");
  const fresh = startWatch(null, position)!;
  assert.deepEqual([fresh.latDeg, fresh.state], [position.latDeg, "on"]);
  assert.equal(startWatch(null, null), null, "not without a position");
});

test("the area covered is the outline of measured positions, and holds all of them", () => {
  const square: Place[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual(new Set(outlineOf([...square, [5, 5], [5, 0], [2, 7]]).map(String)), new Set(square.map(String)));
  assert.deepEqual([outlineOf([]), outlineOf([[1, 2]])], [[], [[1, 2]]]);
  const been: Place[] = Array.from({ length: 60 }, (_, n) => [Math.sin(n * 7) * 30, Math.cos(n * 5) * 40]);
  const { covered } = view({ track: been.map((place) => fix(place)) });
  const grown = covered.map(([east, north]): Place => [east * 1.001, north * 1.001]);
  for (const place of been) assert.ok(isInside(place, grown));
  assert.equal(view({ track: [fix([5, 5]), { observedAt: NOW, latDeg: 99_999, lonDeg: 0 }] }).covered.length, 1, "nonsense is left out");
  assert.ok(anchorReachM(view({ track: [fix([0, 0]), fix([0, 300])] })) > 300, "the whole area is in view");
});

test("an unknown depth gives the widest circle and is said", () => {
  const { radiusM, depthKnown } = view({ position: fix([0, 10]), instruments: { depth: null } as unknown as Evidence["instruments"] });
  assert.deepEqual([radiusM, depthKnown], [45, false]);
});

test("a position that is old, from the future or impossible is not used", () => {
  const read = (position: Evidence["position"]) => currentPosition({ now: NOW, position }, MINUTE);
  assert.ok(read(fix([0, 0])));
  assert.equal(read(fix([0, 0], MINUTE + 1)), null);
  assert.equal(read(fix([0, 0], -1)), null);
  assert.equal(read({ observedAt: NOW, latDeg: 99_999, lonDeg: 0 }), null);
  assert.equal(read(null), null);
});

test("AIS boats are measured from the yacht, greyed after 3 minutes and dropped after 10", () => {
  const heard = (name: string, place: Place, ageMs: number) => ({ name, headingDeg: 0, ...fix(place, ageMs) });
  const { neighbours } = view({ position: fix([0, 30]), ais: [heard("Far", [0, 530], 0), heard("Near", [40, 30], 3 * MINUTE), heard("Lost", [5, 5], 10 * MINUTE)] });
  assert.deepEqual(neighbours.map(({ name, old, ...at }) => [name, old, Math.round(at.distanceM), Math.round(at.bearingDeg)]), [["Near", true, 40, 90], ["Far", false, 500, 0]]);
});

test("the map always includes the circle and the yacht, but a far boat does not shrink it", () => {
  const far = [{ name: "Far", headingDeg: 0, ...fix([0, 5000]) }];
  assert.ok(anchorReachM(view({ position: fix([0, 200]) })) > 200);
  assert.equal(anchorReachM(view({ position: fix([0, 30]), ais: far })), anchorReachM(view({ position: fix([0, 30]) })));
});
