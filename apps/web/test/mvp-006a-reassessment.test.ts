import { validateSnapshot } from "../src/experiments/mvp-006a/snapshot.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { levels, planTrip, position } from "../src/voyage-planner.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { exampleComfort } from "../src/voyage-comfort.ts";
import { plannerPoints } from "../src/voyage-weather.ts";
import { mvp003bLimits, runRetimedResilience } from "../src/experiments/mvp-003b/scenarios.ts";
import { buildTwoDayFixture, fixtureMidnightUtcMs } from "../src/experiments/mvp-003b/fixture.ts";
import {
  assessSnapshot, buildFixtureSnapshots, cloneSnapshot, compareForecastSnapshots, fixtureLimits,
  fixtureThresholds, makeSnapshot, mvp006aLimits, originalReplayWeather,
} from "../src/experiments/mvp-006a/index.ts";
import type { ComparisonContext, ForecastSnapshot } from "../src/experiments/mvp-006a/index.ts";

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
const locate = Object.assign(grid.position, { levels: grid.levels });
const points = samplingPoints(grid.position);
const confirmedFix = { ...locate(0, 4), utcMs: fixtureMidnightUtcMs + 6 * hour };
const snapshots = buildFixtureSnapshots(route, confirmedFix, points, { replay: plan.replay, locate });

function context(overrides: Partial<ComparisonContext> = {}): ComparisonContext {
  return {
    route, replay: plan.replay, locate, confirmedFix, limits: fixtureLimits, thresholds: fixtureThresholds,
    ...overrides,
  };
}

function freezeSnapshot(snapshot: ForecastSnapshot) {
  return structuredClone(snapshot);
}

test("AC1 snapshots are independently identified synthetic revisions with honest provenance", () => {
  const { original, worsened } = snapshots;
  assert.equal(original.snapshotId, "syn-wx-a");
  assert.notEqual(original.revisionId, worsened.revisionId);
  assert.equal(original.provenance.modelIssueTime, "unknown");
  assert.equal(original.provenance.retrievalIsNotIssueTime, true);
  assert.notEqual(original.retrievedUtcMs, original.midnightUtcMs);
  assert.equal(original.midnightUtcMs, fixtureMidnightUtcMs);
  assert.equal(worsened.midnightUtcMs, original.midnightUtcMs);
  assert.equal(original.remainingRouteFrom, "caller-confirmed-fix");
  assert.equal(original.units.wind, "kn");
  assert.equal(original.frames.time, "utc-hours-from-midnight");
  assert.equal(original.provenance.replayWeather, "synthetic-replay-field");
  assert.equal(original.provenance.gustFixture, "synthetic-parsed-gust-fixture");
  assert.notEqual(original.provenance.replayWeather, original.provenance.gustFixture);
});

