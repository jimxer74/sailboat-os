import assert from "node:assert/strict";
import { test } from "node:test";
import { blend, groundTrack, opposingFlow, progress, type CurrentField } from "../src/voyage-current.ts";
import { planTrip } from "../src/voyage-planner.ts";

test("wind from north opposes northward current, with a 45 degree tolerance and no calm flags", () => {
  const north = { speed: 1, toward: 0 };
  assert.equal(opposingFlow(12, 0, north), 1);
  assert.ok(opposingFlow(12, 315, north) > .7);
  for (const from of [314, 46, 90, 180]) assert.equal(opposingFlow(12, from, north), 0);
  assert.equal(opposingFlow(0, 0, north), 0);
  assert.equal(opposingFlow(12, 0, { ...north, speed: 0 }), 0);
});

test("opposition detection catches a short encounter away from the segment midpoint", () => {
  const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 22, windLimit: 25, waveLimit: 2 };
  const result = planTrip(trip, 0, () => ({ wind: 14, windFrom: 320, wave: 1, waveFrom: 320, period: 4 }),
    "fixed", false, r => ({ speed: .5, toward: r === 0 ? 320 : 140 }));
  const legs = result.preferred!.legs;
  assert.equal(legs[0].opposition?.time, 6);
  assert.equal(legs[0].current?.toward, 140);
  assert.ok(legs.slice(1).every(l => !l.opposition));
});

test("ground speed reflects following, opposing and cross-track flow", () => {
  assert.equal(groundTrack(0, 5, { speed: 1, toward: 0 })!.ground, 6);
  assert.equal(groundTrack(0, 5, { speed: 1, toward: 180 })!.ground, 4);
  const across = groundTrack(0, 5, { speed: 3, toward: 90 })!;
  assert.equal(across.ground, 4);
  assert.ok(Math.abs(across.heading - 323.13) < .01);
  assert.equal(groundTrack(0, 5, { speed: 6, toward: 90 }), null);
  assert.equal(groundTrack(0, 5, { speed: 5, toward: 180 }), null);
  assert.equal(blend({ speed: 2, toward: 90 }, { speed: 2, toward: 270 }, .5).speed, 0);
  assert.equal(blend({ speed: 1, toward: 350 }, { speed: 1, toward: 10 }, .5).toward, 0);
});

test("corrected heading feeds back into the polar and motor time uses ground speed", () => {
  const sailing = progress(0, { speed: 1, toward: 90 }, "sail", 5, 12, 90)!;
  assert.ok(sailing.heading > 340 && sailing.through < 5.8);
  assert.equal(progress(0, { speed: 1, toward: 0 }, "sail", 5, 2, 90), null);
  const fallback = progress(0, { speed: 1, toward: 0 }, "fallback", 5, 2, 90)!;
  assert.ok(fallback.motor && fallback.ground === 6);
});

test("current changes arrival feasibility, missing or overpowering flow cannot produce routes", () => {
  const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 17, windLimit: 25, waveLimit: 2 };
  const search = (flow?: CurrentField) => planTrip(trip, 120, undefined, "fixed", false, flow);
  const baseline = search().preferred!;
  const still = search(() => ({ speed: 0, toward: 0 })).preferred!;
  assert.equal(still.arrival, baseline.arrival);
  assert.equal(still.dose, baseline.dose);
  assert.ok(search(() => ({ speed: 1, toward: 320 })).preferred!.arrival < baseline.arrival);
  assert.equal(search(() => ({ speed: 1, toward: 140 })).options.length, 0);
  const blocked = search(() => ({ speed: 7, toward: 140 }));
  assert.ok(blocked.trackBlocked && !blocked.options.length);
  const missing = search(() => null);
  assert.ok(missing.coverageGap && !missing.options.length);
});

test("the earliest route takes a longer path to avoid a band of adverse flow", () => {
  const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };
  const search = (edge: number) => planTrip(trip, 0, undefined, "fixed", false, (row, lane) => ({
    speed: row >= 3 && row <= 7 && lane > edge ? 2 : 0, toward: 140,
  })).preferred!;
  const baseline = search(9), detour = search(1.5), unavoidable = search(-1);
  assert.notDeepEqual(detour.path, baseline.path);
  assert.ok(detour.miles > baseline.miles);
  assert.ok(detour.arrival < unavoidable.arrival);
  assert.ok(detour.legs.every(l => l.current?.speed === 0 && l.heading === l.course));
  assert.ok(unavoidable.legs.some(l => l.current?.speed === 2 && l.heading !== l.course));
});
