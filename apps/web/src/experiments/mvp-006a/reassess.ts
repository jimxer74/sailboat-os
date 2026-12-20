import { hour } from "../../ionian-forecast";
import type { Route } from "../../voyage-planner";
import { runRetimedResilience, type ScenarioRow } from "../mvp-003b/scenarios";
import { mvp006aLimits, mvp006aQualifications } from "./limits";
import {
  cloneSnapshot, fieldFromWeather, fingerprintFix, fingerprintRoute, reject, sameFix, validateSnapshot,
} from "./snapshot";
import type {
  Classification, ComparisonContext, CoverageMetric, ForecastSnapshot, KnownMetric, MaterialThresholds,
  MetricDelta, PlanStatus, ReassessmentResult, SnapshotAssessment, SyntheticLimits,
} from "./types";

type Locate = ComparisonContext["locate"];
type Work = ReassessmentResult["work"];

const reviewAssess = "Review the assessed remaining passage against the caller synthetic limits. This is not a safety clearance, steering instruction or departure instruction.";
const reviewRerun = "Rerun the planner and review remaining-passage alternatives against the newer forecast. Keep the prior plan visible. This is not a steering instruction or departure instruction.";
const reviewBaseline = "Request a new baseline from the caller-confirmed fix and remaining-route geometry. Do not splice the prior trajectory. This is not a steering instruction or departure instruction.";
const reviewReject = "Reject the revision comparison and keep the prior plan visible until a valid newer snapshot is supplied. This is not a steering instruction or departure instruction.";

function emptyWork(): Work {
  return { comparisonOps: 0, fieldCalls: 0, gustAssessments: 0, copyEntries: 0, scenarioEvaluations: 0 };
}

function revisionMeta(snapshot: ForecastSnapshot) {
  return {
    snapshotId: snapshot.snapshotId, revisionId: snapshot.revisionId, revisionSeq: snapshot.revisionSeq,
    retrievedUtcMs: snapshot.retrievedUtcMs, midnightUtcMs: snapshot.midnightUtcMs,
    modelIssueTime: snapshot.provenance.modelIssueTime,
  };
}

function known(value: number | undefined, replayStatus: ScenarioRow["status"]): KnownMetric {
  if (replayStatus !== "met" || value === undefined || !Number.isFinite(value))
    return { status: replayStatus === "failed" ? "invalid" : "unknown" };
  return { value, status: "known" };
}

function coverageFrom(row: ScenarioRow, window: ScenarioRow["retimedGust"], midnight: number, route: Route,
    locate: Locate, work: { ops: number }): CoverageMetric {
  const legs = window.basis === "retimed" && row.completedLegs?.length
    ? row.completedLegs.map(leg => ({ start: leg.start, end: leg.end, from: leg.from, endPoint: leg.endPoint }))
    : route.legs.map((leg, index) => ({
      start: leg.start, end: leg.end,
      from: index ? route.legs[index - 1].endPoint : { row: 0, lane: 4 },
      endPoint: leg.endPoint,
    }));
  const intervalEndsUtcMs: number[] = [];
  const missingIntervalKeys: string[] = [];
  const seen = new Set<string>();
  for (const [index, leg] of legs.entries()) {
    work.ops++;
    if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
    const startUtc = midnight + Math.round(leg.start * hour);
    const endUtc = midnight + Math.round(leg.end * hour);
    const from = "from" in leg && leg.from ? leg.from : (index ? legs[index - 1].endPoint : { row: 0, lane: 4 });
    for (const fraction of [0, 0.5, 1]) {
      work.ops++;
      locate(from.row + fraction * (leg.endPoint.row - from.row), from.lane + fraction * (leg.endPoint.lane - from.lane));
      for (let cursor = Math.floor(startUtc / hour) * hour; cursor < endUtc; cursor += hour) {
        work.ops++;
        if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
        const end = cursor + hour;
        const key = String(end);
        if (!seen.has(key)) {
          seen.add(key);
          intervalEndsUtcMs.push(end);
        }
      }
    }
  }
  intervalEndsUtcMs.sort((a, b) => a - b);
  if (window.covered < window.required)
    missingIntervalKeys.push(`covered ${window.covered}/${window.required}`);
  return {
    status: window.status, covered: window.covered, required: window.required,
    replayCompleted: window.replayCompleted, coverageBasis: window.coverageBasis,
    intervalEndsUtcMs, missingIntervalKeys,
  };
}