test("AC3 fixture sequence: original, worsened retiming, coverage loss, nonmaterial, rejects, new baseline", () => {
  const before = {
    original: freezeSnapshot(snapshots.original),
    worsened: freezeSnapshot(snapshots.worsened),
    route: structuredClone(route),
  };

  const original = assessSnapshot(snapshots.original, context());
  assert.equal(original.status, "assessed");
  assert.equal(original.classification, "new-known-exceedance");
  assert.equal(original.assessment?.clearance, false);
  assert.equal(original.assessment?.replayStatus, "met");
  assert.equal(original.assessment?.sustainedWindKn.value, 14);
  assert.equal(original.assessment?.gustKn.value, 35);
  assert.equal(original.assessment?.hsM.value, 1.25);
  assert.ok(Math.abs((original.assessment?.arrivalH.value ?? 0) - 8.445316386846388) < 1e-12);
  assert.deepEqual(
    [original.assessment?.retimedGust.covered, original.assessment?.retimedGust.required], [7, 9]);
  assert.equal(original.assessment?.retimedGust.status, "partial");
  assert.equal(original.assessment?.coveragePassed, false);
  assert.equal(original.assessment?.knownInputsWithinLimits, false);
  assert.equal(original.affected?.scenario, "sustained");
  assert.equal(original.priorPlanStatus, "superseded");
  assert.match(original.reviewAction, /Rerun the planner/);
  assert.doesNotMatch(original.reviewAction, /steer to|set heading|depart now|leave now/i);

  const worsened = compareForecastSnapshots(snapshots.original, snapshots.worsened, context());
  assert.equal(worsened.status, "compared");
  assert.equal(worsened.classification, "new-known-exceedance");
  assert.equal(worsened.trigger, true);
  assert.equal(worsened.priorPlanStatus, "superseded");
  assert.equal(worsened.deltas?.sustainedWindKn.comparable, true);
  assert.equal(worsened.deltas?.sustainedWindKn.prior, 14);
  assert.equal(worsened.deltas?.sustainedWindKn.current, 24);
  assert.equal(worsened.deltas?.sustainedWindKn.delta, 10);
  assert.equal(worsened.deltas?.gustKn.delta, undefined);
  assert.ok(Math.abs((worsened.deltas?.arrivalH.prior ?? 0) - 8.445316386846388) < 1e-12);
  assert.ok(Math.abs((worsened.deltas?.arrivalH.current ?? 0) - 7.746654562033133) < 1e-12);
  assert.equal(worsened.retiming?.priorOriginalCovered, 7);
  assert.equal(worsened.retiming?.priorRetimedCovered, 7);
  assert.equal(worsened.retiming?.currentOriginalCovered, 7);
  assert.equal(worsened.retiming?.currentRetimedCovered, 9);
  assert.equal(worsened.currentAssessment?.gustKn.value, 35);
  assert.equal(worsened.currentAssessment?.replayStatus, "met");
  assert.ok((worsened.currentAssessment?.arrivalH.value ?? 99) < 8);
  assert.match(worsened.reviewAction, /Rerun the planner/);
  assert.match(worsened.reviewAction, /not a steering instruction or departure instruction/);
  assert.doesNotMatch(worsened.reviewAction, /steer to|set heading|depart now|leave now/i);
  assert.equal(worsened.priorRevision?.revisionId, "rev-1");
  assert.equal(worsened.currentRevision?.revisionId, "rev-2");

  const lost = compareForecastSnapshots(snapshots.original, snapshots.coverageLost, context());
  assert.equal(lost.classification, "persistent-known-exceedance");
  assert.equal(lost.trigger, true);
  assert.equal(lost.priorPlanStatus, "superseded");
  assert.equal(lost.deltas?.gustKn.comparable, false);
  assert.equal(lost.deltas?.gustKn.delta, undefined);
  assert.equal(lost.currentAssessment?.gustKn.status, "unknown");
  assert.equal(lost.currentAssessment?.gustKn.value, undefined);
  assert.equal(lost.deltas?.coverageIntervals.comparable, false);

  const nonmaterial = compareForecastSnapshots(snapshots.original, snapshots.nonmaterial, context());
  assert.equal(nonmaterial.classification, "persistent-known-exceedance");
  assert.equal(nonmaterial.trigger, true);
  assert.equal(nonmaterial.priorPlanStatus, "superseded");
  assert.ok(Math.abs((nonmaterial.deltas?.sustainedWindKn.delta ?? 0) - 0.2) < 1e-12);
  assert.ok(Math.abs((nonmaterial.deltas?.sustainedWindKn.current ?? 0) - 14.2) < 1e-12);

  const duplicate = compareForecastSnapshots(snapshots.original, snapshots.duplicate, context());
  assert.equal(duplicate.status, "rejected");
  assert.equal(duplicate.classification, "rejected");
  assert.equal(duplicate.deltas, undefined);
  assert.match(duplicate.reason, /Duplicate/);

  const older = compareForecastSnapshots(snapshots.original, snapshots.older, context());
  assert.equal(older.status, "rejected");
  assert.equal(older.deltas, undefined);
  assert.match(older.reason, /Out-of-order/);

  const moved = compareForecastSnapshots(snapshots.original, snapshots.moved, context());
  assert.equal(moved.status, "new-baseline-required");
  const shiftedRoute = { ...route, miles: route.miles + 0.1 };
  const routeChanged = compareForecastSnapshots(snapshots.original, snapshots.worsened, context({ route: shiftedRoute }));
  assert.equal(routeChanged.status, "new-baseline-required");
  assert.equal(routeChanged.deltas, undefined);
  assert.equal(moved.classification, "new-baseline-required");
  assert.equal(moved.deltas, undefined);
  assert.equal(moved.priorPlanStatus, "outdated");
  assert.match(moved.reason, /new baseline/);
  assert.match(moved.reviewAction, /Do not splice/);

  const requiredCoverage = assessSnapshot(snapshots.original, context({
    limits: { ...fixtureLimits, requireIntervalCoverage: true },
  }));
  assert.equal(requiredCoverage.classification, "new-known-exceedance");
  assert.equal(requiredCoverage.assessment?.coveragePassed, false);

  assert.deepEqual(freezeSnapshot(snapshots.original), before.original);
  assert.deepEqual(freezeSnapshot(snapshots.worsened), before.worsened);
  assert.deepEqual(structuredClone(route), before.route);
});

