import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonTable, mvp003bLimits, runRetimedResilience, scenarios } from "../src/experiments/mvp-003b/scenarios.ts";
import { buildTwoDayFixture, fixtureGusts, fixtureMidnightUtcMs, fixtureSlots } from "../src/experiments/mvp-003b/fixture.ts";
import { candidateGustSources, hour } from "../src/ionian-forecast.ts";
import { assessRouteGustExposure } from "../src/voyage-gust-exposure.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { replayRoute, replayRouteWithTrace, stressTest } from "../src/voyage-robustness.ts";
import { plannerPoints, samplingPoints } from "../src/voyage-weather.ts";
import { exampleComfort } from "../src/voyage-comfort.ts";

const field = (_row: number, _lane: number, time: number) => time >= 10.5 ? null :
  Object.freeze({ wind: time >= 9 ? 16 : 14, windFrom: 270, wave: time >= 9 ? 1.5 : 1.25, waveFrom: 270, period: 5 });

const grid = await corridor({ latitude: 38.55, longitude: 20.3 }, { latitude: 38.75, longitude: 20.25 });
const polar = { polar: { winds: [14, 16, 24, 26], rows: [
  { angle: 45, speeds: [5, 5, 7, 7] }, { angle: 180, speeds: [5, 5, 7, 7] },
] } };
const plan = planTrip({ earliest: 6, latest: 6, speed: 5, arriveBy: 12, windLimit: 25, waveLimit: 2 },
  0, field, "sail", false, undefined, undefined, grid, polar);
assert.ok(plan.preferred);
const route = plan.preferred;
const context = plan.replay;
const points = samplingPoints(grid.position);
const fixture = buildTwoDayFixture(points);
const locate = Object.assign(grid.position, { levels: grid.levels });
const candidateSource3 = candidateGustSources(points, 3).wind;

test("two-day provider-shaped fixture has distinct cells, interval values and a coverage gap", () => {
  assert.equal(fixture.forecasts.length, 21);
  assert.equal(fixture.forecasts[0].gust!.values.size, fixtureSlots);
  assert.equal(fixture.binding.ok, true);
  assert.equal(fixture.binding.readiness, "qualified-candidate");
  assert.equal(fixture.forecasts[0].gust!.values.get(fixtureMidnightUtcMs), 55);
  assert.equal(fixture.forecasts[0].gust!.values.has(fixtureMidnightUtcMs + fixtureSlots * hour), false);
  assert.notEqual(fixtureGusts(0)[7], fixtureGusts(1)[7]);
  assert.equal(fixture.forecasts[1].gust!.values.get(fixtureMidnightUtcMs + 9 * hour), null);
  assert.equal(fixture.forecasts[1].gust!.quality, "partial");
  assert.equal(fixture.forecasts[0].wind.values.get(fixtureMidnightUtcMs + 7 * hour), 14);
  assert.equal(fixture.forecasts[0].waves.values.get(fixtureMidnightUtcMs + 7 * hour), 1.25);
});

