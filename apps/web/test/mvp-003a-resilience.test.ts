import assert from "node:assert/strict";
import { test } from "node:test";
import { runScenarios } from "../src/experiments/mvp-003a/scenarios.ts";
import { hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { replayRoute, stressTest } from "../src/voyage-robustness.ts";

const midnightUtcMs = Date.UTC(2026, 11, 19);
const sidecar = {
  source: "synthetic" as const, cellId: "assumed-corridor-cell", midnightUtcMs,
  readings: ([[7, 24], [8, 30], [9, 27], [10, 34], [11, null], [12, 38]] as const)
    .map(([end, gustKn]) => ({ endUtcMs: midnightUtcMs + end * hour, gustKn })),
};
const grid = await corridor({ latitude: 38.55, longitude: 20.3 }, { latitude: 38.75, longitude: 20.25 });
const field = (_row: number, _lane: number, time: number) => time >= 10.5 ? null :
  Object.freeze({ wind: time >= 9 ? 16 : 14, windFrom: 270, wave: time >= 9 ? 1.5 : 1.25, waveFrom: 270, period: 5 });

const plan = planTrip({ earliest: 6, latest: 6, speed: 5, arriveBy: 12, windLimit: 25, waveLimit: 2 },
  0, field, "sail", false, undefined, undefined, grid, {
    polar: { winds: [14, 16, 24, 26], rows: [
      { angle: 45, speeds: [5, 5, 7, 7] }, { angle: 180, speeds: [5, 5, 7, 7] },
    ] },
  });
assert.ok(plan.preferred);
const route = plan.preferred;
const context = plan.replay;

test("AC1–3: six independent fixed-route cases, including failure and missing coverage", t => {
  const calls: number[][] = [];
  const sampledContext = { ...context, field(row: number, lane: number, time: number) {
    calls.push([row, lane, time]);
    return context.field(row, lane, time);
  } };
  const expectedCalls: number[][] = [];
  for (const scenario of [
    { label: "baseline" }, { label: "sustained", wind: 10 }, { label: "gust" },
    { label: "combined-wind", wind: 10 }, { label: "waves", waves: 1 }, { label: "earlier", earlier: 3 },
  ]) {
    replayRoute(route, sampledContext, scenario);
    expectedCalls.push(...calls.splice(0));
  }
  const matrix = runScenarios(route, sampledContext, sidecar);
  assert.deepEqual(calls, expectedCalls);
  const [base, sustained, gust, combined, waves, earlier] = matrix;
  assert.deepEqual(matrix.map(row => row.scenario.id), ["baseline", "sustained", "gust", "combined-wind", "waves", "earlier"]);
  assert.ok(matrix.every(row => row.departureHoursUtc === route.departure));
  assert.equal(base.status, "completed");
  assert.equal(base.arrivalHoursUtc, route.arrival);
  assert.equal(base.arrivalDeltaHours, 0);
  assert.equal(base.peakSustainedKn, route.peakWind);
  assert.equal(base.peakHsM, route.peakWave);
  assert.deepEqual([base.gust.peakKn, base.gust.covered, base.gust.required], [30, 3, 3]);

  assert.equal(gust.status, "completed");
  assert.deepEqual([gust.arrivalHoursUtc, gust.peakSustainedKn, gust.peakHsM],
    [base.arrivalHoursUtc, base.peakSustainedKn, base.peakHsM]);
  assert.equal(gust.gust.peakKn, 40);
  assert.equal(sustained.status, "completed");
  assert.equal(sustained.peakSustainedKn, 24);
  assert.ok(sustained.arrivalDeltaHours < 0);
  assert.deepEqual(sustained.gust, base.gust);
  assert.equal(combined.status, "completed");
  assert.deepEqual([combined.arrivalHoursUtc, combined.peakSustainedKn, combined.peakHsM],
    [sustained.arrivalHoursUtc, sustained.peakSustainedKn, sustained.peakHsM]);
  assert.deepEqual(combined.gust, gust.gust);

  assert.equal(waves.status, "failed");
  assert.deepEqual(waves.firstFailure, { reason: "waves", leg: 1, legStartHoursUtc: 6 });
  assert.equal(earlier.status, "unknown");
  assert.equal(earlier.firstFailure.reason, "gap");
  assert.equal(earlier.firstFailure.leg, 8);
  assert.deepEqual([earlier.gust.peakKn, earlier.gust.covered, earlier.gust.required], [38, 2, 3]);
  for (const incomplete of [waves, earlier]) {
    for (const key of ["arrivalHoursUtc", "arrivalDeltaHours", "peakSustainedKn", "peakHsM"])
      assert.ok(!Object.hasOwn(incomplete, key), key);
  }
  const format = (value?: number) => value === undefined ? "—" : value.toFixed(2);
  t.diagnostic(matrix.map(row => [
    row.scenario.label, row.status, format(row.arrivalHoursUtc), format(row.arrivalDeltaHours),
    format(row.peakSustainedKn), format(row.peakHsM), format(row.gust.peakKn),
    `${row.gust.covered}/${row.gust.required}`,
    row.firstFailure ? `${row.firstFailure.reason}, leg ${row.firstFailure.leg}` : "—",
  ].join(" | ")).join("\n"));
});

test("AC3: completing controls measure the wave and time perturbations", () => {
  const steadyCoverage = { ...context, field(_row: number, _lane: number, time: number) {
    return { wind: time >= 9 ? 16 : 14, windFrom: 270, wave: time >= 9 ? 0.75 : 0.5, waveFrom: 270, period: 5 };
  } };
  const [base, , , , waves, earlier] = runScenarios(route, steadyCoverage, sidecar);
  assert.equal(base.peakHsM, 0.5);
  assert.equal(waves.peakHsM, 1.5);
  assert.equal(earlier.peakHsM, 0.75);
  assert.equal(earlier.peakSustainedKn, 16);
});

test("AC4: hour boundaries, deduplicated intervals and absent gusts", () => {
  // Retain genuine replay geometry. Only adjust the explicit envelope reference times.
  const [first, second] = route.legs;
  const reference = { ...route, arrival: 7, legs: [
    { ...first, start: 6, end: 6.5 }, { ...second, start: 6.5, end: 7 },
  ] };
  const matrix = runScenarios(reference, context, sidecar);
  assert.deepEqual([matrix[0].gust.required, matrix[0].gust.covered, matrix[0].gust.peakKn], [1, 1, 24]);
  assert.deepEqual([matrix[5].gust.required, matrix[5].gust.peakKn], [1, 34]);
  const noGusts = runScenarios(route, context, { ...sidecar, readings: [] });
  assert.ok(noGusts.every(row => row.gust.coverage === "unknown" && row.gust.peakKn === undefined));
});

test("AC4: invalid and oversized inputs fail before weather sampling", () => {
  const uncalled = { ...context, field() { assert.fail("Weather sampled before rejecting fixture"); } };
  for (const invalid of [
    { ...route, departure: Infinity },
    { ...route, legs: Array(65).fill(route.legs[0]) },
    { ...route, departure: 0, arrival: 48, legs: Array.from({ length: 64 }, (_, index) =>
      ({ ...route.legs[0], start: index * 0.75, end: (index + 1) * 0.75 })) },
    { ...route, legs: [{ ...route.legs[0], end: 1e30 }] },
  ]) assert.throws(() => runScenarios(invalid, uncalled, sidecar), RangeError);
  const first = sidecar.readings[0];
  for (const readings of [
    Array(49).fill(first), [first, first], [{ ...first, endUtcMs: first.endUtcMs + 1 }], [{ ...first, gustKn: NaN }],
  ]) assert.throws(() => runScenarios(route, uncalled, { ...sidecar, readings }), RangeError);
});

test("AC4: original route, context, ranking and ordinary stress remain unchanged", () => {
  const before = structuredClone({ route, options: plan.options, trip: context.trip, model: context.model, sidecar });
  const originalContext = { ...context };
  const stress = stressTest(route, context);
  const sample = context.field(0, 4, 6);
  assert.deepEqual(runScenarios(route, context, sidecar), runScenarios(route, context, sidecar));
  assert.deepEqual({ route, options: plan.options, trip: context.trip, model: context.model, sidecar }, before);
  assert.deepEqual(context, originalContext);
  assert.deepEqual(context.field(0, 4, 6), sample);
  assert.deepEqual(stressTest(route, context), stress);
});