test("worsened revision keeps original-schedule coverage distinct from retimed coverage", () => {
  const parent = runRetimedResilience(route, {
    ...plan.replay,
    field: (_row, _lane, time) => time >= 10.5 ? null :
      Object.freeze({ wind: time >= 9 ? 26 : 24, windFrom: 270, wave: time >= 9 ? 1.5 : 1.25, waveFrom: 270, period: 5 }),
  }, snapshots.worsened.gustBatch, fixtureMidnightUtcMs, locate);
  assert.equal(parent.rows[0].status, "met");
  assert.deepEqual([parent.rows[0].originalGust.covered, parent.rows[0].originalGust.required], [7, 9]);
  assert.deepEqual([parent.rows[0].retimedGust.covered, parent.rows[0].retimedGust.required], [9, 9]);
  assert.equal(parent.rows[0].retimedGust.peakKn, 35);
  const compared = compareForecastSnapshots(snapshots.original, snapshots.worsened, context());
  assert.equal(compared.currentAssessment?.rows[0].status, parent.rows[0].status);
  assert.equal(compared.work.scenarioEvaluations, 12);
  assert.ok(compared.work.fieldCalls <= mvp006aLimits.maxReplayFieldCalls);
  assert.ok(compared.work.gustAssessments <= mvp006aLimits.maxGustAssessments);
  assert.ok(compared.work.copyEntries <= mvp006aLimits.maxGustCopyEntries);
});

test("malformed timestamps, provenance and retrieval/issue-time confusion fail closed", () => {
  const uncalled = context();
  const badMidnight = cloneSnapshot(snapshots.original);
  badMidnight.midnightUtcMs += 1;
  assert.throws(() => assessSnapshot(badMidnight, uncalled), RangeError);
  const badRetrieval = cloneSnapshot(snapshots.original);
  badRetrieval.retrievedUtcMs = Number.NaN;
  assert.throws(() => assessSnapshot(badRetrieval, uncalled), RangeError);
  const equated = cloneSnapshot(snapshots.original);
  equated.provenance.modelIssueTime = equated.retrievedUtcMs;
  assert.throws(() => assessSnapshot(equated, uncalled), /Retrieval time must not be equated/);
  const inverted = cloneSnapshot(snapshots.original);
  inverted.validity.endUtcMs = inverted.validity.startUtcMs;
  assert.throws(() => assessSnapshot(inverted, uncalled), RangeError);
  const mismatchedUnits = cloneSnapshot(snapshots.worsened);
  Object.assign(mismatchedUnits.units, { wind: "mph" });
  assert.throws(() => compareForecastSnapshots(snapshots.original, mismatchedUnits, uncalled), /units/);
  mismatchedUnits.units.wind = "kn";
  Object.assign(mismatchedUnits.frames, { geometry: "latitude" });
  assert.throws(() => assessSnapshot(mismatchedUnits, uncalled), /frames/);
});