test("six independent sensitivity scenarios use retimed gust windows without double perturbation", t => {
  const before = structuredClone({ route, trip: context.trip });
  const plain = replayRoute(route, context, { label: "Control" });
  assert.equal(plain.status, "met");
  assert.equal("completedLegs" in plain, false);
  const traced = replayRouteWithTrace(route, context, { label: "Control" });
  assert.equal(traced.status, "met");
  assert.equal(traced.arrival, plain.arrival);
  assert.equal(traced.completedLegs.length, route.legs.length);
  assert.equal(traced.completedLegs[0].start, route.departure);
  assert.equal(traced.completedLegs.at(-1)!.end, route.arrival);

  const matrix = runRetimedResilience(route, context, fixture.forecasts, fixtureMidnightUtcMs, locate);
  const [base, sustained, gust, combined, waves, earlier] = matrix.rows;
  assert.deepEqual(matrix.rows.map(row => row.scenario.id), scenarios.map(row => row.id));
  assert.equal(base.status, "met");
  assert.equal(base.arrival, route.arrival);
  assert.equal(base.peakSustainedKn, 14);
  assert.equal(base.peakHsM, 1.25);
  assert.deepEqual([base.originalGust.peakKn, base.originalGust.covered, base.originalGust.required], [35, 7, 9]);
  assert.deepEqual([base.retimedGust.peakKn, base.retimedGust.covered, base.retimedGust.required], [35, 7, 9]);
  assert.deepEqual(base.retimedGust.sampledCells, [1, 4, 7, 10, 13, 16, 19]);
  assert.equal(base.completedLegs![0].start, 6);
  assert.equal(base.retimedGust.replayCompleted, true);
  assert.equal(base.retimedGust.coverageBasis, "full-route");
  assert.ok(Math.abs(base.completedLegs!.at(-1)!.end - 8.445316386846388) < 1e-12);
  assert.deepEqual(sustained.completedLegs!.map(leg => [leg.inputStart, leg.end, leg.endPoint.row, leg.endPoint.lane]),
    sustained.completedLegs!.map(leg => [leg.start, leg.end, leg.endPoint.row, leg.endPoint.lane]));
  assert.ok(sustained.completedLegs!.at(-1)!.end < 8);
  const sustainedEnds = new Set<string>();
  for (const [index, leg] of sustained.completedLegs!.entries()) {
    const startUtc = fixtureMidnightUtcMs + Math.round(leg.start * hour);
    const endUtc = fixtureMidnightUtcMs + Math.round(leg.end * hour);
    const from = index ? sustained.completedLegs![index - 1].endPoint : { row: 0, lane: 4 };
    for (const fraction of [0, 0.5, 1]) {
      const geo = locate(from.row + fraction * (leg.endPoint.row - from.row), from.lane + fraction * (leg.endPoint.lane - from.lane));
      const nearest = fixture.forecasts.reduce((best, cell, cellIndex) => {
        const nm = Math.hypot(cell.wind.latitude - geo.latitude, (cell.wind.longitude - geo.longitude) * Math.cos(geo.latitude * Math.PI / 180));
        return !best || nm <= best.nm ? { cellIndex, nm } : best;
      }, undefined as { cellIndex: number; nm: number } | undefined);
      for (let cursor = Math.floor(startUtc / hour) * hour; cursor < endUtc; cursor += hour)
        sustainedEnds.add(nearest!.cellIndex + "@" + (cursor + hour));
    }
  }
  assert.equal(sustained.retimedGust.required, sustainedEnds.size);
  assert.equal(sustainedEnds.size, 9);
  assert.equal([...sustainedEnds].some(key => key.endsWith("@" + (fixtureMidnightUtcMs + 9 * hour))), false);
  assert.equal(sustained.completedLegs![0].inputStart, 6);
  assert.ok(Math.abs(sustained.arrival! - 7.746654562033133) < 1e-12);

  assert.equal(gust.status, "met");
  assert.equal(gust.arrival, base.arrival);
  assert.deepEqual(gust.completedLegs, base.completedLegs);
  assert.equal(gust.peakSustainedKn, base.peakSustainedKn);
  assert.equal(gust.retimedGust.peakKn, 45);
  assert.equal(gust.originalGust.peakKn, 45);

  assert.equal(sustained.status, "met");
  assert.ok(sustained.arrival! < base.arrival!);
  assert.equal(sustained.peakSustainedKn, 24);
  assert.deepEqual([sustained.originalGust.covered, sustained.originalGust.required], [7, 9]);
  assert.deepEqual([sustained.retimedGust.peakKn, sustained.retimedGust.covered, sustained.retimedGust.required], [35, 9, 9]);
  assert.notEqual(sustained.retimedGust.covered, sustained.originalGust.covered);

  assert.equal(combined.status, "met");
  assert.equal(combined.arrival, sustained.arrival);
  assert.equal(combined.peakSustainedKn, 24);
  assert.equal(combined.retimedGust.peakKn, 45);
  assert.deepEqual(combined.completedLegs, sustained.completedLegs);

  assert.equal(waves.status, "failed");
  assert.equal(waves.arrival, undefined);
  assert.equal(waves.peakSustainedKn, undefined);
  assert.equal(waves.retimedGust.peakKn, undefined);
  assert.equal(waves.retimedGust.status, "failed");
  assert.equal(waves.retimedGust.replayCompleted, false);
  assert.equal(waves.originalGust.basis, "original-schedule");
  assert.equal(waves.firstFailure?.reason, "waves");

  assert.equal(earlier.status, "unknown");
  assert.equal(earlier.arrival, undefined);
  assert.equal(earlier.retimedGust.peakKn, undefined);
  assert.equal(earlier.retimedGust.replayCompleted, false);
  assert.equal(earlier.retimedGust.coverageBasis, "completed-prefix");
  assert.equal(earlier.retimedGust.covered, 6);
  assert.equal(earlier.retimedGust.required, 6);
  assert.equal(earlier.originalGust.peakKn, 38);
  assert.notEqual(earlier.originalGust.peakKn, base.originalGust.peakKn);
  assert.equal(earlier.firstFailure?.reason, "gap");
  assert.equal(earlier.firstFailure?.leg, 8);
  assert.ok(earlier.completedLegs!.length > 0);
  assert.ok(earlier.completedLegs!.length < route.legs.length);

  for (const row of matrix.rows) {
    assert.match(row.limitation, /Independent sensitivity assumption/);
    assert.match(row.limitation, /not a native-hourly guarantee/);
    assert.equal(row.originalGust.basis, "original-schedule");
    assert.equal(row.retimedGust.basis, "retimed");
  }
  assert.ok(matrix.fieldCalls > 0 && matrix.fieldCalls <= mvp003bLimits.maxReplayFieldCalls);
  assert.deepEqual({ route, trip: context.trip }, before);
  t.diagnostic(comparisonTable(matrix.rows));
});

