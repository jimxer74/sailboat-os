import type { Forecast } from "../../ionian-forecast";
import type { Route } from "../../voyage-planner";
import type { ScenarioRow } from "../mvp-003b/scenarios";

export type PointFix = {
  latitude: number;
  longitude: number;
  utcMs: number;
};

export type ReplayWeather = {
  windBeforeKn: number;
  windAfterKn: number;
  waveBeforeM: number;
  waveAfterM: number;
  changeAtHours: number;
  gapAtHours: number | null;
  windFromDeg: number;
  waveFromDeg: number;
  periodS: number;
};

export type SnapshotProvenance = {
  source: "synthetic-fixture";
  replayWeather: "synthetic-replay-field";
  gustFixture: "synthetic-parsed-gust-fixture";
  modelIssueTime: "unknown" | number;
  nativeResolution: "unknown";
  retrievalIsNotIssueTime: true;
};

export type ForecastSnapshot = {
  snapshotId: string;
  revisionId: string;
  revisionSeq: number;
  retrievedUtcMs: number;
  midnightUtcMs: number;
  validity: { startUtcMs: number; endUtcMs: number };
  provenance: SnapshotProvenance;
  units: { wind: "kn"; gust: "kn"; hs: "m"; arrival: "h"; coverage: "intervals" };
  frames: { time: "utc-hours-from-midnight"; geometry: "corridor-row-lane" };
  routeFingerprint: string;
  remainingRouteFrom: "caller-confirmed-fix";
  fix: PointFix;
  departureHours: number;
  replayWeather: ReplayWeather;
  gustBatch: Forecast[];
};

export type SyntheticLimits = {
  sustainedWindKn: number;
  gustKn: number;
  hsM: number;
  arrivalH: number;
  /** Compatibility only. Any incomplete sampled window always requires review. */
  requireIntervalCoverage: boolean;
};

export type MaterialThresholds = {
  sustainedWindKn: number;
  gustKn: number;
  hsM: number;
  arrivalH: number;
  /** Compatibility only. Retiming can change the number of required samples. */
  coverageIntervals: number;
};

export type PlanStatus = "not-assessed" | "current" | "superseded" | "outdated";

export type Classification =
  | "assessed-known-inputs"
  | "new-known-exceedance"
  | "persistent-known-exceedance"
  | "reduced-margin"
  | "material-deterioration"
  | "material-improvement"
  | "unavailable-invalid-coverage"
  | "unchanged-nonmaterial"
  | "rejected"
  | "new-baseline-required";

export type KnownMetric = {
  value?: number;
  status: "known" | "unknown" | "invalid";
};

export type CoverageMetric = {
  status: string;
  covered: number;
  required: number;
  replayCompleted: boolean;
  coverageBasis: string;
  sampledTimeEnvelopeUtcMs?: [number, number];
};

export type SnapshotAssessment = {
  snapshotId: string;
  revisionId: string;
  revisionSeq: number;
  retrievedUtcMs: number;
  midnightUtcMs: number;
  modelIssueTime: "unknown" | number;
  replayStatus: ScenarioRow["status"];
  sustainedWindKn: KnownMetric;
  gustKn: KnownMetric;
  hsM: KnownMetric;
  arrivalH: KnownMetric;
  originalScheduleGust: CoverageMetric;
  retimedGust: CoverageMetric;
  knownInputsWithinLimits: boolean;
  coveragePassed: boolean;
  clearance: false;
  rows: Array<{
    scenario: string;
    status: ScenarioRow["status"];
    arrival?: number;
    peakSustainedKn?: number;
    peakHsM?: number;
    coverageBasis: string;
    complete: boolean;
    breaches: string[];
    retimedCovered: number;
    retimedRequired: number;
    retimedPeakKn?: number;
    firstFailure?: ScenarioRow["firstFailure"];
  }>;
};

export type MetricDelta = {
  prior?: number;
  current?: number;
  delta?: number;
  comparable: boolean;
};

export type ReassessmentResult = {
  status: "assessed" | "compared" | "rejected" | "new-baseline-required";
  classification: Classification;
  reason: string;
  trigger: boolean;
  priorPlanStatus: PlanStatus;
  priorRevision?: Pick<ForecastSnapshot, "snapshotId" | "revisionId" | "revisionSeq" | "retrievedUtcMs" | "midnightUtcMs"> & {
    modelIssueTime: "unknown" | number;
  };
  currentRevision?: Pick<ForecastSnapshot, "snapshotId" | "revisionId" | "revisionSeq" | "retrievedUtcMs" | "midnightUtcMs"> & {
    modelIssueTime: "unknown" | number;
  };
  affected?: { scenario: string; timeHours?: number; leg?: number; intervalEndUtcMs?: number };
  deltas?: {
    sustainedWindKn: MetricDelta;
    gustKn: MetricDelta;
    hsM: MetricDelta;
    arrivalH: MetricDelta;
    coverageIntervals: MetricDelta;
  };
  retiming?: {
    priorOriginalCovered: number;
    priorRetimedCovered: number;
    currentOriginalCovered: number;
    currentRetimedCovered: number;
    priorArrivalH?: number;
    currentArrivalH?: number;
    note: string;
  };
  assessment?: SnapshotAssessment;
  priorAssessment?: SnapshotAssessment;
  currentAssessment?: SnapshotAssessment;
  reviewAction: string;
  uncertainty: string[];
  qualifications: readonly string[];
  work: {
    comparisonOps: number;
    fieldCalls: number;
    gustAssessments: number;
    copyEntries: number;
    scenarioEvaluations: number;
  };
};

export type ComparisonContext = {
  route: Route;
  replay: Parameters<typeof import("../mvp-003b/scenarios").runRetimedResilience>[1];
  locate: ((row: number, lane: number) => { latitude: number; longitude: number }) & { levels?: number };
  confirmedFix: PointFix;
  limits: SyntheticLimits;
  thresholds: MaterialThresholds;
  maxReplayFieldCalls?: number;
};
