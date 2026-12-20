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
const snapshots = buildFixtureSnapshots(route, confirmedFix, points);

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
  assert.equal(original.classification, "assessed-known-inputs");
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
  assert.equal(original.assessment?.knownInputsWithinLimits, true);
  assert.match(original.reason, /not a safety clearance/);
  assert.equal(original.priorPlanStatus, "current");
  assert.match(original.reviewAction, /not a safety clearance, steering instruction or departure instruction/);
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
  assert.equal(worsened.deltas?.gustKn.delta, 0);
  assert.ok(Math.abs((worsened.deltas?.arrivalH.prior ?? 0) - 8.445316386846388) < 1e-12);
  assert.ok(Math.abs((worsened.deltas?.arrivalH.current ?? 0) - 7.746654562033133) < 1e-12);
  assert.equal(worsened.retiming?.priorOriginalCovered, 7);
  assert.equal(worsened.retiming?.priorRetimedCovered, 7);
  assert.equal(worsened.retiming?.currentOriginalCovered, 7);
  assert.equal(worsened.retiming?.currentRetimedCovered, 9);
  assert.equal(worsened.currentAssessment?.retimedGust.peakKn ?? worsened.currentAssessment?.gustKn.value, 35);
  assert.equal(worsened.currentAssessment?.replayStatus, "met");
  assert.ok((worsened.currentAssessment?.arrivalH.value ?? 99) < 8);
  assert.match(worsened.reviewAction, /Rerun the planner/);
  assert.match(worsened.reviewAction, /not a steering instruction or departure instruction/);
  assert.doesNotMatch(worsened.reviewAction, /steer to|set heading|depart now|leave now/i);
  assert.equal(worsened.priorRevision?.revisionId, "rev-1");
  assert.equal(worsened.currentRevision?.revisionId, "rev-2");

  const lost = compareForecastSnapshots(snapshots.original, snapshots.coverageLost, context());
  assert.equal(lost.classification, "unavailable-invalid-coverage");
  assert.equal(lost.trigger, true);
  assert.equal(lost.priorPlanStatus, "outdated");
  assert.equal(lost.deltas?.gustKn.comparable, false);
  assert.equal(lost.deltas?.gustKn.delta, undefined);
  assert.equal(lost.currentAssessment?.gustKn.status, "unknown");
  assert.equal(lost.currentAssessment?.gustKn.value, undefined);
  assert.equal(lost.deltas?.coverageIntervals.comparable, false);

  const nonmaterial = compareForecastSnapshots(snapshots.original, snapshots.nonmaterial, context());
  assert.equal(nonmaterial.classification, "unchanged-nonmaterial");
  assert.equal(nonmaterial.trigger, false);
  assert.equal(nonmaterial.priorPlanStatus, "current");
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
  assert.equal(requiredCoverage.classification, "unavailable-invalid-coverage");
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
  const uncalled = context({
    replay: { ...plan.replay, field() { assert.fail("Weather sampled before rejecting snapshot"); } },
  });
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
  mismatchedUnits.units.wind = "kn";
  mismatchedUnits.frames.geometry = "corridor-row-lane";
  mismatchedUnits.midnightUtcMs = snapshots.original.midnightUtcMs + 24 * hour;
  mismatchedUnits.validity = {
    startUtcMs: mismatchedUnits.midnightUtcMs,
    endUtcMs: mismatchedUnits.midnightUtcMs + 48 * hour,
  };
  assert.throws(() => compareForecastSnapshots(snapshots.original, mismatchedUnits, uncalled), /common UTC epoch/);
});

test("invalid synthetic limits and thresholds are rejected", () => {
  const uncalled = context({
    replay: { ...plan.replay, field() { assert.fail("Weather sampled before rejecting limits"); } },
  });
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
  const uncalled = context({
    replay: { ...plan.replay, field() { assert.fail("Weather sampled before rejecting oversized input"); } },
  });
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
  const demoFix = { latitude: 39.27, longitude: 20.33, utcMs: fixtureMidnightUtcMs + 6 * hour };
  const snap = makeSnapshot({
    snapshotId: "syn-wx-turn", revisionId: "rev-1", revisionSeq: 1,
    retrievedUtcMs: demoFixture.forecasts[0].retrieved, route: turned, fix: demoFix,
    pointsBatch: demoFixture.forecasts,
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
  assert.equal(result.classification, "unavailable-invalid-coverage");
});

test("deterministic comparison output is stable across repeats", () => {
  const first = compareForecastSnapshots(snapshots.original, snapshots.worsened, context());
  const second = compareForecastSnapshots(snapshots.original, snapshots.worsened, context());
  assert.deepEqual(first.classification, second.classification);
  assert.deepEqual(first.deltas, second.deltas);
  assert.deepEqual(first.retiming, second.retiming);
  assert.equal(first.work.fieldCalls, second.work.fieldCalls);
});