test("completing wave control measures Hs +1 m without changing the ordinary replay default", () => {
  const steady = { ...context, field(_row: number, _lane: number, time: number) {
    return { wind: time >= 9 ? 16 : 14, windFrom: 270, wave: 0.5, waveFrom: 270, period: 5 };
  } };
  const waves = replayRoute(route, steady, { label: "Wave height Hs +1 m", waves: 1 });
  assert.equal(waves.status, "met");
  assert.equal(waves.peakWave, 1.5);
  const ordinary = replayRoute(route, context, { label: "Control" });
  const traced = replayRouteWithTrace(route, context, { label: "Control" });
  const stress = stressTest(route, context);
  assert.equal(ordinary.status, "met");
  assert.equal(ordinary.arrival, route.arrival);
  assert.equal(traced.arrival, ordinary.arrival);
  assert.equal(traced.peakWind, ordinary.peakWind);
  assert.equal(traced.peakWave, ordinary.peakWave);
  assert.equal(traced.motorHours, ordinary.motorHours);
  assert.equal(stress.results.length, 6);
  assert.equal("completedLegs" in stress.results[0], false);
  const failed = replayRoute(route, context, { label: "Wave height Hs +1 m", waves: 1 });
  const failedTrace = replayRouteWithTrace(route, context, { label: "Wave height Hs +1 m", waves: 1 });
  assert.equal(failed.status, failedTrace.status);
  assert.equal(failed.reason, failedTrace.reason);
  assert.equal(failed.segment, failedTrace.segment);
});

test("original accepted gust fixture behaviour and missing values stay explicit", () => {
  const exposure = assessRouteGustExposure(route, fixture.forecasts, fixtureMidnightUtcMs, locate);
  assert.equal(exposure.status, "partial");
  assert.equal(exposure.peakKn, 35);
  assert.equal(exposure.covered, 7);
  assert.equal(exposure.required, 9);
  assert.match(exposure.note, /Sampled-cell\/time-envelope maximum only/);
  const missing = fixture.forecasts.map(cell => ({
    ...cell, gust: cell.gust ? { ...cell.gust, values: new Map([...cell.gust.values].map(([time]) => [time, null])), quality: "unknown" as const } : undefined,
  }));
  const unknown = assessRouteGustExposure(route, missing, fixtureMidnightUtcMs, locate);
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.peakKn, undefined);
});