function validateLimits(limits: SyntheticLimits, thresholds: MaterialThresholds) {
  const positives = [limits.sustainedWindKn, limits.gustKn, limits.hsM, limits.arrivalH];
  const changes = [thresholds.sustainedWindKn, thresholds.gustKn, thresholds.hsM, thresholds.arrivalH,
    thresholds.coverageIntervals];
  if (positives.some(value => !Number.isFinite(value) || value <= 0))
    reject("Synthetic limits must be finite and positive");
  if (changes.some(value => !Number.isFinite(value) || value < 0))
    reject("Material-change thresholds must be finite and nonnegative");
  if (typeof limits.requireIntervalCoverage !== "boolean")
    reject("Coverage constraint flag is invalid");
  if (thresholds.sustainedWindKn > limits.sustainedWindKn || thresholds.gustKn > limits.gustKn ||
      thresholds.hsM > limits.hsM || thresholds.arrivalH > limits.arrivalH)
    reject("Material-change thresholds are inverted relative to synthetic limits");
}

function validateContext(context: ComparisonContext, work: { ops: number }) {
  if (!context || !context.route || !Array.isArray(context.route.legs)) reject("Comparison context is missing");
  if (context.route.legs.length < 1 || context.route.legs.length > mvp006aLimits.maxLegs)
    reject("Route exceeds the MVP-006A leg budget");
  if (!Number.isFinite(context.route.departure) || !Number.isFinite(context.route.arrival) ||
      context.route.arrival <= context.route.departure || context.route.arrival > mvp006aLimits.maxHorizonHours)
    reject("Route exceeds the 48-hour fixture horizon");
  work.ops += context.route.legs.length;
  const levels = context.locate?.levels ?? 12;
  if (!Number.isInteger(levels) || levels < 2 || levels > mvp006aLimits.maxLocateLevels || levels % 2)
    reject("Locate levels exceed the bounded sampling budget");
  if (!context.confirmedFix) reject("Caller-confirmed fixture fix is required");
  validateLimits(context.limits, context.thresholds);
  if (context.maxReplayFieldCalls !== undefined &&
      (!Number.isSafeInteger(context.maxReplayFieldCalls) || context.maxReplayFieldCalls < 1 ||
        context.maxReplayFieldCalls > mvp006aLimits.parent.maxReplayFieldCalls))
    reject("Replay field-evaluation budget is invalid");
}

function compatiblePair(prior: ForecastSnapshot, current: ForecastSnapshot) {
  if (prior.midnightUtcMs !== current.midnightUtcMs) reject("Snapshots do not share a common UTC epoch");
  if (prior.units.wind !== current.units.wind || prior.units.gust !== current.units.gust ||
      prior.units.hs !== current.units.hs || prior.units.arrival !== current.units.arrival)
    reject("Snapshot units are incompatible");
  if (prior.frames.time !== current.frames.time || prior.frames.geometry !== current.frames.geometry)
    reject("Snapshot frames are incompatible");
}

function geometryMismatch(prior: ForecastSnapshot, current: ForecastSnapshot, context: ComparisonContext) {
  const routePrint = fingerprintRoute(context.route);
  if (prior.routeFingerprint !== routePrint || current.routeFingerprint !== routePrint) return true;
  if (!sameFix(prior.fix, context.confirmedFix) || !sameFix(current.fix, context.confirmedFix)) return true;
  if (!sameFix(prior.fix, current.fix)) return true;
  if (prior.departureHours !== current.departureHours || prior.departureHours !== context.route.departure) return true;
  return false;
}

function assessKnown(assessment: SnapshotAssessment, limits: SyntheticLimits) {
  const metrics = [assessment.sustainedWindKn, assessment.gustKn, assessment.hsM, assessment.arrivalH];
  if (metrics.some(metric => metric.status !== "known" || metric.value === undefined)) return false;
  if (assessment.sustainedWindKn.value! > limits.sustainedWindKn) return false;
  if (assessment.gustKn.value! > limits.gustKn) return false;
  if (assessment.hsM.value! > limits.hsM) return false;
  if (assessment.arrivalH.value! > limits.arrivalH) return false;
  return true;
}

