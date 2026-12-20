import assert from "node:assert/strict";
import { test } from "node:test";
import { screenPassages, type Exposure, type Reading, type Route, type SyntheticLimit } from "../src/experiments/mvp-005a/screen.ts";

const reading = (value: number, unit: string, frame: string): Reading => ({ value, unit, frame, quality: "supported" });
const sustained = (n: number) => reading(n, "kn", "true-wind-10m-sustained");
const gust = (n: number) => reading(n, "kn", "true-wind-10m-preceding-hour-max");
const hs = (n: number) => reading(n, "m", "significant-wave-height");
const limits: SyntheticLimit[] = [
  { metric: "sustained", upper: 30, ...reference(sustained(0)) },
  { metric: "gust", upper: 40, ...reference(gust(0)) },
  { metric: "hs", upper: 4, ...reference(hs(0)) },
];
function reference({ unit, frame }: Reading) {
  return { unit, frame, source: "synthetic limit sheet", review: "synthetic-reviewed", applicability: "fixture-only" } as const;
}

const interval = (hour: number, wind: number, peak: number): Exposure => ({
  startMinute: 60 * hour, endMinute: 60 * (hour + 1), source: "synthetic weather", revision: "fixture-1",
  coverage: "supported", sustained: sustained(wind), gust: gust(peak), gustWindowEndMinute: 60 * (hour + 1),
  hs: hs(2), period: reading(8, "s", "intrinsic-peak-period"), waveFrom: reading(170, "deg", "true-wave-from"),
  heading: reading(350, "deg", "true-water-relative-heading"), speed: reading(5, "kn", "speed-through-water"),
  depth: reading(200, "m", "water-depth"), current: reading(0, "kn", "current-magnitude"),
});
const fast: Route = { id: "fast", durationMinutes: 60, intervals: [interval(0, 20, 33)] };
const slow: Route = { id: "slow", durationMinutes: 120, intervals: [interval(0, 16, 25), interval(1, 17, 26)],
  resilience: { source: "synthetic bench log", revision: "fixture-1", note: "A test steering fallback was demonstrated in a separate synthetic fixture." } };
const screen = (value: Partial<Exposure>, limitsToUse = limits) =>
  screenPassages([{ ...fast, intervals: [{ ...fast.intervals[0], ...value }] }], limitsToUse)[0].routes[0];

test("AC1/2/4: deterministic independent margin vector and stress comparison", t => {
  const snapshot = structuredClone([fast, slow, limits]);
  const result = screenPassages([fast, slow], limits);
  const vectors = result.map(s => s.routes.map(r => r.margins.map(m => [m.status, m.sampledMinimum])));
  assert.deepEqual(vectors, [
    [[["positive", 10], ["positive", 7], ["positive", 2]], [["positive", 13], ["positive", 14], ["positive", 2]]],
    [[["at-limit", 0], ["exceeded", -3], ["positive", 2]], [["positive", 3], ["positive", 4], ["positive", 2]]],
  ]);
  assert.deepEqual(result[1].routes.map(r => r.assessedLimits), ["excluded-by-assessed-limit", "positive-assessed-margins"]);
  assert.ok(result[1].routes.every(r => r.vesselSusceptibility === "unassessed" &&
    r.mechanisms.length === 6 && r.mechanisms.every(m => m.status === "unassessed")));
  assert.equal(result[1].routes[0].resilience.status, "unknown");
  assert.equal(result[1].routes[1].resilience.status, "synthetic-evidence");
  assert.deepEqual(screenPassages([fast, slow], limits), result);
  assert.deepEqual([fast, slow, limits], snapshot);
  t.diagnostic("Stress: fast (60 min) margins 0 kn sustained, −3 kn gust, +2 m Hs. Slow (120 min) margins +3 kn, +4 kn, +2 m. Susceptibility unassessed on both.");
});

test("AC2/4: partial exceedance remains known, partial or missing evidence cannot pass", () => {
  const partial = { ...gust(41), quality: "partial" as const };
  const failed = screen({ gust: partial }).margins[1];
  assert.deepEqual([failed.status, failed.complete, failed.sampledMinimum], ["exceeded", false, -1]);
  const below = screen({ gust: { ...partial, value: 30 } });
  assert.equal(below.margins[1].status, "unknown");
  assert.equal(below.assessedLimits, "no-established-assessment");
  for (const patch of [{ gust: undefined }, { gustWindowEndMinute: 120 }, { endMinute: 59 }])
    assert.equal(screen(patch).margins[1].status, "unknown");
  const gap = screenPassages([{ ...slow, intervals: [slow.intervals[1]] }], limits)[0].routes[0];
  assert.equal(gap.timeCovered, false);
  assert.equal(gap.assessedLimits, "no-established-assessment");
  assert.equal(screen({ gust: gust(40) }).margins[1].status, "at-limit");
});

test("AC1/4: incompatible frames, units, invalid numerics and unreviewed limits are visible", () => {
  for (const bad of [reading(40, "m/s", gust(0).frame), reading(40, "kn", "apparent-wind"), gust(NaN), gust(-1), gust(Infinity)]) {
    const row = screen({ gust: bad }).intervals[0].margins[1];
    assert.equal(row.status, "unknown");
    assert.equal(row.evidence.quality, "invalid");
  }
  const unreviewed = limits.map(l => ({ ...l, review: "unreviewed" as const }));
  assert.ok(screen({}, unreviewed).margins.every(m => m.status === "unknown"));
  assert.equal(screen({}, []).assessedLimits, "no-established-assessment");
});

test("AC3: hand-calculated deep-water reference and unknown applicability", () => {
  const sea = screen({}).intervals[0].sea;
  assert.equal(sea.direction.relativeWaveFromDeg, 180);
  assert.equal(sea.direction.sector, "following");
  assert.equal(sea.dispersion.status, "deep-water-approximation");
  assert.ok(Math.abs(sea.dispersion.wavelengthM! - 99.9238394708) < 1e-8);
  assert.ok(Math.abs(sea.dispersion.hsOverWavelength! - 0.0200152437) < 1e-8);
  for (const patch of [
    { depth: undefined }, { current: undefined }, { current: reading(2, "kn", "current-magnitude") },
    { depth: reading(20, "m", "water-depth") }, { period: undefined },
    { period: reading(8, "s", "encounter-period") },
  ]) assert.equal(screen(patch).intervals[0].sea.dispersion.status, "unknown");
  assert.equal(screen({ waveFrom: undefined }).intervals[0].sea.direction.status, "unknown");
  assert.equal(screen({ coverage: "partial" }).intervals[0].sea.dispersion.status, "unknown");
});

test("AC5: reject oversized or malformed route and limit structures", () => {
  for (const routes of [
    Array(4).fill(fast), [{ ...fast, durationMinutes: 2881 }], [{ ...fast, intervals: Array(65).fill(fast.intervals[0]) }],
    [{ ...fast, intervals: [fast.intervals[0], fast.intervals[0]] }],
    [{ ...fast, intervals: [{ ...fast.intervals[0], startMinute: Infinity }] }],
  ]) assert.throws(() => screenPassages(routes, limits), RangeError);
  assert.throws(() => screenPassages([fast], Array(9).fill(limits[0])), RangeError);
  assert.throws(() => screenPassages([fast], [limits[0], limits[0]]), RangeError);
});