test("invalid synthetic limits and thresholds are rejected", () => {
  const uncalled = context();
  assert.throws(() => assessSnapshot(snapshots.original, context({
    ...uncalled, limits: { ...fixtureLimits, sustainedWindKn: -1 },
  })), RangeError);
  assert.throws(() => assessSnapshot(snapshots.original, context({
    ...uncalled, limits: { ...fixtureLimits, gustKn: Number.NaN },
  })), RangeError);
  assert.throws(() => assessSnapshot(snapshots.original, context({
    ...uncalled, limits: { ...fixtureLimits, hsM: Number.POSITIVE_INFINITY },
  })), RangeError);
  assert.throws(() => assessSnapshot(snapshots.original, context({
    ...uncalled, thresholds: { ...fixtureThresholds, sustainedWindKn: 21 },
  })), /inverted/);
});

test("budget exhaustion and oversized inputs fail before fabricated metrics", () => {
  const uncalled = context();
  assert.throws(() => assessSnapshot(snapshots.original, context({
    ...uncalled, route: { ...route, legs: Array(65).fill(route.legs[0]) },
  })), RangeError);
  const hugeLocate = Object.assign((row: number, lane: number) => locate(row, lane), { levels: 1000 });
  assert.throws(() => assessSnapshot(snapshots.original, context({ ...uncalled, locate: hugeLocate })), RangeError);
  assert.throws(() => compareForecastSnapshots(snapshots.original, snapshots.worsened, context({
    maxReplayFieldCalls: 8,
  })), /budget exceeded/);
  assert.equal(mvp006aLimits.maxReplayFieldCalls, 2 * mvp003bLimits.maxReplayFieldCalls);
  assert.equal(mvp006aLimits.maxGustAssessments, 24);
  assert.equal(mvp006aLimits.maxGustCopyEntries, 23040);
  assert.equal(mvp006aLimits.maxScenarioEvaluations, 12);
});

test("nonzero manoeuvre delay keeps retimed gust exposure unknown", () => {
  const sea = { wind: 14, windFrom: 340, wave: 0.75, waveFrom: 270, period: 5 };
  const turning = planTrip({ earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 },
    0, () => sea, "fallback", true, undefined, exampleComfort);
  const turned = turning.options.find(option => option.route.manoeuvres > 0)!.route;
  assert.ok(turned.manoeuvres > 0);
  const demoPoints = plannerPoints;
  const demoFixture = buildTwoDayFixture(demoPoints);
  const demoFix = { ...position(0, 4), utcMs: fixtureMidnightUtcMs + 6 * hour };
  const snap = makeSnapshot({
    snapshotId: "syn-wx-turn", revisionId: "rev-1", revisionSeq: 1,
    retrievedUtcMs: demoFixture.forecasts[0].retrieved, route: turned, fix: demoFix,
    binding: { replay: turning.replay, locate: position }, pointsBatch: demoFixture.forecasts,
    replayWeather: { ...originalReplayWeather, windBeforeKn: 14, windAfterKn: 14, waveBeforeM: 0.75, waveAfterM: 0.75,
      gapAtHours: null, windFromDeg: 340, waveFromDeg: 270 },
  });
  const locateTurn = Object.assign((row: number, lane: number) => position(row, lane), { levels });
  const result = assessSnapshot(snap, {
    route: turned, replay: turning.replay, locate: locateTurn, confirmedFix: demoFix,
    limits: fixtureLimits, thresholds: fixtureThresholds,
  });
  assert.equal(result.assessment?.replayStatus, "met");
  assert.equal(result.assessment?.retimedGust.status, "unknown");
  assert.equal(result.assessment?.gustKn.status, "unknown");
  assert.equal(result.assessment?.gustKn.value, undefined);
  assert.equal(result.trigger, true);
});