function coveragePassed(assessment: SnapshotAssessment, limits: SyntheticLimits) {
  if (!limits.requireIntervalCoverage) {
    return assessment.retimedGust.replayCompleted && assessment.retimedGust.covered === assessment.retimedGust.required &&
      assessment.retimedGust.required > 0 && assessment.retimedGust.status !== "unknown" &&
      assessment.retimedGust.status !== "invalid" && assessment.retimedGust.status !== "failed";
  }
  return assessment.replayStatus === "met" && assessment.retimedGust.replayCompleted &&
    assessment.retimedGust.covered === assessment.retimedGust.required && assessment.retimedGust.required > 0 &&
    assessment.retimedGust.status !== "unknown" && assessment.retimedGust.status !== "invalid" &&
    assessment.retimedGust.status !== "failed";
}

function runSnapshot(snapshot: ForecastSnapshot, context: ComparisonContext, work: Work): SnapshotAssessment {
  const cloned = cloneSnapshot(snapshot);
  const parentBudget = context.maxReplayFieldCalls ?? mvp006aLimits.parent.maxReplayFieldCalls;
  const remainingCalls = mvp006aLimits.maxReplayFieldCalls - work.fieldCalls;
  if (remainingCalls < 1) reject("Replay field-evaluation budget exceeded");
  const matrix = runRetimedResilience(
    context.route,
    { ...context.replay, field: fieldFromWeather(cloned.replayWeather) } as Parameters<typeof runRetimedResilience>[1],
    cloned.gustBatch,
    cloned.midnightUtcMs,
    context.locate,
    Math.min(parentBudget, remainingCalls) as Parameters<typeof runRetimedResilience>[5],
  );
  work.fieldCalls += matrix.fieldCalls;
  work.gustAssessments += matrix.gustAssessments;
  work.copyEntries += matrix.copyEntries;
  work.scenarioEvaluations += matrix.rows.length;
  if (work.fieldCalls > mvp006aLimits.maxReplayFieldCalls) reject("Replay field-evaluation budget exceeded");
  if (work.gustAssessments > mvp006aLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
  if (work.copyEntries > mvp006aLimits.maxGustCopyEntries) reject("Gust copy budget exceeded");
  if (work.scenarioEvaluations > mvp006aLimits.maxScenarioEvaluations)
    reject("Scenario evaluation budget exceeded");
  const baseline = matrix.rows[0];
  const ops = { ops: work.comparisonOps };
  const originalScheduleGust = coverageFrom(baseline, baseline.originalGust, cloned.midnightUtcMs, context.route,
    context.locate, ops);
  const retimedGust = coverageFrom(baseline, baseline.retimedGust, cloned.midnightUtcMs, context.route,
    context.locate, ops);
  work.comparisonOps = ops.ops;
  const assessment: SnapshotAssessment = {
    snapshotId: cloned.snapshotId, revisionId: cloned.revisionId, revisionSeq: cloned.revisionSeq,
    retrievedUtcMs: cloned.retrievedUtcMs, midnightUtcMs: cloned.midnightUtcMs,
    modelIssueTime: cloned.provenance.modelIssueTime,
    replayStatus: baseline.status,
    sustainedWindKn: known(baseline.peakSustainedKn, baseline.status),
    gustKn: baseline.retimedGust.peakKn === undefined || baseline.status !== "met"
      ? { status: baseline.retimedGust.status === "failed" ? "invalid" : "unknown" }
      : { value: baseline.retimedGust.peakKn, status: "known" },
    hsM: known(baseline.peakHsM, baseline.status),
    arrivalH: known(baseline.arrival, baseline.status),
    originalScheduleGust, retimedGust,
    knownInputsWithinLimits: false, coveragePassed: false, clearance: false,
    rows: matrix.rows.map(row => ({
      scenario: row.scenario.id, status: row.status, arrival: row.arrival, peakSustainedKn: row.peakSustainedKn,
      peakHsM: row.peakHsM, retimedCovered: row.retimedGust.covered, retimedRequired: row.retimedGust.required,
      retimedPeakKn: row.retimedGust.peakKn, firstFailure: row.firstFailure,
    })),
  };
  assessment.knownInputsWithinLimits = assessKnown(assessment, context.limits);
  assessment.coveragePassed = coveragePassed(assessment, context.limits);
  if (context.limits.requireIntervalCoverage && !assessment.coveragePassed)
    assessment.knownInputsWithinLimits = false;
  return assessment;
}

function delta(prior: KnownMetric | { value?: number; status: string }, current: KnownMetric | { value?: number; status: string }): MetricDelta {
  if (prior.status !== "known" || current.status !== "known" || prior.value === undefined || current.value === undefined)
    return { comparable: false, prior: prior.value, current: current.value };
  return { comparable: true, prior: prior.value, current: current.value, delta: current.value - prior.value };
}

function coverageDelta(prior: CoverageMetric, current: CoverageMetric): MetricDelta {
  if (prior.required === 0 || current.required === 0 || prior.status === "unknown" || current.status === "unknown" ||
      prior.status === "invalid" || current.status === "invalid" || prior.status === "failed" || current.status === "failed")
    return { comparable: false, prior: prior.covered, current: current.covered };
  return { comparable: true, prior: prior.covered, current: current.covered, delta: current.covered - prior.covered };
}

function exceeds(metric: KnownMetric, limit: number) {
  return metric.status === "known" && metric.value !== undefined && metric.value > limit;
}

function margin(metric: KnownMetric, limit: number) {
  return metric.status === "known" && metric.value !== undefined ? limit - metric.value : undefined;
}

function classify(prior: SnapshotAssessment, current: SnapshotAssessment, limits: SyntheticLimits,
    thresholds: MaterialThresholds): { classification: Classification; reason: string; trigger: boolean;
    plan: PlanStatus; affected?: ReassessmentResult["affected"] } {
  const coverageLost = current.retimedGust.status === "unknown" || current.retimedGust.status === "invalid" ||
    current.retimedGust.status === "failed" || current.replayStatus !== "met" ||
    (prior.retimedGust.covered > current.retimedGust.covered && current.retimedGust.required > 0) ||
    (limits.requireIntervalCoverage && !current.coveragePassed);
  if (coverageLost && (current.retimedGust.status === "unknown" || current.retimedGust.status === "invalid" ||
      current.retimedGust.status === "failed" || current.replayStatus !== "met" ||
      current.retimedGust.covered < prior.retimedGust.covered ||
      (limits.requireIntervalCoverage && prior.coveragePassed && !current.coveragePassed))) {
    return {
      classification: "unavailable-invalid-coverage",
      reason: "Changed forecast invalidated previously covered interval evidence or left required coverage unknown. Missing or partial evidence cannot pass required constraints.",
      trigger: true, plan: "outdated",
      affected: { scenario: "baseline", timeHours: current.arrivalH.value, intervalEndUtcMs: current.retimedGust.intervalEndsUtcMs.at(-1) },
    };
  }

  const newExceedance =
    (!exceeds(prior.sustainedWindKn, limits.sustainedWindKn) && exceeds(current.sustainedWindKn, limits.sustainedWindKn)) ||
    (!exceeds(prior.gustKn, limits.gustKn) && exceeds(current.gustKn, limits.gustKn)) ||
    (!exceeds(prior.hsM, limits.hsM) && exceeds(current.hsM, limits.hsM)) ||
    (!exceeds(prior.arrivalH, limits.arrivalH) && exceeds(current.arrivalH, limits.arrivalH));
  if (newExceedance) {
    const metric = exceeds(current.sustainedWindKn, limits.sustainedWindKn) ? "sustained wind" :
      exceeds(current.gustKn, limits.gustKn) ? "sampled gust" :
      exceeds(current.hsM, limits.hsM) ? "Hs" : "arrival";
    return {
      classification: "new-known-exceedance",
      reason: `Newer forecast produced a new known ${metric} exceedance against caller synthetic limits.`,
      trigger: true, plan: "superseded",
      affected: { scenario: "baseline", timeHours: current.arrivalH.value },
    };
  }

  const worse = (priorMetric: KnownMetric, currentMetric: KnownMetric, threshold: number, higherIsWorse: boolean) => {
    if (priorMetric.status !== "known" || currentMetric.status !== "known" ||
        priorMetric.value === undefined || currentMetric.value === undefined) return false;
    const change = currentMetric.value - priorMetric.value;
    return higherIsWorse ? change >= threshold && threshold > 0 || (threshold === 0 && change > 0) :
      change <= -threshold && threshold > 0 || (threshold === 0 && change < 0);
  };
  const materialWorse = worse(prior.sustainedWindKn, current.sustainedWindKn, thresholds.sustainedWindKn, true) ||
    worse(prior.gustKn, current.gustKn, thresholds.gustKn, true) ||
    worse(prior.hsM, current.hsM, thresholds.hsM, true) ||
    worse(prior.arrivalH, current.arrivalH, thresholds.arrivalH, true);
  if (materialWorse) {
    return {
      classification: "material-deterioration",
      reason: "Newer forecast materially worsened a supported sampled value beyond the caller threshold.",
      trigger: true, plan: "superseded",
      affected: { scenario: "baseline", timeHours: current.arrivalH.value },
    };
  }

  const reduced = (priorMetric: KnownMetric, currentMetric: KnownMetric, limit: number, threshold: number) => {
    const before = margin(priorMetric, limit);
    const after = margin(currentMetric, limit);
    return before !== undefined && after !== undefined && after < before && (before - after) >= threshold && after >= 0;
  };
  if (reduced(prior.sustainedWindKn, current.sustainedWindKn, limits.sustainedWindKn, thresholds.sustainedWindKn) ||
      reduced(prior.gustKn, current.gustKn, limits.gustKn, thresholds.gustKn) ||
      reduced(prior.hsM, current.hsM, limits.hsM, thresholds.hsM) ||
      reduced(prior.arrivalH, current.arrivalH, limits.arrivalH, thresholds.arrivalH)) {
    return {
      classification: "reduced-margin",
      reason: "Newer forecast reduced remaining margin to a caller synthetic limit without a new known exceedance.",
      trigger: true, plan: "superseded",
      affected: { scenario: "baseline", timeHours: current.arrivalH.value },
    };
  }

  const materialBetter = worse(prior.sustainedWindKn, current.sustainedWindKn, thresholds.sustainedWindKn, false) ||
    worse(prior.gustKn, current.gustKn, thresholds.gustKn, false) ||
    worse(prior.hsM, current.hsM, thresholds.hsM, false) ||
    worse(prior.arrivalH, current.arrivalH, thresholds.arrivalH, false) ||
    (current.retimedGust.covered - prior.retimedGust.covered >= thresholds.coverageIntervals &&
      thresholds.coverageIntervals > 0 && current.retimedGust.status !== "unknown");
  if (materialBetter) {
    return {
      classification: "material-improvement",
      reason: "Newer forecast materially improved a supported sampled value. The prior plan remains visible for skipper review.",
      trigger: true, plan: "superseded",
      affected: { scenario: "baseline", timeHours: current.arrivalH.value },
    };
  }

  return {
    classification: "unchanged-nonmaterial",
    reason: "Newer valid revision stayed within material-change thresholds on supported sampled values.",
    trigger: false, plan: "current",
  };
}

function rejected(reason: string, prior: ForecastSnapshot | undefined, current: ForecastSnapshot | undefined,
    work: Work, classification: Classification = "rejected"): ReassessmentResult {
  return {
    status: classification === "new-baseline-required" ? "new-baseline-required" : "rejected",
    classification, reason, trigger: classification === "new-baseline-required",
    priorPlanStatus: classification === "new-baseline-required" ? "outdated" : "current",
    priorRevision: prior ? revisionMeta(prior) : undefined,
    currentRevision: current ? revisionMeta(current) : undefined,
    reviewAction: classification === "new-baseline-required" ? reviewBaseline : reviewReject,
    uncertainty: [reason, ...mvp006aQualifications],
    qualifications: mvp006aQualifications,
    work,
  };
}

/** Assess one synthetic snapshot against caller limits. Does not clear a passage. */
export function assessSnapshot(snapshot: ForecastSnapshot, context: ComparisonContext): ReassessmentResult {
  const work = emptyWork();
  const ops = { ops: 0 };
  validateContext(context, ops);
  const cloned = cloneSnapshot(snapshot);
  validateSnapshot(cloned, ops);
  work.comparisonOps = ops.ops;
  if (cloned.routeFingerprint !== fingerprintRoute(context.route) || !sameFix(cloned.fix, context.confirmedFix)) {
    return rejected("Changed position or route geometry requires a new baseline from the caller-confirmed fix.",
      undefined, cloned, work, "new-baseline-required");
  }
  const assessment = runSnapshot(cloned, context, work);
  const coverageBlocks = context.limits.requireIntervalCoverage && !assessment.coveragePassed;
  const classification: Classification = coverageBlocks || assessment.replayStatus !== "met" ||
    assessment.gustKn.status !== "known"
    ? "unavailable-invalid-coverage"
    : assessment.knownInputsWithinLimits ? "assessed-known-inputs" : "new-known-exceedance";
  return {
    status: "assessed", classification,
    reason: classification === "assessed-known-inputs"
      ? "Known sampled inputs are within caller synthetic limits. Partial gust coverage is not a pass and this is not a safety clearance."
      : classification === "unavailable-invalid-coverage"
        ? "Required coverage or replay evidence is missing, partial or unknown and cannot pass."
        : "Known sampled inputs exceed caller synthetic limits.",
    trigger: classification !== "assessed-known-inputs",
    priorPlanStatus: "current",
    currentRevision: revisionMeta(cloned),
    assessment,
    reviewAction: classification === "assessed-known-inputs" ? reviewAssess : reviewRerun,
    uncertainty: [...mvp006aQualifications],
    qualifications: mvp006aQualifications,
    work,
  };
}

/** Compare two synthetic forecast snapshots on the same remaining-route geometry and caller-confirmed fix. */
export function compareForecastSnapshots(priorInput: ForecastSnapshot, currentInput: ForecastSnapshot,
    context: ComparisonContext): ReassessmentResult {
  const work = emptyWork();
  const ops = { ops: 0 };
  validateContext(context, ops);
  if (!priorInput || !currentInput) reject("Comparison requires two forecast snapshots");
  const prior = cloneSnapshot(priorInput);
  const current = cloneSnapshot(currentInput);
  validateSnapshot(prior, ops);
  validateSnapshot(current, ops);
  compatiblePair(prior, current);
  work.comparisonOps = ops.ops;

  if (prior.snapshotId === current.snapshotId && prior.revisionId === current.revisionId)
    return rejected("Duplicate forecast revision rejected without fabricating deltas.", prior, current, work);
  if (current.revisionSeq <= prior.revisionSeq)
    return rejected("Out-of-order or non-newer forecast revision rejected without fabricating deltas.", prior, current, work);
  if (geometryMismatch(prior, current, context))
    return rejected("Changed position or route geometry requires a new baseline rather than splicing the prior trajectory.",
      prior, current, work, "new-baseline-required");

  const priorAssessment = runSnapshot(prior, context, work);
  const currentAssessment = runSnapshot(current, context, work);
  const decision = classify(priorAssessment, currentAssessment, context.limits, context.thresholds);
  const deltas = {
    sustainedWindKn: delta(priorAssessment.sustainedWindKn, currentAssessment.sustainedWindKn),
    gustKn: delta(priorAssessment.gustKn, currentAssessment.gustKn),
    hsM: delta(priorAssessment.hsM, currentAssessment.hsM),
    arrivalH: delta(priorAssessment.arrivalH, currentAssessment.arrivalH),
    coverageIntervals: coverageDelta(priorAssessment.retimedGust, currentAssessment.retimedGust),
  };
  return {
    status: "compared",
    classification: decision.classification,
    reason: decision.reason,
    trigger: decision.trigger,
    priorPlanStatus: decision.plan,
    priorRevision: revisionMeta(prior),
    currentRevision: revisionMeta(current),
    affected: decision.affected,
    deltas,
    retiming: {
      priorOriginalCovered: priorAssessment.originalScheduleGust.covered,
      priorRetimedCovered: priorAssessment.retimedGust.covered,
      currentOriginalCovered: currentAssessment.originalScheduleGust.covered,
      currentRetimedCovered: currentAssessment.retimedGust.covered,
      priorArrivalH: priorAssessment.arrivalH.value,
      currentArrivalH: currentAssessment.arrivalH.value,
      note: "Original-schedule and retimed gust windows are distinct. Faster retiming can change covered interval counts without changing the planned schedule geometry.",
    },
    priorAssessment, currentAssessment,
    reviewAction: decision.trigger ? reviewRerun : reviewAssess,
    uncertainty: [...mvp006aQualifications],
    qualifications: mvp006aQualifications,
    work,
  };
}

export function fingerprintConfirmedFix(fix: ComparisonContext["confirmedFix"]) {
  return fingerprintFix(fix);
}
