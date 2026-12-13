import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_AIS_LIMITS, evaluateAis } from "../src/ais.ts";
import { compareWithReference, haversineDistanceM, propagate, referenceCpa, type ReferenceVessel } from "../src/watchkeeper-reference.ts";

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const BASE = { latitude: 38.9, longitude: 20.5 };
const R = 6_371_000;

function at(northM: number, eastM: number) {
  const latitude = BASE.latitude + (northM / R) / DEG;
  const longitude = BASE.longitude + (eastM / (R * Math.cos(BASE.latitude * DEG))) / DEG;
  return { latitude, longitude };
}

function vessel(northM: number, eastM: number, cogDeg: number, sogKn: number): ReferenceVessel {
  return { ...at(northM, eastM), cogRad: cogDeg * DEG, sogMps: sogKn * KN };
}

function ais(own: ReferenceVessel, target: ReferenceVessel) {
  const now = 1_700_000_000_000;
  const [track] = evaluateAis(
    [{ id: "t", ...target, updatedAt: now }],
    { ...own, fixAt: now },
    DEFAULT_AIS_LIMITS,
    now,
  );
  return track;
}

// Hand-worked cases. Values are from relative-motion geometry on paper, not from either implementation.
const CASES = [
  { name: "head-on", own: vessel(0, 0, 0, 6), target: vessel(2 * 1852, 0, 180, 6), cpaM: 0, tcpaS: 600 },
  { name: "crossing from starboard", own: vessel(0, 0, 0, 6), target: vessel(0, 1852, 270, 6), cpaM: 926 * Math.SQRT2, tcpaS: 300 },
  { name: "overtaking", own: vessel(0, 0, 0, 7), target: vessel(926, 0, 0, 4), cpaM: 0, tcpaS: 600 },
];

for (const item of CASES) {
  test(`AIS CPA/TCPA matches the hand-worked ${item.name} case and the independent reference`, () => {
    const track = ais(item.own, item.target);
    assert.ok(Math.abs((track.cpaM as number) - item.cpaM) <= 15, `cpa ${track.cpaM}`);
    assert.ok(Math.abs((track.tcpaS as number) - item.tcpaS) <= 5, `tcpa ${track.tcpaS}`);
    const reference = referenceCpa(item.own, item.target);
    assert.ok(Math.abs(reference.cpaM - item.cpaM) <= 15, `reference cpa ${reference.cpaM}`);
    assert.ok(Math.abs(reference.tcpaS - item.tcpaS) <= 5, `reference tcpa ${reference.tcpaS}`);
    const comparison = compareWithReference(track, reference);
    assert.equal(comparison.note, "converging");
    assert.equal(comparison.agrees, true);
  });
}

test("parallel motion at equal speed has no TCPA and a steady reference separation", () => {
  const own = vessel(0, 0, 0, 6);
  const target = vessel(0, 1852, 0, 6);
  const track = ais(own, target);
  assert.equal(track.tcpaS, null);
  assert.equal(track.converging, false);
  const comparison = compareWithReference(track, referenceCpa(own, target));
  assert.equal(comparison.note, "parallel");
  assert.equal(comparison.agrees, true);
});

test("a diverging target has a past TCPA and the reference closest point is now", () => {
  const own = vessel(0, 0, 0, 6);
  const target = vessel(1852, 0, 0, 8);
  const track = ais(own, target);
  assert.ok((track.tcpaS as number) < 0);
  const reference = referenceCpa(own, target);
  assert.equal(reference.tcpaS, 0);
  const comparison = compareWithReference(track, reference);
  assert.equal(comparison.note, "past");
  assert.equal(comparison.agrees, true);
});

test("a shallow minimum widens the TCPA allowance but a large CPA error still disagrees", () => {
  const own = vessel(0, 0, 0, 6);
  const target = vessel(0, 1852, 270, 8);
  const reference = referenceCpa(own, target);
  assert.ok(reference.tcpaSpreadS > 0);
  const off = compareWithReference({ cpaM: reference.cpaM + 100, tcpaS: reference.tcpaS, rangeM: reference.rangeM }, reference);
  assert.equal(off.agrees, false);
});

test("a target changing course is compared afresh at each instant", () => {
  const own = vessel(0, 0, 0, 6);
  const before = vessel(0, 1852, 0, 6);
  const after = { ...before, cogRad: 270 * DEG, sogMps: 8 * KN };
  assert.equal(compareWithReference(ais(own, before), referenceCpa(own, before)).agrees, true);
  const turned = compareWithReference(ais(own, after), referenceCpa(own, after));
  assert.equal(turned.agrees, true);
  assert.ok((ais(own, after).cpaM as number) < 1852 - 185);
});

test("seeded encounters inside 5 NM agree with the reference within 15 m / 1% and 5 s / 1%", () => {
  let seed = 20261213;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
  let compared = 0;
  for (let i = 0; i < 60; i += 1) {
    const own = vessel(0, 0, rand() * 360, rand() * 12);
    const bearing = rand() * 2 * Math.PI;
    const range = 200 + rand() * 5 * 1852;
    const target = vessel(range * Math.cos(bearing), range * Math.sin(bearing), rand() * 360, rand() * 12);
    const track = ais(own, target);
    if (track.tcpaS != null && track.tcpaS > 6000) continue;
    const comparison = compareWithReference(track, referenceCpa(own, target));
    assert.equal(comparison.agrees, true, `case ${i}: ${JSON.stringify(comparison)}`);
    compared += 1;
  }
  assert.ok(compared >= 40, `compared ${compared}`);
});

test("an AIS estimate without CPA is reported as unassessed, never as agreement", () => {
  const reference = referenceCpa(vessel(0, 0, 0, 6), vessel(0, 1852, 270, 6));
  const comparison = compareWithReference({ cpaM: null, tcpaS: null, rangeM: null }, reference);
  assert.deepEqual(comparison, { agrees: false, cpaErrorM: null, tcpaErrorS: null, note: "unassessed" });
});

test("propagation and haversine are self-consistent", () => {
  const start = vessel(0, 0, 90, 10);
  const moved = propagate(start, 360);
  assert.ok(Math.abs(haversineDistanceM(start, moved) - 10 * KN * 360) < 0.5);
});