test("deterministic comparison output is stable across repeats", () => {
  const first = compareForecastSnapshots(snapshots.original, snapshots.worsened, context());
  const second = compareForecastSnapshots(snapshots.original, snapshots.worsened, context());
  assert.deepEqual(first.classification, second.classification);
  assert.deepEqual(first.deltas, second.deltas);
  assert.deepEqual(first.retiming, second.retiming);
  assert.equal(first.work.fieldCalls, second.work.fieldCalls);
});

test("series, revision, retrieval and model chronology are independent gates", () => {
  const { original, worsened, older, duplicate } = snapshots;
  for (const candidate of [
    { ...worsened, snapshotId: "other" },
    { ...worsened, revisionId: original.revisionId },
    { ...worsened, snapshotId: "other", revisionId: original.revisionId },
    ...[older, duplicate].map(s => ({ ...s, revisionId: "later", revisionSeq: 9 })),
  ]) {
    const result = compareForecastSnapshots(original, candidate, context());
    assert.equal(result.status, "rejected");
    assert.equal(result.work.fieldCalls, 0);
  }
  const future = cloneSnapshot(original);
  future.provenance.modelIssueTime = future.retrievedUtcMs + 1;
  assert.throws(() => assessSnapshot(future, context()), /after retrieval/);
});

test("origin, time, departure, physical corridor and performance bind both entrypoints", () => {
  const { original, worsened } = snapshots;
  for (const fix of [snapshots.movedFix, { ...confirmedFix, utcMs: confirmedFix.utcMs + hour }]) {
    const result = assessSnapshot({ ...original, fix }, context({ confirmedFix: fix }));
    assert.equal(result.status, "new-baseline-required");
  }
  assert.equal(assessSnapshot({ ...original, departureHours: 7 }, context()).status, "new-baseline-required");
  const moved = Object.assign((row: number, lane: number) => {
    const p = locate(row, lane);
    return { ...p, latitude: p.latitude + row / 1000 };
  }, { levels: grid.levels });
  for (const changed of [
    context({ replay: { ...plan.replay, grid: { ...grid, position: moved } }, locate: moved }),
    context({ replay: { ...plan.replay, model: { ...polar, motorKn: 6 } } }),
    context({ replay: { ...plan.replay, trip: { ...plan.replay.trip, arriveBy: 13 } } }),
  ]) {
    assert.equal(compareForecastSnapshots(original, worsened, changed).status, "new-baseline-required");
    assert.equal(assessSnapshot(original, changed).work.fieldCalls, 0);
  }
});

// Remove unrelated stress failures and fill the synthetic gap to isolate each decision.
const cleanContext = context({
  replay: { ...plan.replay, trip: { ...plan.replay.trip, waveLimit: 4, windLimit: 40 } },
  limits: { ...fixtureLimits, sustainedWindKn: 30, gustKn: 60, hsM: 4, requireIntervalCoverage: true },
});
function clean(seq: number, wind = 14, partial = false, binding = cleanContext) {
  const batch = cloneSnapshot(snapshots.original).gustBatch;
  if (!partial) for (const cell of batch) {
    cell.gust!.values.set(fixtureMidnightUtcMs + 9 * hour, 25);
    cell.gust!.quality = "known";
  }
  return makeSnapshot({ route, binding, fix: confirmedFix, pointsBatch: batch,
    snapshotId: "control", revisionId: String(seq), revisionSeq: seq,
    retrievedUtcMs: snapshots.original.retrievedUtcMs + seq * hour,
    replayWeather: { ...originalReplayWeather, windBeforeKn: wind, windAfterKn: wind, gapAtHours: null } });
}

