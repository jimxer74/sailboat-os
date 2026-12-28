import { hour } from "../../ionian-forecast";
import type { Route } from "../../voyage-planner";
import { runRetimedResilience, type ScenarioRow } from "../mvp-003b/scenarios";
import { mvp006aLimits, mvp006aQualifications } from "./limits";
import {
  fieldFromWeather, fingerprintFix, fingerprintRoute, reject, sameFix, validateSnapshot, verifySource,
} from "./snapshot";
import type {
  Classification, ComparisonContext, CoverageMetric, ForecastSnapshot, KnownMetric, MaterialThresholds,
  MetricDelta, PlanStatus, ReassessmentResult, SnapshotAssessment, SyntheticLimits,
} from "./types";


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

function coverageFrom(row: ScenarioRow, window: ScenarioRow["retimedGust"], midnight: number, route: Route): CoverageMetric {
  const end = window.basis === "retimed" ? row.arrival : route.arrival;
  return {
    status: window.status, covered: window.covered, required: window.required,
    replayCompleted: row.status === "met", coverageBasis: window.coverageBasis,
    sampledTimeEnvelopeUtcMs: row.status === "met" && window.coverageBasis === "full-route" &&
      window.required > 0 && end !== undefined
      ? [midnight + Math.round(route.departure * hour), midnight + Math.round(end * hour)] : undefined,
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
  if (!context.limits || !context.thresholds || !context.replay?.trip || typeof context.locate !== "function") reject("Invalid context");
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
  const routePrint = fingerprintRoute(context.route, context);
  const rules = context.replay.trip.rules;
  if (rules && rules.midnight !== prior.midnightUtcMs) return true;
  const origin = context.locate(0, 4);
  if (!sameFix(context.confirmedFix, { latitude: origin.latitude, longitude: origin.longitude,
    utcMs: prior.midnightUtcMs + Math.round(context.route.departure * hour) })) return true;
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

function runSnapshot(snapshot: ForecastSnapshot, context: ComparisonContext, work: Work): SnapshotAssessment {

  const parentBudget = context.maxReplayFieldCalls ?? mvp006aLimits.parent.maxReplayFieldCalls;
  const remainingCalls = mvp006aLimits.maxReplayFieldCalls - work.fieldCalls;
  if (remainingCalls < 1) reject("Replay field-evaluation budget exceeded");
  const { trip, model, grid, manoeuvres, comfort, propulsion, directional } = context.replay;
  const matrix = runRetimedResilience(
    context.route,
    { trip, model, grid, manoeuvres, comfort, propulsion, directional, currents: undefined, forecast: undefined,
      field: fieldFromWeather(snapshot.replayWeather) },
    snapshot.gustBatch,
    snapshot.midnightUtcMs,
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

  const originalScheduleGust = coverageFrom(baseline, baseline.originalGust, snapshot.midnightUtcMs, context.route);
  const retimedGust = coverageFrom(baseline, baseline.retimedGust, snapshot.midnightUtcMs, context.route);
  const assessment: SnapshotAssessment = {
    snapshotId: snapshot.snapshotId, revisionId: snapshot.revisionId, revisionSeq: snapshot.revisionSeq,
    retrievedUtcMs: snapshot.retrievedUtcMs, midnightUtcMs: snapshot.midnightUtcMs,
    modelIssueTime: snapshot.provenance.modelIssueTime,
    replayStatus: baseline.status,
    sustainedWindKn: known(baseline.peakSustainedKn, baseline.status),
    gustKn: baseline.retimedGust.peakKn === undefined || baseline.status !== "met"
      ? { status: baseline.retimedGust.status === "failed" ? "invalid" : "unknown" }
      : { value: baseline.retimedGust.peakKn, status: "known" },
    hsM: known(baseline.peakHsM, baseline.status),
    arrivalH: known(baseline.arrival, baseline.status),
    originalScheduleGust, retimedGust,
    knownInputsWithinLimits: false, coveragePassed: false, clearance: false,
    rows: matrix.rows.map(row => {
      const gust = row.retimedGust;
      const breaches: string[] = [];
      const failure = row.firstFailure?.reason;
      if (row.status === "failed" && failure && ["wind", "waves", "deadline", "period", "night", "night-arrival"].includes(failure))
        breaches.push("replay " + failure);
      if (row.status === "met") {
        for (const [key, value] of readings(row))
          if (value !== undefined && value > context.limits[key]) breaches.push(key);
      }
      return {
        breaches, coverageBasis: gust.coverageBasis,
        complete: row.status === "met" && gust.coverageBasis === "full-route" && gust.required > 0 &&
          gust.covered === gust.required && gust.peakKn !== undefined && (gust.status === "known" || gust.status === "partial"),
        scenario: row.scenario.id, status: row.status, arrival: row.arrival, peakSustainedKn: row.peakSustainedKn,
        peakHsM: row.peakHsM, retimedCovered: row.retimedGust.covered, retimedRequired: row.retimedGust.required,
        retimedPeakKn: row.retimedGust.peakKn, firstFailure: row.firstFailure,
      };
    }),
  };
  assessment.knownInputsWithinLimits = assessKnown(assessment, context.limits);
  assessment.coveragePassed = assessment.rows[0].complete;
  if (!assessment.coveragePassed)
    assessment.knownInputsWithinLimits = false;
  return assessment;
}

function delta(prior: KnownMetric | { value?: number; status: string }, current: KnownMetric | { value?: number; status: string }): MetricDelta {
  if (prior.status !== "known" || current.status !== "known" || prior.value === undefined || current.value === undefined)
    return { comparable: false, prior: prior.value, current: current.value };
  return { comparable: true, prior: prior.value, current: current.value, delta: current.value - prior.value };
}

function coverageDelta(prior: CoverageMetric, current: CoverageMetric): MetricDelta {
  if (prior.required !== current.required || prior.coverageBasis !== current.coverageBasis || prior.required === 0 || current.required === 0 || prior.status === "unknown" || current.status === "unknown" ||
      prior.status === "invalid" || current.status === "invalid" || prior.status === "failed" || current.status === "failed")
    return { comparable: false, prior: prior.covered, current: current.covered };
  return { comparable: true, prior: prior.covered, current: current.covered, delta: current.covered - prior.covered };
}

type Row = SnapshotAssessment["rows"][number];

function readings(row: Pick<Row, "peakSustainedKn" | "arrival" | "peakHsM"> & {
  retimedPeakKn?: number; retimedGust?: ScenarioRow["retimedGust"];
}) {
  return [["sustainedWindKn", row.peakSustainedKn], ["hsM", row.peakHsM],
    ["arrivalH", row.arrival], ["gustKn", row.retimedPeakKn ?? row.retimedGust?.peakKn]] as const;
}

function classify(prior: SnapshotAssessment | undefined, current: SnapshotAssessment,
    thresholds: MaterialThresholds) {
  // A replay gap cannot clear a prior breach. Keep it separate from current observations.
  const unresolved = prior?.rows.flatMap(old => {
    const row = current.rows.find(candidate => candidate.scenario === old.scenario);
    return old.breaches.filter(b => !row?.breaches.includes(b) &&
      (row?.status !== "met" || (b === "gustKn" && !row.complete)))
      .map(b => old.scenario + " " + b);
  });
  function decision(classification: Classification, reason: string, row?: Row) {
    if (unresolved?.length) reason += " Prior breach unresolved: " + unresolved.join(", ") + ".";
    const trigger = !!row;
    const plan: PlanStatus = !trigger ? "current" :
      classification === "unavailable-invalid-coverage" ? "outdated" : "superseded";
    return { classification, reason, trigger, plan, affected: row && { scenario: row.scenario } };
  }
  let persistent: Row | undefined, incomplete: Row | undefined;
  let worse: Row | undefined, reduced: Row | undefined, improved: Row | undefined;
  for (const row of current.rows) {
    const old = prior?.rows.find(candidate => candidate.scenario === row.scenario);
    const fresh = row.breaches.find(b => !old?.breaches.includes(b));
    if (fresh) return decision("new-known-exceedance", row.scenario + " exceeds a constraint: " + fresh, row);
    if (row.breaches.length) persistent ??= row;
    if (!row.complete || (prior && (!old || old.coverageBasis !== row.coverageBasis || !old.complete))) incomplete ??= row;
    if (!old || old.status !== "met" || row.status !== "met") continue;
    const previous = new Map(readings(old));
    for (const [key, value] of readings(row)) {
      const before = previous.get(key);
      if (value === undefined || before === undefined || (key === "gustKn" && (!row.complete || !old.complete))) continue;
      const change = value - before;
      if (change > 0 && change >= thresholds[key]) worse ??= row;
      else if (change > 0) reduced ??= row;
      else if (change < 0 && -change >= thresholds[key]) improved ??= row;
    }
  }
  if (persistent) return decision("persistent-known-exceedance",
    persistent.scenario + " still exceeds " + persistent.breaches.join(", "), persistent);
  if (incomplete) return decision("unavailable-invalid-coverage",
    "Replay or sampled evidence is incomplete or incomparable. This is not a safety clearance.", incomplete);
  if (!prior) return decision("assessed-known-inputs", "Within sampled limits. This is not a safety clearance.");
  if (worse) return decision("material-deterioration", "Material deterioration in matched replay.", worse);
  if (reduced) return decision("reduced-margin", "A sampled margin narrowed below the material change threshold.", reduced);
  if (improved) return decision("material-improvement", "Material improvement requires review.", improved);
  return decision("unchanged-nonmaterial", "No adverse change in complete sampled evidence.");
}

function rejected(reason: string, prior: ForecastSnapshot | undefined, current: ForecastSnapshot | undefined,
    work: Work, classification: Classification = "rejected"): ReassessmentResult {
  return {
    status: classification === "new-baseline-required" ? "new-baseline-required" : "rejected",
    classification, reason, trigger: classification === "new-baseline-required",
    priorPlanStatus: classification === "new-baseline-required" ? "outdated" : "not-assessed",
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

  validateSnapshot(snapshot, ops);
  work.comparisonOps = ops.ops;
  if (geometryMismatch(snapshot, snapshot, context)) {
    return rejected("Changed position or route geometry requires a new baseline from the caller-confirmed fix.",
      undefined, snapshot, work, "new-baseline-required");
  }
  verifySource(snapshot, context.locate);
  const assessment = runSnapshot(snapshot, context, work);
  const { classification, reason, trigger, plan, affected } = classify(undefined, assessment, context.thresholds);
  return {
    status: "assessed", classification, reason, trigger, affected,
    priorPlanStatus: plan,
    currentRevision: revisionMeta(snapshot),
    assessment,
    reviewAction: classification === "assessed-known-inputs" ? reviewAssess : reviewRerun,
    uncertainty: [...mvp006aQualifications],
    qualifications: mvp006aQualifications,
    work,
  };
}

/** Compare two synthetic forecast snapshots on the same remaining-route geometry and caller-confirmed fix. */
export function compareForecastSnapshots(prior: ForecastSnapshot, current: ForecastSnapshot,
    context: ComparisonContext): ReassessmentResult {
  const work = emptyWork();
  const ops = { ops: 0 };
  validateContext(context, ops);
  if (!prior || !current) reject("Comparison requires two forecast snapshots");
  validateSnapshot(prior, ops);
  validateSnapshot(current, ops);
  compatiblePair(prior, current);
  work.comparisonOps = ops.ops;

  if (prior.snapshotId !== current.snapshotId)
    return rejected("Different forecast series", prior, current, work);
  if (prior.revisionId === current.revisionId)
    return rejected("Duplicate forecast revision rejected without fabricating deltas.", prior, current, work);
  if (current.revisionSeq <= prior.revisionSeq || current.retrievedUtcMs <= prior.retrievedUtcMs)
    return rejected("Out-of-order or non-newer forecast revision rejected without fabricating deltas.", prior, current, work);
  const previousIssue = prior.provenance.modelIssueTime;
  const nextIssue = current.provenance.modelIssueTime;
  if (previousIssue !== "unknown" && nextIssue !== "unknown" && nextIssue < previousIssue)
    return rejected("Older model issue time rejected.", prior, current, work);
  if (geometryMismatch(prior, current, context))
    return rejected("Changed position or route geometry requires a new baseline rather than splicing the prior trajectory.",
      prior, current, work, "new-baseline-required");

  verifySource(prior, context.locate);
  verifySource(current, context.locate);
  const priorAssessment = runSnapshot(prior, context, work);
  const currentAssessment = runSnapshot(current, context, work);
  const decision = classify(priorAssessment, currentAssessment, context.thresholds);
  const deltas = {
    sustainedWindKn: delta(priorAssessment.sustainedWindKn, currentAssessment.sustainedWindKn),
    gustKn: priorAssessment.coveragePassed && currentAssessment.coveragePassed
      ? delta(priorAssessment.gustKn, currentAssessment.gustKn) : { comparable: false },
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
