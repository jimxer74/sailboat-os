import assert from "node:assert/strict";
import { test } from "node:test";
import { assessDepartures, type Conditions, type Screening } from "../src/weather-window/index.js";
import { compareDepartures } from "../src/weather-window/compare.js";

// Fictional UTC example. No route generation or inference from a strategic goal.
const hour = (h: number) => Date.UTC(2027, 5, 14) + h * 3_600_000;
const now = hour(8);
const candidate: Screening["candidate"] = {
  id: "east", routeRevision: "r1", assumptionsRevision: "a1", intentId: "summer",
  segments: [
    { id: "bay", headingDeg: 90, durationMinutes: 60, assumedSpeedKn: 6, propulsion: "sail" },
    { id: "coast", headingDeg: 100, durationMinutes: 120, assumedSpeedKn: 5, propulsion: "sail" },
  ],
};
function conditions(segmentId: string, from: number, until: number, changes: Partial<Conditions> = {}): Conditions {
  return { segmentId, from: hour(from), until: hour(until), windKn: 14, windFromDeg: 350,
    gustKn: 18, waveM: 0.6, periodS: 7, waveFromDeg: 40, ...changes };
}
function screening(issued: number, intervals: Conditions[]): Screening {
  return {
    candidate, departures: [hour(9), hour(12), hour(15)],
    criteria: { revision: "p1", preferredWindMinKn: 9, preferredWindMaxKn: 18,
      preferredAngleMinDeg: 80, preferredAngleMaxDeg: 140, maxGustKn: 22, maxWaveM: 1, minPeriodS: 5 },
    forecast: { kind: "simulated-forecast", candidateId: "east", routeRevision: "r1",
      source: "fixture", model: "A", issuedAt: hour(issued), receivedAt: hour(issued + 0.5),
      expiresAt: hour(issued + 3), intervals },
  };
}
const bay = conditions("bay", 9, 18);
const earlier = screening(4, [bay, conditions("coast", 10, 13),
  conditions("coast", 13, 15, { waveM: 1.5 }), conditions("coast", 15, 18)]);
const later = screening(7, [bay, conditions("coast", 10, 10.5),
  conditions("coast", 10.5, 11.25, { gustKn: 28 }), conditions("coast", 11.25, 17)]);

test("relative true bearings, maxima and exposure use encounter times along the route", () => {
  const result = assessDepartures(later, now);
  const first = result.samples[0]!;
  assert.equal(first.arrival, hour(12));
  assert.deepEqual(first.encounters.map(e => e.windAngleDeg), [100,110,110,110]);
  assert.deepEqual(first.encounters.map(e => e.waveAngleDeg), [50,60,60,60]);
  assert.deepEqual(first.knownMax, { windKn: 14, gustKn: 28, waveM: 0.6 });
  assert.deepEqual([first.preferredMinutes, first.reviewMinutes, first.unknownMinutes], [135,45,0]);
  assert.deepEqual(first.limits, ["Gust above limit"]);
  assert.deepEqual(result.samples.map(s => s.status), ["review","favorable-for-exploration","unknown"]);
  assert.equal(result.samples[2]?.unknownMinutes, 60);
});

test("expired history compares at receipt, only matching complete samples can be lost or gained", () => {
  const original = structuredClone([earlier,later]);
  const change = compareDepartures(earlier, later, now);
  assert.ok(change.comparable);
  assert.deepEqual(change.gained, [hour(12)]);
  assert.deepEqual(change.lost, [hour(9)]);
  assert.equal(change.matches[2]?.change, "unknown");
  assert.equal(change.matches[2]?.coverageChanged, true);
  assert.deepEqual(compareDepartures(earlier, later, now), change);
  assert.deepEqual([earlier,later], original);
  const different = compareDepartures(earlier, { ...later, departures: [hour(11),hour(12)] }, now);
  assert.ok(different.comparable);
  assert.deepEqual(different.onlyEarlier, [hour(9),hour(15)]);
  assert.deepEqual(different.onlyLater, [hour(11)]);
  assert.deepEqual(different.lost, []);
  const moved = compareDepartures(screening(4, [bay, conditions("coast", 10, 11)]),
    screening(7, [bay, conditions("coast", 11, 12)]), now);
  assert.ok(moved.comparable);
  assert.equal(moved.matches[0]?.coverageChanged, true);
});

test("no favorable evaluated samples differs from incomplete evidence with a known restriction", () => {
  const rough = screening(7, [bay, conditions("coast", 10, 18, { periodS: 4 })]);
  assert.ok(assessDepartures(rough, now).samples.every(s => s.status === "review"));
  assert.equal(assessDepartures(rough, now).scope, "none-favorable-among-samples");
  const missing = screening(7, [bay, conditions("coast", 10, 18, { waveFromDeg: null, gustKn: 30 })]);
  const unknown = assessDepartures(missing, now).samples[0]!;
  assert.equal(assessDepartures(missing, now).scope, "incomplete");
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.unknownMinutes, 120);
  assert.deepEqual(unknown.limits, ["Gust above limit"]);
  assert.equal(unknown.encounters[1]?.waveAngleDeg, null);
  const noHeading = { ...candidate, segments: candidate.segments.map(s => ({ ...s, headingDeg: null })) };
  assert.equal(assessDepartures({ ...later, candidate: noHeading }, now).samples[1]?.status, "unknown");
  const overlap = screening(7, [bay, conditions("bay", 9, 9.5), conditions("coast", 10, 18)]);
  assert.equal(assessDepartures(overlap, now).samples[0]?.unknownMinutes, 30);
});

test("stale, future, mismatched and passed evidence never produces a current opportunity", () => {
  for (const result of [assessDepartures(earlier, now), assessDepartures(later, hour(7.25)),
    assessDepartures(later, hour(6)), assessDepartures(later, hour(10)),
    assessDepartures({ ...later, forecast: { ...later.forecast, routeRevision: "other" } }, now)]) {
    assert.equal(result.vintage, null);
    assert.ok(result.samples.every(s => s.unknownMinutes === 180 && s.knownMax.windKn === null));
  }
  assert.equal(compareDepartures(earlier, later, hour(10)).comparable, false);
  assert.equal(assessDepartures(later, hour(9.5)).samples[0]?.status, "unknown");
});

test("different route, conditions of comparison or schedule cannot be reported as a weather change", () => {
  for (const changed of [
    { ...later, criteria: { ...later.criteria, maxGustKn: 30 } },
    { ...later, candidate: { ...candidate, routeRevision: "r2" }, forecast: { ...later.forecast, routeRevision: "r2" } },
    { ...later, candidate: { ...candidate, segments: candidate.segments.map(s => ({ ...s, durationMinutes: 90 })) } },
    { ...later, forecast: { ...later.forecast, model: "B" } },
    { ...later, departures: [hour(14)] },
  ]) assert.equal(compareDepartures(earlier, changed, now).comparable, false);
  assert.throws(() => assessDepartures({ ...later, departures: [hour(9),hour(9)] }, now));
  assert.throws(() => assessDepartures({ ...later, criteria: { ...later.criteria, maxWaveM: NaN } }, now));
});