test("matched stress crossing, persistent breach and improvement still above limit", () => {
  const ctx = { ...cleanContext, limits: { ...cleanContext.limits, sustainedWindKn: 24.1 } };
  const crossed = compareForecastSnapshots(clean(1), clean(2, 14.2), ctx);
  assert.equal(crossed.classification, "new-known-exceedance");
  assert.equal(crossed.affected?.scenario, "sustained");
  assert.equal(crossed.trigger, true);
  const persistent = compareForecastSnapshots(clean(1, 15.5), clean(2, 14.2), ctx);
  assert.equal(persistent.classification, "persistent-known-exceedance");
  assert.equal(persistent.trigger, true);
  assert.notEqual(persistent.priorPlanStatus, "current");
});

test("complete controls distinguish unchanged, reduced margin, material worsening and improvement", () => {
  for (const [before, wind, classification] of [[14, 14, "unchanged-nonmaterial"], [14, 14.2, "reduced-margin"],
    [14, 15, "material-deterioration"], [15, 14, "material-improvement"]] as const) {
    const result = compareForecastSnapshots(clean(1, before), clean(2, wind), cleanContext);
    assert.equal(result.classification, classification, JSON.stringify(result.currentAssessment?.rows));
    assert.equal(result.trigger, wind !== before);
    assert.equal(result.priorPlanStatus === "current", wind === before);
  }
});

test("partial to partial, one missing sample, mixed breach and unknown replay", () => {
  const partial = compareForecastSnapshots(clean(1, 14, true), clean(2, 14, true), cleanContext);
  assert.equal(partial.classification, "unavailable-invalid-coverage");
  assert.equal(partial.trigger, true);
  assert.equal(partial.deltas?.gustKn.comparable, false);
  assert.equal(partial.affected?.intervalEndUtcMs, undefined);
  const one = clean(2);
  const gust = one.gustBatch[16].gust!;
  gust.values.set(fixtureMidnightUtcMs + 9 * hour, null);
  gust.quality = "partial";
  const loss = compareForecastSnapshots(clean(1), one, cleanContext);
  assert.equal(loss.currentAssessment?.retimedGust.covered, 8);
  assert.equal(loss.classification, "unavailable-invalid-coverage");
  one.replayWeather.windBeforeKn = 31;
  one.replayWeather.windAfterKn = 31;
  for (const cell of one.gustBatch) {
    for (const k of cell.gust!.values.keys()) cell.gust!.values.set(k, null);
    cell.gust!.quality = "unknown";
  }
  const mixed = compareForecastSnapshots(clean(1), one, cleanContext);
  assert.equal(mixed.classification, "new-known-exceedance");
  assert.equal(mixed.currentAssessment?.gustKn.value, undefined);
  assert.equal(mixed.deltas?.gustKn.delta, undefined);
  const failed = clean(2, 41);
  const failure = assessSnapshot(failed, cleanContext);
  assert.deepEqual(failure.assessment?.rows[0].breaches, ["replay wind"]);
  assert.equal(failure.assessment?.sustainedWindKn.value, undefined);
  assert.equal(failure.assessment?.retimedGust.sampledTimeEnvelopeUtcMs, undefined);
  failed.replayWeather.gapAtHours = 0;
  assert.equal(assessSnapshot(failed, cleanContext).classification, "unavailable-invalid-coverage");
});