test("malformed and oversized inputs fail before replay sampling or fabricated metrics", () => {
  const uncalled = { ...context, field() { assert.fail("Weather sampled before rejecting fixture"); } };
  assert.throws(() => runRetimedResilience({ ...route, legs: Array(65).fill(route.legs[0]) }, uncalled,
    fixture.forecasts, fixtureMidnightUtcMs, locate), RangeError);
  assert.throws(() => runRetimedResilience({ ...route, arrival: 49, legs: route.legs.map((leg, index, legs) =>
    index === legs.length - 1 ? { ...leg, end: 49 } : leg) }, uncalled,
    fixture.forecasts, fixtureMidnightUtcMs, locate), RangeError);
  assert.throws(() => runRetimedResilience(route, uncalled, fixture.forecasts, fixtureMidnightUtcMs + 1, locate), RangeError);
  assert.throws(() => runRetimedResilience(route, context, fixture.forecasts, fixtureMidnightUtcMs, locate, 8),
    /Replay field-evaluation budget exceeded/);
  assert.throws(() => runRetimedResilience(route, uncalled, fixture.forecasts, undefined, locate), RangeError);
  assert.throws(() => runRetimedResilience(route, uncalled, undefined, fixtureMidnightUtcMs, locate), RangeError);
  const wrongSource = fixture.forecasts.map(cell => ({
    ...cell, gust: cell.gust ? { ...cell.gust, source: "https://example.invalid/forecast" } : undefined,
  }));
  assert.throws(() => runRetimedResilience(route, uncalled, wrongSource, fixtureMidnightUtcMs, locate), RangeError);
  const mixed = fixture.forecasts.map((cell, index) => index ? cell : {
    ...cell, gust: cell.gust ? { ...cell.gust, source: candidateSource3 } : undefined,
  });
  assert.throws(() => runRetimedResilience(route, uncalled, mixed, fixtureMidnightUtcMs, locate), RangeError);
  const wrongHorizon = fixture.forecasts.map(cell => ({
    ...cell, gust: cell.gust ? { ...cell.gust, source: candidateGustSources(points, 5).wind } : undefined,
  }));
  assert.throws(() => runRetimedResilience(route, uncalled, wrongHorizon, fixtureMidnightUtcMs, locate), RangeError);
  const badQuality = fixture.forecasts.map((cell, index) => index ? cell : {
    ...cell, gust: cell.gust ? { ...cell.gust, quality: "nope" as typeof cell.gust.quality } : undefined,
  });
  assert.throws(() => runRetimedResilience(route, uncalled, badQuality, fixtureMidnightUtcMs, locate), RangeError);
  const badRetrieval = fixture.forecasts.map((cell, index) => index ? cell : { ...cell, retrieved: cell.retrieved + hour });
  assert.throws(() => runRetimedResilience(route, uncalled, badRetrieval, fixtureMidnightUtcMs, locate), RangeError);
  const badMaps = fixture.forecasts.map((cell, index) => index ? cell : {
    ...cell, waves: { ...cell.waves, values: {} as typeof cell.waves.values },
  });
  assert.throws(() => runRetimedResilience(route, uncalled, badMaps, fixtureMidnightUtcMs, locate), RangeError);
  const badCoords = fixture.forecasts.map((cell, index) => index ? cell : {
    ...cell, wind: { ...cell.wind, latitude: cell.wind.latitude + 1 },
  });
  assert.throws(() => runRetimedResilience(route, uncalled, badCoords, fixtureMidnightUtcMs, locate), RangeError);
  const hugeLocate = Object.assign((row: number, lane: number) => locate(row, lane), { levels: 1000 });
  assert.throws(() => runRetimedResilience(route, uncalled, fixture.forecasts, fixtureMidnightUtcMs, hugeLocate), RangeError);
  const negative = { ...context, field() { return { wind: -1, windFrom: 270, wave: 1, waveFrom: 270, period: 5 }; } };
  assert.throws(() => runRetimedResilience(route, negative, fixture.forecasts, fixtureMidnightUtcMs, locate), RangeError);
  const lateRoute = {
    ...route, departure: 46, arrival: 47,
    legs: route.legs.map((leg, index, legs) => ({
      ...leg, start: 46 + index / legs.length, end: 46 + (index + 1) / legs.length,
    })),
  };
  const openField = { ...context, field() { return { wind: 14, windFrom: 270, wave: 0.5, waveFrom: 270, period: 5 }; } };
  const late = runRetimedResilience(lateRoute, openField, fixture.forecasts, fixtureMidnightUtcMs, locate);
  assert.ok(late.rows[0].originalGust.required > 0);
  assert.equal(late.rows[0].retimedGust.peakKn, undefined);
  assert.equal(late.rows.at(-1)?.status, "unknown");
  assert.equal(late.rows.at(-1)?.originalGust.peakKn, undefined);
  assert.throws(() => runRetimedResilience({ ...lateRoute, arrival: 48 }, openField,
    fixture.forecasts, fixtureMidnightUtcMs, locate), RangeError);
  try {
    runRetimedResilience(route, context, fixture.forecasts, fixtureMidnightUtcMs, locate, 8);
    assert.fail("budget exhaustion must throw");
  } catch (error) {
    assert.equal(error instanceof RangeError, true);
    assert.equal(String(error).includes("exceeded"), true);
  }
});

test("manoeuvre traces stay unknown rather than claiming a continuous retimed gust window", () => {
  const sea = { wind: 14, windFrom: 340, wave: 0.75, waveFrom: 270, period: 5 };
  const turning = planTrip({ earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 },
    0, () => sea, "fallback", true, undefined, exampleComfort);
  const turned = turning.options.find(option => option.route.manoeuvres > 0)!.route;
  assert.ok(turned.manoeuvres > 0);
  const traced = replayRouteWithTrace(turned, turning.replay, { label: "Baseline" });
  assert.equal(traced.status, "met");
  assert.equal(traced.completedLegs.some(leg => leg.manoeuvreDelay), true);
  const demoFixture = buildTwoDayFixture(plannerPoints);
  const matrix = runRetimedResilience(turned, turning.replay, demoFixture.forecasts, fixtureMidnightUtcMs);
  assert.equal(matrix.rows[0].status, "met");
  assert.equal(matrix.rows[0].retimedGust.status, "unknown");
  assert.equal(matrix.rows[0].retimedGust.peakKn, undefined);
  assert.equal(matrix.rows[0].retimedGust.replayCompleted, true);
  assert.equal(matrix.rows[0].originalGust.replayCompleted, true);
  assert.match(matrix.rows[0].retimedGust.reason ?? "", /manoeuvre delay/);
  assert.notEqual(matrix.rows[0].retimedGust.status, "failed");
});
