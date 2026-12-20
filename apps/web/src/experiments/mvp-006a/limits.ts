import { mvp003bLimits } from "../mvp-003b/scenarios";

/** Software budgets for one MVP-006A comparison. Not operational vessel limits. */
export const mvp006aLimits = {
  maxSnapshots: 2,
  maxScenariosPerSnapshot: mvp003bLimits.maxScenarios,
  maxScenarioEvaluations: 2 * mvp003bLimits.maxScenarios,
  maxLegs: mvp003bLimits.maxLegs,
  maxHorizonHours: mvp003bLimits.maxHorizonHours,
  maxReplayFieldCalls: 2 * mvp003bLimits.maxReplayFieldCalls,
  maxGustAssessments: 2 * mvp003bLimits.maxGustAssessments,
  maxGustCopyEntries: 2 * mvp003bLimits.maxGustCopyEntries,
  maxLocateLevels: mvp003bLimits.maxLocateLevels,
  maxBatchCells: mvp003bLimits.parent.maxBatch,
  maxSeriesEntries: 48,
  maxComparisonOps: 100_000,
  parent: mvp003bLimits,
} as const;

export const mvp006aQualifications = [
  "Synthetic fixture reassessment only. Not a safety clearance and not an HR38 operating limit.",
  "Replay weather is a separately synthesized field, not the parsed gust fixture.",
  "Sampled-cell/time-envelope maximum only. Coverage between samples, exact gust-event timing and complete spatial occupancy are unknown.",
  "Two-day candidate support is not a native-hourly guarantee. Five-day gust output remains research/fixture only.",
  "replayCompleted / row.status means the replay finished, not that gust coverage is complete.",
  "Unknown manoeuvre exposure remains unknown. Nonzero manoeuvre delay is unsupported for a continuous retimed gust window.",
  "Retrieval time is not model issue time. Unknown provenance stays unknown.",
  "Missing or partial evidence cannot pass required constraints. No numeric delta is computed from missing or unknown values.",
  "The prior plan stays visible. This slice never selects, activates or exports a route and never emits steering or departure instructions.",
] as const;