test("bounded preflight rejects malformed input before any geometry sampling or batch clone", () => {
  const guarded = context({ locate: () => assert.fail("sampled before validation") });
  for (const mutate of [
    (s: ForecastSnapshot) => { s.gustBatch = Array(121).fill(s.gustBatch[0]); },
    (s: ForecastSnapshot) => { delete s.gustBatch[1]; },
    (s: ForecastSnapshot) => { s.gustBatch[0].members = Array(50000); },
    (s: ForecastSnapshot) => { s.gustBatch[0].current = s.gustBatch[0].wind; },
    (s: ForecastSnapshot) => { s.gustBatch[0].gust!.quality = "known"; },
    (s: ForecastSnapshot) => { s.gustBatch[0].gust!.retrieved++; },
    (s: ForecastSnapshot) => { Object.assign(s.gustBatch[0].gust!, { nativeResolution: "hourly" }); },
    (s: ForecastSnapshot) => { s.revisionId = "x".repeat(129); },
    (s: ForecastSnapshot) => {
      const values = s.gustBatch[0].gust!.values;
      values.delete(s.midnightUtcMs);
      values.set(s.midnightUtcMs + 48 * hour, 1);
    },
    ...["values", "direction", "period"].map(key => (s: ForecastSnapshot) => {
      const values = new Map(Array.from({ length: 49 }, (_, i) => [s.midnightUtcMs + i * hour, 1] as const));
      Object.defineProperty(values, Symbol.iterator, { value() { assert.fail("iterated oversized map"); } });
      Object.assign(s.gustBatch[0].waves, { [key]: values });
    }),
  ]) {
    const bad = cloneSnapshot(snapshots.worsened);
    mutate(bad);
    Object.defineProperty(bad, "unused", { enumerable: true, get() { assert.fail("copied invalid snapshot"); } });
    assert.throws(() => assessSnapshot(bad, guarded), RangeError);
    assert.throws(() => compareForecastSnapshots(snapshots.original, bad, guarded), RangeError);
  }
  assert.throws(() => assessSnapshot(snapshots.original, context({ route: { ...route, legs: Array(4) } })), RangeError);
});

test("validation budget, source identity and optional map sizes are enforced before replay", () => {
  assert.throws(() => validateSnapshot(snapshots.original, { ops: mvp006aLimits.maxComparisonOps - 20 }), /budget exceeded/);
  const bad = cloneSnapshot(snapshots.worsened);
  bad.gustBatch[0].gust!.source = "different";
  assert.throws(() => compareForecastSnapshots(snapshots.original, bad, context({ maxReplayFieldCalls: 1 })), /source/);
  const sparse = cloneSnapshot(snapshots.original);
  Object.assign(sparse.gustBatch, { 1: 1 });
  assert.throws(() => assessSnapshot(sparse, context()), RangeError);
});

test("a valid but different UTC epoch is incompatible even when all series move with it", () => {
  const next = cloneSnapshot(snapshots.worsened);
  const day = 24 * hour;
  next.midnightUtcMs += day;
  next.validity.startUtcMs += day;
  next.validity.endUtcMs += day;
  next.fix.utcMs += day;
  for (const cell of next.gustBatch) {
    for (const values of [cell.wind.values, cell.wind.direction, cell.waves.values,
      cell.waves.direction, cell.waves.period, cell.gust!.values]) {
      if (!values) continue;
      const entries = [...values];
      values.clear();
      for (const [time, value] of entries) values.set(time + day, value);
    }
  }
  assert.throws(() => compareForecastSnapshots(snapshots.original, next, context()), /common UTC epoch/);
});

test("equal partial counts with different gaps never establish matched evidence", () => {
  const before = clean(1), after = clean(2);
  for (const [s, index] of [[before, 16], [after, 19]] as const) {
    const gust = s.gustBatch[index].gust!;
    gust.values.set(fixtureMidnightUtcMs + 9 * hour, null);
    gust.quality = "partial";
  }
  const result = compareForecastSnapshots(before, after, cleanContext);
  assert.equal(result.priorAssessment?.retimedGust.covered, 8);
  assert.equal(result.currentAssessment?.retimedGust.covered, 8);
  assert.equal(result.classification, "unavailable-invalid-coverage");
  assert.equal(result.deltas?.gustKn.delta, undefined);
  assert.equal(result.affected?.intervalEndUtcMs, undefined);
});

// Keep the high-wind stress rows within the synthetic performance table.
const extended = { ...cleanContext, replay: { ...cleanContext.replay,
  trip: { ...cleanContext.replay.trip, windLimit: 60 },
  model: { polar: { winds: [...polar.polar.winds, 60],
    rows: polar.polar.rows.map(row => ({ ...row, speeds: [...row.speeds, 7] })) } },
} };

test("retiming between two fully sampled passages can change the denominator", () => {
  const ctx = { ...extended, limits: { ...cleanContext.limits, sustainedWindKn: 60 } };
  const prior = clean(1, 14, false, ctx);
  for (const [wind, count] of [[18, 10], [20, 11]]) {
    const result = compareForecastSnapshots(prior, clean(2, wind, false, ctx), ctx);
    assert.ok(result.priorAssessment?.rows.every(row => row.complete));
    assert.ok(result.currentAssessment?.rows.every(row => row.complete));
    assert.equal(result.priorAssessment?.retimedGust.required, 9);
    assert.equal(result.currentAssessment?.retimedGust.required, count);
    assert.equal(result.classification, "material-deterioration");
    assert.equal(result.deltas?.gustKn.comparable, true);
    assert.equal(result.deltas?.coverageIntervals.comparable, false);
  }
});

test("incomplete prior samples alone prevent an unchanged decision", () => {
  const result = compareForecastSnapshots(clean(1, 14, true), clean(2), cleanContext);
  assert.equal(result.priorAssessment?.coveragePassed, false);
  assert.ok(result.currentAssessment?.rows.every(row => row.complete));
  assert.equal(result.classification, "unavailable-invalid-coverage");
  assert.equal(result.trigger, true);
  assert.equal(result.deltas?.gustKn.delta, undefined);
});

test("a rejected duplicate cannot reset a breached plan to current", () => {
  const breached = clean(1, 31, false, extended);
  assert.equal(assessSnapshot(breached, extended).priorPlanStatus, "superseded");
  const duplicate = compareForecastSnapshots(breached, breached, extended);
  assert.equal(duplicate.status, "rejected");
  assert.equal(duplicate.priorPlanStatus, "not-assessed");
  assert.equal(duplicate.work.fieldCalls, 0);
});

test("a replay gap leaves the earlier breach unresolved without a fabricated current peak", () => {
  const next = clean(2, 31, false, extended);
  next.replayWeather.gapAtHours = 0;
  const result = compareForecastSnapshots(clean(1, 31, false, extended), next, extended);
  assert.equal(result.classification, "unavailable-invalid-coverage");
  assert.match(result.reason, /Prior breach unresolved: baseline sustainedWindKn/);
  assert.equal(result.currentAssessment?.sustainedWindKn.value, undefined);
  assert.equal(result.trigger, true);
});

test("a later retrieval cannot roll back a known model issue time", () => {
  const before = clean(1), after = clean(2);
  before.provenance.modelIssueTime = before.retrievedUtcMs - hour;
  after.provenance.modelIssueTime = before.provenance.modelIssueTime - 24 * hour;
  const result = compareForecastSnapshots(before, after, cleanContext);
  assert.equal(result.status, "rejected");
  assert.equal(result.priorPlanStatus, "not-assessed");
  assert.equal(result.work.fieldCalls, 0);
  after.provenance.modelIssueTime = before.provenance.modelIssueTime;
  assert.equal(compareForecastSnapshots(before, after, cleanContext).status, "compared");
});

test("replay restrictions are part of the baseline identity", () => {
  const rules = { midnight: fixtureMidnightUtcMs, referenceHeight: 1, minWavePeriodS: 4 };
  const withRules = (patch: Partial<typeof rules> & { noNightSailing?: boolean; noNightArrival?: boolean }) => ({
    ...cleanContext, replay: { ...cleanContext.replay, trip: { ...cleanContext.replay.trip, rules: { ...rules, ...patch } } },
  });
  const ctx = withRules({});
  const before = clean(1, 14, false, ctx), after = clean(2, 14, false, ctx);
  assert.equal(compareForecastSnapshots(before, after, ctx).status, "compared");
  for (const changed of [cleanContext, withRules({ minWavePeriodS: 6 }), withRules({ referenceHeight: 2 }),
    withRules({ noNightArrival: true }), withRules({ noNightSailing: true }), withRules({ midnight: rules.midnight + 24 * hour })]) {
    const result = compareForecastSnapshots(before, after, changed);
    assert.equal(result.status, "new-baseline-required");
    assert.equal(result.work.fieldCalls, 0);
  }
});
