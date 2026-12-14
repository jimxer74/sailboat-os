/**
 * Autopilot load and weather helm monitor.
 *
 * A pure, deterministic analysis core. It reads time-series samples of rudder angle, apparent
 * wind, autopilot supply current, optional heel and the autopilot state, and says whether the
 * boat looks overpressed for the skipper-confirmed sail plan: sustained weather helm from too
 * much canvas or a poor sail plan.
 *
 * Observe and advise only. It emits no command, sends nothing to the autopilot or the
 * chartplotter, changes no alarm limit and reads nothing from services/alarm-engine. The result
 * is an ADVISORY for the skipper to review, never an alarm: it carries advisory: true and
 * deterministic: false so a view can keep it visually apart from deterministic alarms. Any
 * deterministic overload alarm belongs in the alarm engine and is only designed, not built, in
 * docs/features/autopilot-load-monitor.md.
 *
 * Data quality contract: every input carries valid, stale, missing, invalid or estimated. A
 * missing, stale or invalid reading is never coerced to 0 and never used. Missing rudder, wind
 * angle or pilot state means "not assessed". Missing current or heel lowers the stated
 * confidence and says so. The module has no clock, no I/O and no randomness.
 *
 * Sign convention (Signal K): rudder angle is positive with the rudder to starboard; apparent
 * wind angle is positive with the wind from starboard; roll is positive with a list to
 * starboard. "Weather helm" here is the rudder angle that turns the boat AWAY from the wind to
 * hold course, so it is positive when the boat wants to round up. Wind from starboard and the
 * rudder to port is weather helm. The sign follows the wind side, so a tack flips it correctly.
 */
import type { SailState } from "./watchkeeper-advisory";
import { classify, STREAM_STALE_MS } from "@sailboat/data-quality";
import type { Quality } from "./watchkeeper-observer";

const DEG = Math.PI / 180;
const KN = 1852 / 3600;

/* ---------------------------------------------------------------- input types */

/** One input value with its quality. ageMs is the age of the underlying reading at sample time, when known. */
export type Reading<T> = { quality: Quality; value: T | null; ageMs?: number | null };

/**
 * One time-stamped set of readings. Every reading is optional and absent means missing.
 * Rudder is radians (steering.rudderAngle), wind angle radians (environment.wind.angleApparent),
 * roll radians (navigation.attitude roll), current amperes (electrical.dcload.autopilot.current),
 * speeds metres per second, pilot state a Signal K steering.autopilot.state string.
 */
export type HelmSample = {
  atMs: number;
  rudderRad?: Reading<number>;
  awaRad?: Reading<number>;
  awsMps?: Reading<number>;
  twsMps?: Reading<number>;
  currentA?: Reading<number>;
  rollRad?: Reading<number>;
  pilotState?: Reading<string>;
};

export const valid = <T>(value: T, ageMs?: number): Reading<T> => ({ quality: "valid", value, ...(ageMs == null ? {} : { ageMs }) });
export const estimated = <T>(value: T): Reading<T> => ({ quality: "estimated", value });
export const missing = <T>(): Reading<T> => ({ quality: "missing", value: null });
export const stale = <T>(value: T | null = null, ageMs?: number): Reading<T> => ({ quality: "stale", value, ...(ageMs == null ? {} : { ageMs }) });
export const invalid = <T>(value: T | null = null): Reading<T> => ({ quality: "invalid", value });

/**
 * Turn a raw value and its observation time into a Reading. A missing value is missing, a
 * non-finite or out-of-range value is invalid, an old one is stale. It never returns a value for a
 * stale, missing or invalid reading's quality as if it were good.
 */
export function classifyNumber(
  raw: unknown,
  observedAtMs: number | null | undefined,
  nowMs: number,
  maxAgeMs: number,
  range?: { min: number; max: number },
): Reading<number> {
  // The shared classifier, with this monitor's stricter order: the value, its range and the clock
  // are checked before age, a sample without a time is missing, and no clock error is tolerated.
  const result = classify("helm-load", { value: raw, observedAt: observedAtMs }, nowMs, {
    rule: { kind: "number", min: range?.min, max: range?.max, staleAfterMs: maxAgeMs },
    ageFrom: "observed",
    order: "invalid-first",
    requireTime: true,
    clockToleranceMs: 0,
  });
  if (result.quality === "missing") return missing<number>();
  if (result.quality === "invalid") return invalid<number>();
  if (result.quality === "stale") return stale<number>(null, result.ageMs ?? undefined);
  return valid(raw as number, result.ageMs ?? 0);
}

/** The quality a reading really has. A "valid" reading with no number is missing, and a non-finite number is invalid. */
export function effectiveQuality(reading: Reading<number | string> | undefined): Quality {
  if (!reading) return "missing";
  if (reading.quality === "valid" || reading.quality === "estimated") {
    if (reading.value == null) return "missing";
    if (typeof reading.value === "number" && !Number.isFinite(reading.value)) return "invalid";
    return reading.quality;
  }
  return reading.quality;
}

function numberOf(reading: Reading<number> | undefined): number | null {
  const quality = effectiveQuality(reading);
  return (quality === "valid" || quality === "estimated") && typeof reading?.value === "number" ? reading.value : null;
}

/* ---------------------------------------------------------------- configuration */

export type HelmLevel = 0 | 1 | 2 | 3;
export type HelmLevelName = "balanced" | "watch" | "advisory" | "strong";
export const LEVEL_NAMES: readonly HelmLevelName[] = ["balanced", "watch", "advisory", "strong"];

export type HelmLoadConfig = {
  shortWindowMs: number;
  longWindowMs: number;
  /** Valid helm time needed inside the long window before anything is assessed. */
  minCoverageMs: number;
  /** A sample counts at most this long, so a gap in the data is never filled in. */
  maxGapMs: number;
  /** No sample for this long at assessment time means the data is stale. */
  staleAfterMs: number;
  /** Apparent wind angles inside this of dead ahead have no windward side. */
  windMinAbsRad: number;
  /** Apparent wind angles beyond this (dead downwind) have no windward side. */
  windMaxAbsRad: number;
  /** After the wind changes side (tack or gybe) helm samples are ignored this long. */
  tackSettleMs: number;
  /** After the pilot engages, samples are ignored this long while it settles on course. */
  pilotSettleMs: number;
  /** A level must hold this long before it is raised. */
  raiseDelayMs: number;
  /** A level must be clear (below clearRatio of its threshold) this long before it drops. */
  clearDelayMs: number;
  clearRatio: number;
  /** Share of the long window that must be at or above the threshold, which filters gusts. */
  minFractionAbove: number;
  /** The short-window mean must still be at least this share of the threshold. */
  shortMeanRatio: number;
  helm: { watchDeg: number; adviseDeg: number; strongDeg: number; baselineDeg: number };
  current: { elevatedA: number; baselineA: number; marginA: number };
  heel: { elevatedDeg: number; baselineDeg: number; marginDeg: number };
  /** A learned threshold is kept between these shares of its default. */
  learnedClampLow: number;
  learnedClampHigh: number;
  /** Seconds between baseline windows recorded while the boat is balanced. */
  baselineRecordMs: number;
  baselineMinWindows: number;
  baselineMaxWindows: number;
  /** Width of a wind speed bin in metres per second. */
  windBinMps: number;
  /** Sign of steering.rudderAngle if the rudder reference transducer reads reversed. Check at the dock. */
  rudderSign: 1 | -1;
  /** Use the size of the supply current, because the sign a shunt reports for a load is unverified. */
  currentUseMagnitude: boolean;
  /** When the pilot state is missing, stale or invalid, assess anyway at lower confidence. Default off. */
  allowUnknownPilotState: boolean;
  engagedStates: string[];
  bufferLimit: number;
};

/**
 * STARTING POINTS ONLY. None of these numbers is measured on the HR38. They are conservative
 * placeholders until a per-sail-plan baseline has been learned on the boat. The helm and heel
 * numbers are general seamanship rules of thumb, not published limits. The current numbers
 * are guesses: nothing measures the pilot's supply current yet. Current and heel only
 * corroborate the rudder evidence, so a wrong default there changes confidence, not the helm
 * level.
 */
export const DEFAULT_HELM_LOAD_CONFIG: HelmLoadConfig = {
  shortWindowMs: 2 * 60_000,
  longWindowMs: 10 * 60_000,
  minCoverageMs: 5 * 60_000,
  maxGapMs: 15_000,
  staleAfterMs: STREAM_STALE_MS,
  windMinAbsRad: 20 * DEG,
  windMaxAbsRad: 165 * DEG,
  tackSettleMs: 90_000,
  pilotSettleMs: 60_000,
  raiseDelayMs: 2 * 60_000,
  clearDelayMs: 3 * 60_000,
  clearRatio: 0.8,
  minFractionAbove: 0.5,
  shortMeanRatio: 0.75,
  helm: { watchDeg: 6, adviseDeg: 9, strongDeg: 13, baselineDeg: 3 },
  // From AUTOPILOT_DRIVE_REFERENCE: the drive and ACU-200 together draw about 1.8 to 3.3 A in normal
  // steering, so 3.5 A is above the published envelope and a sustained mean there is notable.
  current: { elevatedA: 3.5, baselineA: 1.5, marginA: 1.0 },
  heel: { elevatedDeg: 20, baselineDeg: 12, marginDeg: 5 },
  learnedClampLow: 0.6,
  learnedClampHigh: 1.4,
  baselineRecordMs: 2 * 60_000,
  baselineMinWindows: 10,
  baselineMaxWindows: 60,
  windBinMps: 5 * KN,
  rudderSign: 1,
  currentUseMagnitude: true,
  allowUnknownPilotState: false,
  engagedStates: ["auto", "wind", "route", "noDrift", "depthContour"],
  bufferLimit: 4000,
};

/* ---------------------------------------------------------------- helpers */

export type WindBand = "upwind" | "reach" | "downwind";

/** Apparent wind angle bands: upwind under 70 degrees, reach 70 to 125, downwind beyond. */
export function windBand(absAwaRad: number): WindBand {
  const deg = absAwaRad / DEG;
  return deg < 70 ? "upwind" : deg <= 125 ? "reach" : "downwind";
}

/**
 * Weather helm in degrees, positive when the rudder is turning the boat away from the wind.
 * Returns null when the wind has no windward side (dead ahead or dead astern), when either
 * input is not a finite number, or when the sign convention cannot be applied.
 */
export function weatherHelmDeg(
  rudderRad: number,
  awaRad: number,
  config: Pick<HelmLoadConfig, "windMinAbsRad" | "windMaxAbsRad" | "rudderSign"> = DEFAULT_HELM_LOAD_CONFIG,
): number | null {
  if (!Number.isFinite(rudderRad) || !Number.isFinite(awaRad)) return null;
  const side = windSide(awaRad, config);
  if (side === 0) return null;
  return (-side * config.rudderSign * rudderRad) / DEG;
}

/** +1 wind from starboard, -1 from port, 0 when there is no windward side. */
export function windSide(awaRad: number, config: Pick<HelmLoadConfig, "windMinAbsRad" | "windMaxAbsRad">): 1 | -1 | 0 {
  if (!Number.isFinite(awaRad)) return 0;
  const wrapped = ((awaRad + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  const abs = Math.abs(wrapped);
  if (abs < config.windMinAbsRad || abs > config.windMaxAbsRad) return 0;
  return wrapped > 0 ? 1 : -1;
}

/** Stable key for a sail plan. Baselines and history belong to one plan. */
export function sailPlanKey(sail: SailState): string {
  if (sail.mode === "unknown") return "unknown";
  if (sail.mode === "motoring") return "motoring";
  return [
    sail.mode,
    "main:" + sail.mainsail,
    "genoa:" + sail.genoa,
    "stay:" + (sail.staysail ? 1 : 0),
    "drift:" + (sail.drifter ? 1 : 0),
    "pole:" + (sail.poledOut ? 1 : 0),
  ].join("|");
}

/** Nearest-rank 90th percentile. Returns null for an empty list. */
export function percentile90(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1)] as number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ---------------------------------------------------------------- state */

export type BaselineCell = { helmDeg: number[]; currentA: number[]; heelDeg: number[] };
export type HelmBaselines = Record<string, BaselineCell>;

type Stored = {
  atMs: number;
  helmDeg: number | null;
  currentA: number | null;
  heelDeg: number | null;
  /** True when a number used came from an estimated reading. */
  estimated: boolean;
};

type PilotStatus = "engaged" | "standby" | "not-steering" | "unknown";

type Latest = {
  atMs: number;
  rudder: Quality;
  awa: Quality;
  current: Quality;
  roll: Quality;
  aws: Quality;
  tws: Quality;
  pilot: Quality;
  pilotState: string | null;
  pilotStatus: PilotStatus;
  awaRad: number | null;
  awsMps: number | null;
  twsMps: number | null;
  ages: { rudder: number | null; awa: number | null; current: number | null; roll: number | null; pilot: number | null };
  side: 1 | -1 | 0;
  pilotSettled: boolean;
  usedEstimated: boolean;
};

export type HelmLoadState = {
  schema: 1;
  config: HelmLoadConfig;
  samples: Stored[];
  planKey: string | null;
  planSinceMs: number | null;
  lastAtMs: number | null;
  lastSide: 1 | -1 | null;
  sideChangedAtMs: number | null;
  engagedSinceMs: number | null;
  latest: Latest | null;
  level: HelmLevel | null;
  heldSince: [number | null, number | null, number | null];
  clearSince: number | null;
  lastRecordAtMs: number | null;
  baselines: HelmBaselines;
};

export function createHelmLoadMonitor(input: { config?: Partial<HelmLoadConfig>; baselines?: HelmBaselines } = {}): HelmLoadState {
  const config: HelmLoadConfig = {
    ...DEFAULT_HELM_LOAD_CONFIG,
    ...input.config,
    helm: { ...DEFAULT_HELM_LOAD_CONFIG.helm, ...input.config?.helm },
    current: { ...DEFAULT_HELM_LOAD_CONFIG.current, ...input.config?.current },
    heel: { ...DEFAULT_HELM_LOAD_CONFIG.heel, ...input.config?.heel },
  };
  const numeric: [string, number][] = [
    ["shortWindowMs", config.shortWindowMs],
    ["longWindowMs", config.longWindowMs],
    ["minCoverageMs", config.minCoverageMs],
    ["maxGapMs", config.maxGapMs],
    ["staleAfterMs", config.staleAfterMs],
    ["tackSettleMs", config.tackSettleMs],
    ["pilotSettleMs", config.pilotSettleMs],
    ["raiseDelayMs", config.raiseDelayMs],
    ["clearDelayMs", config.clearDelayMs],
    ["helm.watchDeg", config.helm.watchDeg],
    ["helm.adviseDeg", config.helm.adviseDeg],
    ["helm.strongDeg", config.helm.strongDeg],
  ];
  for (const [name, value] of numeric) {
    if (!Number.isFinite(value) || value < 0) throw new Error("helm-load config " + name + " must be a finite, non-negative number");
  }
  if (!(config.helm.watchDeg < config.helm.adviseDeg && config.helm.adviseDeg < config.helm.strongDeg)) {
    throw new Error("helm-load config helm thresholds must rise: watchDeg < adviseDeg < strongDeg");
  }
  if (config.minCoverageMs > config.longWindowMs) throw new Error("helm-load config minCoverageMs cannot exceed longWindowMs");
  if (config.clearRatio <= 0 || config.clearRatio > 1) throw new Error("helm-load config clearRatio must be in (0, 1]");
  return {
    schema: 1,
    config,
    samples: [],
    planKey: null,
    planSinceMs: null,
    lastAtMs: null,
    lastSide: null,
    sideChangedAtMs: null,
    engagedSinceMs: null,
    latest: null,
    level: null,
    heldSince: [null, null, null],
    clearSince: null,
    lastRecordAtMs: null,
    baselines: structuredCloneJson(input.baselines ?? {}),
  };
}

function structuredCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Plain JSON copy of the learned baselines, for the caller to persist. Nothing here writes a file. */
export function exportBaselines(state: HelmLoadState): HelmBaselines {
  return structuredCloneJson(state.baselines);
}

/* ---------------------------------------------------------------- output types */

export type NotAssessedCode =
  | "data-stale"
  | "rudder-missing"
  | "rudder-stale"
  | "rudder-invalid"
  | "wind-angle-missing"
  | "wind-angle-stale"
  | "wind-angle-invalid"
  | "pilot-standby"
  | "pilot-not-steering"
  | "pilot-state-missing"
  | "pilot-state-stale"
  | "pilot-state-invalid"
  | "pilot-settling"
  | "motoring"
  | "insufficient-history";

export type NotAssessedReason = { code: NotAssessedCode; text: string };

export type Confidence = "high" | "medium" | "low";

export type HelmOptionKind = "trim" | "reef-main" | "headsail" | "remove-sail" | "course";

/** A review option. It is a suggestion for the skipper to consider, never an instruction and never sent anywhere. */
export type HelmOption = {
  id: string;
  rank: number;
  kind: HelmOptionKind;
  label: string;
  why: string;
  caveats: string[];
};

export type SourceReport = { source: "rudder" | "wind-angle" | "current" | "heel" | "wind-speed" | "pilot-state"; quality: Quality; ageMs: number | null };

export type HelmEvidence = {
  helm: {
    mean2Deg: number | null;
    mean10Deg: number | null;
    fractionAbove: number | null;
    coverageMs: number;
    /** Wind side: "starboard" means wind from starboard. */
    windFrom: "starboard" | "port" | null;
    thresholdsDeg: { watch: number; advise: number; strong: number; source: "default" | "learned" };
  };
  /** Null when the current is missing, stale or invalid. It is never reported as 0. */
  current: { mean2A: number | null; mean10A: number | null; elevatedAboveA: number; elevated: boolean; source: "default" | "learned" } | null;
  /** Heel to leeward in degrees. Null when attitude is not available. */
  heel: { mean2Deg: number | null; mean10Deg: number | null; elevatedAboveDeg: number; elevated: boolean; source: "default" | "learned" } | null;
  wind: { awaDeg: number | null; awsKn: number | null; twsKn: number | null; band: WindBand | null };
  promotedByCorroboration: boolean;
};

export type BaselineStatus = {
  key: string | null;
  state: "learned" | "learning" | "none";
  helmWindows: number;
  currentWindows: number;
  heelWindows: number;
  needed: number;
};

export type HelmLoadAssessment = {
  atMs: number;
  /** An advisory for skipper review. Never a deterministic alarm. */
  advisory: true;
  deterministic: false;
  reviewOnly: true;
  status: "assessed" | "not-assessed";
  /** Level after hysteresis and the confidence cap. Null when not assessed. */
  level: HelmLevelName | null;
  /** Level before the confidence cap. */
  uncappedLevel: HelmLevelName | null;
  /** The level this instant's data supports, before the raise delay and clear hysteresis. */
  rawLevel: HelmLevelName | null;
  notAssessed: NotAssessedReason[];
  confidence: Confidence | null;
  confidencePoints: number | null;
  confidenceNotes: string[];
  headline: string;
  evidence: HelmEvidence | null;
  sources: SourceReport[];
  /** Age of the newest sample at assessment time. */
  dataAgeMs: number | null;
  sailPlanKey: string | null;
  sailPlan: string;
  baseline: BaselineStatus;
  options: HelmOption[];
  /** At the watch level, what would be suggested if it persists. */
  nextStep: string | null;
  checks: string[];
};

export type HelmLoadInput = {
  nowMs: number;
  sail: SailState;
  sample?: HelmSample;
};

/* ---------------------------------------------------------------- ingest */

function pilotStatusOf(reading: Reading<string> | undefined, config: HelmLoadConfig): { status: PilotStatus; quality: Quality; state: string | null } {
  const quality = effectiveQuality(reading);
  if (quality !== "valid" && quality !== "estimated") return { status: "unknown", quality, state: null };
  const state = reading!.value as string;
  if (typeof state !== "string") return { status: "unknown", quality: "invalid", state: null };
  if (config.engagedStates.includes(state)) return { status: "engaged", quality, state };
  if (state === "standby") return { status: "standby", quality, state };
  if (state === "alarm" || state === "directControl") return { status: "not-steering", quality, state };
  return { status: "unknown", quality: "invalid", state };
}

function ingest(state: HelmLoadState, sample: HelmSample): void {
  const { config } = state;
  if (!Number.isFinite(sample.atMs)) throw new Error("helm-load sample needs a finite atMs");
  if (state.lastAtMs != null && sample.atMs < state.lastAtMs) throw new Error("helm-load sample time went backwards");
  state.lastAtMs = sample.atMs;

  const pilot = pilotStatusOf(sample.pilotState, config);
  const treatAsEngaged = pilot.status === "engaged" || (pilot.status === "unknown" && config.allowUnknownPilotState);
  if (treatAsEngaged) {
    if (state.engagedSinceMs == null) state.engagedSinceMs = sample.atMs;
  } else {
    state.engagedSinceMs = null;
  }
  const pilotSettled = treatAsEngaged && state.engagedSinceMs != null && sample.atMs - state.engagedSinceMs >= config.pilotSettleMs;

  const awa = numberOf(sample.awaRad);
  const side = awa == null ? 0 : windSide(awa, config);
  if (side !== 0) {
    if (state.lastSide != null && side !== state.lastSide) state.sideChangedAtMs = sample.atMs;
    state.lastSide = side;
  }
  const settling = state.sideChangedAtMs != null && sample.atMs - state.sideChangedAtMs < config.tackSettleMs;

  const rudder = numberOf(sample.rudderRad);
  const roll = numberOf(sample.rollRad);
  const current = numberOf(sample.currentA);
  const estimatedUsed =
    (effectiveQuality(sample.rudderRad) === "estimated" && rudder != null) ||
    (effectiveQuality(sample.awaRad) === "estimated" && awa != null) ||
    (effectiveQuality(sample.currentA) === "estimated" && current != null) ||
    (effectiveQuality(sample.rollRad) === "estimated" && roll != null);

  const stored: Stored = {
    atMs: sample.atMs,
    helmDeg:
      pilotSettled && !settling && rudder != null && awa != null && side !== 0
        ? weatherHelmDeg(rudder, awa, config)
        : null,
    currentA: pilotSettled && current != null ? (config.currentUseMagnitude ? Math.abs(current) : current) : null,
    heelDeg: pilotSettled && !settling && roll != null && side !== 0 ? (-side * roll) / DEG : null,
    estimated: estimatedUsed,
  };
  state.samples.push(stored);
  const cutoff = sample.atMs - config.longWindowMs - config.maxGapMs;
  let drop = 0;
  while (drop < state.samples.length - 1 && (state.samples[drop] as Stored).atMs < cutoff) drop += 1;
  if (state.samples.length - drop > config.bufferLimit) drop = state.samples.length - config.bufferLimit;
  if (drop > 0) state.samples.splice(0, drop);

  const ageOf = (r: Reading<number | string> | undefined): number | null => (r?.ageMs == null ? null : r.ageMs);
  state.latest = {
    atMs: sample.atMs,
    rudder: effectiveQuality(sample.rudderRad),
    awa: effectiveQuality(sample.awaRad),
    current: effectiveQuality(sample.currentA),
    roll: effectiveQuality(sample.rollRad),
    aws: effectiveQuality(sample.awsMps),
    tws: effectiveQuality(sample.twsMps),
    pilot: pilot.quality,
    pilotState: pilot.state,
    pilotStatus: pilot.status,
    awaRad: awa,
    awsMps: numberOf(sample.awsMps),
    twsMps: numberOf(sample.twsMps),
    ages: { rudder: ageOf(sample.rudderRad), awa: ageOf(sample.awaRad), current: ageOf(sample.currentA), roll: ageOf(sample.rollRad), pilot: ageOf(sample.pilotState) },
    side,
    pilotSettled,
    usedEstimated: estimatedUsed,
  };
}

/* ---------------------------------------------------------------- windows */

type WindowStats = { mean: number | null; coverageMs: number; fractionAbove: number | null };

function windowStats(
  samples: Stored[],
  field: "helmDeg" | "currentA" | "heelDeg",
  nowMs: number,
  windowMs: number,
  maxGapMs: number,
  threshold?: number,
): WindowStats {
  let weight = 0;
  let sum = 0;
  let above = 0;
  const start = nowMs - windowMs;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] as Stored;
    if (s.atMs <= start || s.atMs > nowMs) continue;
    const value = s[field];
    if (value == null) continue;
    const next = i + 1 < samples.length ? (samples[i + 1] as Stored).atMs : nowMs;
    const dt = Math.min(Math.max(next - s.atMs, 0), maxGapMs);
    weight += dt;
    sum += value * dt;
    if (threshold != null && value >= threshold) above += dt;
  }
  return { mean: weight > 0 ? sum / weight : null, coverageMs: weight, fractionAbove: weight > 0 && threshold != null ? above / weight : null };
}

/* ---------------------------------------------------------------- thresholds and baselines */

type Thresholds = {
  helm: { watch: number; advise: number; strong: number; source: "default" | "learned" };
  currentElevated: number;
  currentSource: "default" | "learned";
  heelElevated: number;
  heelSource: "default" | "learned";
};

function cellKey(state: HelmLoadState): string | null {
  const latest = state.latest;
  if (!latest || !state.planKey || state.planKey === "unknown" || state.planKey === "motoring") return null;
  if (latest.awaRad == null || latest.side === 0) return null;
  const band = windBand(Math.abs(latest.awaRad));
  const binMps = state.config.windBinMps;
  const speed = latest.twsMps != null ? ["tws", latest.twsMps] : latest.awsMps != null ? ["aws", latest.awsMps] : null;
  if (!speed) return null;
  const bin = Math.floor((speed[1] as number) / binMps);
  return state.planKey + "#" + band + "#" + speed[0] + bin;
}

function thresholdsFor(state: HelmLoadState, key: string | null): Thresholds {
  const { config } = state;
  const cell = key ? state.baselines[key] : undefined;
  const lo = config.learnedClampLow;
  const hi = config.learnedClampHigh;
  const learnedHelm = cell && cell.helmDeg.length >= config.baselineMinWindows ? percentile90(cell.helmDeg) : null;
  const learnedCurrent = cell && cell.currentA.length >= config.baselineMinWindows ? percentile90(cell.currentA) : null;
  const learnedHeel = cell && cell.heelDeg.length >= config.baselineMinWindows ? percentile90(cell.heelDeg) : null;
  const level = (def: number) =>
    learnedHelm == null ? def : clamp(learnedHelm + (def - config.helm.baselineDeg), lo * def, hi * def);
  return {
    helm: {
      watch: level(config.helm.watchDeg),
      advise: level(config.helm.adviseDeg),
      strong: level(config.helm.strongDeg),
      source: learnedHelm == null ? "default" : "learned",
    },
    currentElevated:
      learnedCurrent == null
        ? config.current.elevatedA
        : clamp(learnedCurrent + config.current.marginA, lo * config.current.elevatedA, hi * config.current.elevatedA),
    currentSource: learnedCurrent == null ? "default" : "learned",
    heelElevated:
      learnedHeel == null
        ? config.heel.elevatedDeg
        : clamp(learnedHeel + config.heel.marginDeg, lo * config.heel.elevatedDeg, hi * config.heel.elevatedDeg),
    heelSource: learnedHeel == null ? "default" : "learned",
  };
}

function cellLearnedHelm(state: HelmLoadState, key: string): number | null {
  const cell = state.baselines[key];
  return cell && cell.helmDeg.length >= state.config.baselineMinWindows ? percentile90(cell.helmDeg) : null;
}

function baselineStatus(state: HelmLoadState, key: string | null): BaselineStatus {
  const cell = key ? state.baselines[key] : undefined;
  const needed = state.config.baselineMinWindows;
  const helmWindows = cell?.helmDeg.length ?? 0;
  return {
    key,
    state: !key ? "none" : helmWindows >= needed ? "learned" : "learning",
    helmWindows,
    currentWindows: cell?.currentA.length ?? 0,
    heelWindows: cell?.heelDeg.length ?? 0,
    needed,
  };
}

/* ---------------------------------------------------------------- level evaluation */

type Evaluated = {
  raw: HelmLevel;
  promoted: boolean;
  helm: { short: WindowStats; long: WindowStats };
  current: { short: WindowStats; long: WindowStats };
  heel: { short: WindowStats; long: WindowStats };
  currentElevated: boolean;
  heelElevated: boolean;
};

function evaluateLevel(state: HelmLoadState, nowMs: number, th: Thresholds, scale: number): Evaluated {
  const { config, samples } = state;
  const stats = (field: "helmDeg" | "currentA" | "heelDeg", windowMs: number, threshold?: number) =>
    windowStats(samples, field, nowMs, windowMs, config.maxGapMs, threshold);
  const current = { short: stats("currentA", config.shortWindowMs), long: stats("currentA", config.longWindowMs) };
  const heel = { short: stats("heelDeg", config.shortWindowMs), long: stats("heelDeg", config.longWindowMs) };
  const helmShort = stats("helmDeg", config.shortWindowMs);
  const helmLong = stats("helmDeg", config.longWindowMs);
  const currentElevated =
    current.long.mean != null && current.long.coverageMs >= config.minCoverageMs && current.long.mean >= th.currentElevated * scale;
  const heelElevated = heel.long.mean != null && heel.long.coverageMs >= config.minCoverageMs && heel.long.mean >= th.heelElevated * scale;

  let raw: HelmLevel = 0;
  const levels: [HelmLevel, number][] = [
    [3, th.helm.strong],
    [2, th.helm.advise],
    [1, th.helm.watch],
  ];
  for (const [level, base] of levels) {
    const thr = base * scale;
    const withFraction = stats("helmDeg", config.longWindowMs, thr);
    if (
      withFraction.mean != null &&
      withFraction.mean >= thr &&
      withFraction.fractionAbove != null &&
      withFraction.fractionAbove >= config.minFractionAbove &&
      helmShort.mean != null &&
      helmShort.mean >= thr * config.shortMeanRatio
    ) {
      raw = level;
      break;
    }
  }
  let promoted = false;
  if (raw === 1 && currentElevated && heelElevated) {
    raw = 2;
    promoted = true;
  }
  return { raw, promoted, helm: { short: helmShort, long: helmLong }, current, heel, currentElevated, heelElevated };
}

/* ---------------------------------------------------------------- options */

/** What the boat has that changes the advice. The HR38 has a mainsheet traveller (stated by the owner, 2026-12-13). */
export type HelmRig = { mainsheetTraveller: boolean };
export const HR38_RIG: HelmRig = { mainsheetTraveller: true };

/**
 * Published figures for the autopilot drive and course computer, which set the current defaults.
 * The drive is REPORTED BY THE OWNER AND UNCONFIRMED: he believes it is a Raymarine Type 1 linear
 * drive but has not read the label. Sources are in docs/features/autopilot-load-monitor.md.
 *   Type 1 linear drive, 12 V: typical average power 18 to 36 W, so 1.5 to 3 A.
 *   ACU-200: standby about 0.3 A, clutch output up to 2 A, 15 A maximum continuous drive current.
 * The drive's peak and stall current is not published.
 */
export const AUTOPILOT_DRIVE_REFERENCE = {
  driveConfirmed: false,
  driveType: "Raymarine Type 1 linear (owner-reported, unconfirmed)",
  supplyV: 12,
  typicalPowerW: { min: 18, max: 36 },
  typicalCurrentA: { min: 1.5, max: 3 },
  courseComputerStandbyA: 0.3,
  clutchMaxA: 2,
  courseComputerContinuousLimitA: 15,
} as const;

const NEXT_REEF: Record<string, string | null> = { full: "R1", r1: "R2", r2: "R3", r3: null, down: null };

/**
 * Review options grounded in the HR38 sail inventory: mainsail with R1, R2 and R3, genoa,
 * staysail, drifter, and poled-out headsails. The order is reversible and cheapest first, and
 * the main comes before the headsails because weather helm comes from canvas too far aft.
 * Reducing the genoa alone, with the main still full, moves the centre of effort aft and can
 * make weather helm worse, so that option says so. Nothing here is sent to any system.
 */
export function suggestHelmOptions(sail: SailState, band: WindBand | null, level: HelmLevel, rig: HelmRig = HR38_RIG): HelmOption[] {
  if (level < 2) return [];
  if (sail.mode === "unknown") {
    return [
      {
        id: "confirm-plan",
        rank: 1,
        kind: "trim",
        label: "Confirm the sail plan in Watchkeeper, then reduce canvas, reefing the main first",
        why: "The sail plan is not confirmed, so specific reef or headsail advice is withheld.",
        caveats: [],
      },
    ];
  }
  const options: HelmOption[] = [];
  let rank = 0;
  const push = (o: Omit<HelmOption, "rank">) => options.push({ ...o, rank: ++rank });
  const mainUp = sail.mainsail !== "down";
  const reefNext = NEXT_REEF[sail.mainsail] ?? null;
  const downwind = band === "downwind";

  if (sail.drifter) {
    push({
      id: "drop-drifter",
      kind: "remove-sail",
      label: "Take the drifter down and set the genoa or staysail",
      why: "The drifter is a light-air sail and is the most heavily loaded sail in a rising wind.",
      caveats: [],
    });
  }
  if (mainUp && !downwind && rig.mainsheetTraveller) {
    push({
      id: "drop-traveller",
      kind: "trim",
      label: "Drop the mainsheet traveller to leeward",
      why: "It spills wind from the main and cuts heel and weather helm at once while keeping the sail's shape. It is easy to undo when the gust passes.",
      caveats: ["Trim the traveller back up when the gust has passed, or the main will be under-powered."],
    });
  }
  if (mainUp && !downwind) {
    push({
      id: "ease-main",
      kind: "trim",
      label: rig.mainsheetTraveller
        ? "If the traveller is already down, ease the mainsheet to spill more wind"
        : "Ease the mainsheet to spill wind from the main",
      why: "It cuts the main's weather-helm load and is easy to undo. It is the next step before reefing.",
      caveats: [],
    });
  }
  if (mainUp && reefNext) {
    push({
      id: "reef-main-" + reefNext.toLowerCase(),
      kind: "reef-main",
      label: "Reef the main to " + reefNext + (level === 3 ? " now, and reassess in 10 minutes" : ""),
      why: "Weather helm comes from canvas too far aft, so the main is reduced before the headsails.",
      caveats: sail.poledOut && downwind ? ["A poled-out headsail changes the balance; check the pole and sheets after reefing."] : [],
    });
  } else if (mainUp && !reefNext) {
    push({
      id: "main-at-r3",
      kind: "reef-main",
      label: "The main is already at R3. Reduce the headsails or lower the main and sail under headsails",
      why: "There is no deeper reef.",
      caveats: [],
    });
  }
  if (sail.genoa === "full") {
    const mainReduced = !mainUp || sail.mainsail === "r1" || sail.mainsail === "r2" || sail.mainsail === "r3";
    push({
      id: "roll-genoa",
      kind: "headsail",
      label: mainReduced
        ? "Roll in part of the genoa to match the reefed main"
        : "After reefing the main, roll in part of the genoa to keep the sail plan balanced",
      why: "It reduces heel and total drive when the main alone is not enough.",
      caveats: mainReduced
        ? []
        : ["Reducing only the genoa with the main still full moves the centre of effort aft and can increase weather helm."],
    });
  }
  if (level === 3 && sail.genoa === "reefed" && !sail.staysail) {
    push({
      id: "change-to-staysail",
      kind: "headsail",
      label: "Change down from the reefed genoa to the staysail",
      why: "The staysail carries less area, lower and further forward.",
      caveats: [],
    });
  } else if (level === 3 && sail.genoa !== "off" && sail.staysail) {
    push({
      id: "drop-genoa-keep-staysail",
      kind: "remove-sail",
      label: "Take the genoa in and carry the staysail with the reefed main",
      why: "The staysail is already set, so this removes the largest headsail.",
      caveats: [],
    });
  }
  if (sail.poledOut && downwind && sail.genoa !== "off") {
    push({
      id: "reduce-poled-headsail",
      kind: "headsail",
      label: "Reduce the poled-out headsail area",
      why: "A poled-out headsail loads the boat in gusts when running or broad reaching.",
      caveats: [],
    });
  }
  if (!downwind && level >= 2) {
    push({
      id: "bear-away",
      kind: "course",
      label: "Bear away 5 to 10 degrees if the route and traffic allow, and change the pilot target yourself on the Axiom",
      why: "Easing the apparent wind angle reduces heel and helm. This changes course, so check it against the route first.",
      caveats: ["Nothing is sent to the autopilot."],
    });
  }
  return options.slice(0, 5);
}

/** What would be suggested next if a watch-level condition persists. */
function nextStepText(sail: SailState): string | null {
  if (sail.mode === "unknown" || sail.mode === "motoring") return null;
  if (sail.drifter) return "If it persists: take the drifter down.";
  const next = NEXT_REEF[sail.mainsail] ?? null;
  if (next) return "If it persists: drop the traveller, ease the main or reef to " + next + ".";
  if (sail.mainsail === "r3") return "If it persists: the main is at R3, so reduce the headsails.";
  return null;
}

const CHECKS = [
  "Check that the confirmed sail plan matches what is actually set.",
  "A reversed rudder reference or a wrong rudder offset can look like weather helm. Compare the rudder angle with the wheel.",
  "Seaway and autopilot settings can raise the current without a sail imbalance.",
];

/* ---------------------------------------------------------------- assessment */

const levelName = (level: HelmLevel | null): HelmLevelName | null => (level == null ? null : (LEVEL_NAMES[level] as HelmLevelName));
const round1 = (n: number) => Math.round(n * 10) / 10;

function describePlan(sail: SailState): string {
  if (sail.mode === "unknown") return "unknown";
  if (sail.mode === "motoring") return "motoring";
  const parts: string[] = [sail.mode, "main " + (sail.mainsail === "full" || sail.mainsail === "down" ? sail.mainsail : sail.mainsail.toUpperCase()), "genoa " + sail.genoa];
  if (sail.staysail) parts.push("staysail");
  if (sail.drifter) parts.push("drifter");
  if (sail.poledOut) parts.push("poled out");
  return parts.join(" · ");
}

function sourceReports(state: HelmLoadState, nowMs: number): SourceReport[] {
  const l = state.latest;
  if (!l) {
    return (["rudder", "wind-angle", "current", "heel", "wind-speed", "pilot-state"] as const).map((source) => ({ source, quality: "missing" as Quality, ageMs: null }));
  }
  const base = nowMs - l.atMs;
  const age = (own: number | null) => base + (own ?? 0);
  const windSpeed: Quality = l.tws === "valid" || l.tws === "estimated" ? l.tws : l.aws;
  return [
    { source: "rudder", quality: l.rudder, ageMs: age(l.ages.rudder) },
    { source: "wind-angle", quality: l.awa, ageMs: age(l.ages.awa) },
    { source: "current", quality: l.current, ageMs: age(l.ages.current) },
    { source: "heel", quality: l.roll, ageMs: age(l.ages.roll) },
    { source: "wind-speed", quality: windSpeed, ageMs: age(null) },
    { source: "pilot-state", quality: l.pilot, ageMs: age(l.ages.pilot) },
  ];
}

function resetHysteresis(state: HelmLoadState): void {
  state.level = null;
  state.heldSince = [null, null, null];
  state.clearSince = null;
}

function notAssessed(
  state: HelmLoadState,
  nowMs: number,
  sail: SailState,
  reasons: NotAssessedReason[],
  key: string | null,
): HelmLoadAssessment {
  resetHysteresis(state);
  return {
    atMs: nowMs,
    advisory: true,
    deterministic: false,
    reviewOnly: true,
    status: "not-assessed",
    level: null,
    uncappedLevel: null,
    rawLevel: null,
    notAssessed: reasons,
    confidence: null,
    confidencePoints: null,
    confidenceNotes: [],
    headline: "Helm load not assessed: " + reasons.map((r) => r.text).join("; ") + ".",
    evidence: null,
    sources: sourceReports(state, nowMs),
    dataAgeMs: state.latest ? nowMs - state.latest.atMs : null,
    sailPlanKey: state.planKey,
    sailPlan: describePlan(sail),
    baseline: baselineStatus(state, key),
    options: [],
    nextStep: null,
    checks: [],
  };
}

const QUALITY_WORD: Record<string, string> = { missing: "missing", stale: "stale", invalid: "invalid" };

/**
 * Feed one sample (or a bare clock tick) and the skipper-confirmed sail state, and get the
 * next state and the assessment. A tick with no sample lets stale data show up when nothing
 * arrives. The input state is not modified.
 */
export function stepHelmLoad(prev: HelmLoadState, input: HelmLoadInput): { state: HelmLoadState; assessment: HelmLoadAssessment } {
  const state: HelmLoadState = {
    ...prev,
    samples: prev.samples.map((s) => ({ ...s })),
    heldSince: [...prev.heldSince] as HelmLoadState["heldSince"],
    baselines: structuredCloneJson(prev.baselines),
  };
  const { config } = state;
  const nowMs = input.nowMs;
  if (!Number.isFinite(nowMs)) throw new Error("helm-load needs a finite nowMs");
  if (state.lastAtMs != null && nowMs < state.lastAtMs) throw new Error("helm-load time went backwards");
  const sail = input.sail;

  const planKey = sailPlanKey(sail);
  if (state.planKey !== planKey) {
    // A different sail plan is a different boat for balance purposes: start its history afresh.
    state.samples = [];
    state.planKey = planKey;
    state.planSinceMs = nowMs;
    resetHysteresis(state);
  }
  if (input.sample) ingest(state, input.sample);

  const key = cellKey(state);
  const reasons: NotAssessedReason[] = [];
  const latest = state.latest;

  if (sail.mode === "motoring") {
    reasons.push({ code: "motoring", text: "the boat is motoring, so there is no sail balance to assess" });
  }
  if (!latest) {
    reasons.push({ code: "data-stale", text: "no helm data has arrived" });
  } else {
    const age = nowMs - latest.atMs;
    if (age > config.staleAfterMs) {
      reasons.push({ code: "data-stale", text: "no helm data for " + Math.round(age / 1000) + " s" });
    } else {
      if (latest.rudder !== "valid" && latest.rudder !== "estimated") {
        reasons.push({ code: ("rudder-" + latest.rudder) as NotAssessedCode, text: "rudder angle is " + (QUALITY_WORD[latest.rudder] ?? latest.rudder) });
      }
      if (latest.awa !== "valid" && latest.awa !== "estimated") {
        reasons.push({ code: ("wind-angle-" + latest.awa) as NotAssessedCode, text: "apparent wind angle is " + (QUALITY_WORD[latest.awa] ?? latest.awa) });
      }
      if (latest.pilotStatus === "standby") {
        reasons.push({ code: "pilot-standby", text: "the autopilot is in standby" });
      } else if (latest.pilotStatus === "not-steering") {
        reasons.push({ code: "pilot-not-steering", text: "the autopilot state is " + latest.pilotState });
      } else if (latest.pilotStatus === "unknown" && !config.allowUnknownPilotState) {
        const q = latest.pilot === "valid" || latest.pilot === "estimated" ? "invalid" : latest.pilot;
        reasons.push({ code: ("pilot-state-" + q) as NotAssessedCode, text: "the autopilot state is " + (QUALITY_WORD[q] ?? q) });
      } else if (!latest.pilotSettled && reasons.length === 0) {
        reasons.push({ code: "pilot-settling", text: "the autopilot has only just engaged" });
      }
    }
  }
  if (reasons.length > 0) return { state, assessment: notAssessed(state, nowMs, sail, reasons, key) };

  const th = thresholdsFor(state, key);
  const long = windowStats(state.samples, "helmDeg", nowMs, config.longWindowMs, config.maxGapMs);
  if (long.coverageMs < config.minCoverageMs) {
    return {
      state,
      assessment: notAssessed(
        state,
        nowMs,
        sail,
        [
          {
            code: "insufficient-history",
            text: "only " + round1(long.coverageMs / 60_000) + " of " + round1(config.minCoverageMs / 60_000) + " min of usable helm data (history restarts after a sail change, a tack or a pilot engage)",
          },
        ],
        key,
      ),
    };
  }

  const raw = evaluateLevel(state, nowMs, th, 1);
  const clear = evaluateLevel(state, nowMs, th, config.clearRatio);

  // Raise only after the level has held for raiseDelayMs. Clear only after it has been below
  // clearRatio of its threshold for clearDelayMs.
  for (let l = 1; l <= 3; l++) {
    const i = l - 1;
    if (raw.raw >= l) state.heldSince[i] = state.heldSince[i] ?? nowMs;
    else state.heldSince[i] = null;
  }
  let sustained: HelmLevel = 0;
  for (let l = 1; l <= 3; l++) {
    const since = state.heldSince[l - 1];
    if (since != null && nowMs - since >= config.raiseDelayMs) sustained = l as HelmLevel;
  }
  let level: HelmLevel = state.level ?? 0;
  if (sustained > level) {
    level = sustained;
    state.clearSince = null;
  } else if (level > 0 && clear.raw < level) {
    state.clearSince = state.clearSince ?? nowMs;
    if (nowMs - state.clearSince >= config.clearDelayMs) {
      level = clear.raw;
      state.clearSince = null;
    }
  } else {
    state.clearSince = null;
  }
  state.level = level;

  // Confidence, in whole points so the labels are exact.
  const notes: string[] = [];
  let points = 100;
  const currentUsable = latest!.current === "valid" || latest!.current === "estimated";
  const heelUsable = latest!.roll === "valid" || latest!.roll === "estimated";
  if (!currentUsable || raw.current.long.mean == null) {
    points -= 25;
    notes.push("Pilot current is " + (currentUsable ? "not yet available over the window" : (QUALITY_WORD[latest!.current] ?? latest!.current)) + ", so this rests on rudder angle" + (heelUsable ? " and heel" : "") + " alone.");
  }
  if (!heelUsable || raw.heel.long.mean == null) {
    points -= 5;
    notes.push("Heel is " + (heelUsable ? "not yet available over the window" : (QUALITY_WORD[latest!.roll] ?? latest!.roll)) + ".");
  }
  if (th.helm.source === "default") {
    points -= 15;
    notes.push("Default starting-point thresholds are in use. No baseline has been learned for this sail plan, wind band and wind speed yet.");
  }
  if (sail.mode === "unknown") {
    points -= 20;
    notes.push("The sail plan is not confirmed, so there is no learned baseline and no specific sail advice.");
  } else if (sail.mode === "motorsailing") {
    points -= 20;
    notes.push("The engine is running, which changes helm balance and current.");
  }
  if (latest!.usedEstimated) {
    points -= 10;
    notes.push("An estimated input is in use.");
  }
  if (pilotUnknownAssumed(state)) {
    points -= 20;
    notes.push("The autopilot state is unknown, so the pilot is assumed to be steering.");
  }
  if (long.coverageMs < 0.8 * config.longWindowMs) {
    points -= 10;
    notes.push("Only " + round1(long.coverageMs / 60_000) + " of " + round1(config.longWindowMs / 60_000) + " min of the window has usable data.");
  }
  if (currentUsable && raw.current.long.mean != null && !raw.currentElevated && raw.raw >= 2) {
    points -= 10;
    notes.push("The pilot current is not elevated, which does not corroborate the rudder evidence.");
  }
  points = Math.max(0, points);
  const confidence: Confidence = points >= 80 ? "high" : points >= 55 ? "medium" : "low";
  const cappedLevel: HelmLevel = confidence === "low" ? (Math.min(level, 1) as HelmLevel) : level;
  if (cappedLevel < level) notes.push("Confidence is low, so the level is limited to watch.");

  // Baseline learning, only while balanced, so a problem is never learned as normal.
  if (
    level === 0 &&
    raw.raw === 0 &&
    key &&
    sail.mode !== "unknown" &&
    state.planSinceMs != null &&
    nowMs - state.planSinceMs >= config.longWindowMs &&
    (state.lastRecordAtMs == null || nowMs - state.lastRecordAtMs >= config.baselineRecordMs) &&
    raw.helm.short.coverageMs >= 0.7 * config.shortWindowMs &&
    raw.helm.short.mean != null &&
    // Creep guard: a window that is already drifting above what this cell has learned, or above
    // three quarters of the watch threshold, is not recorded as normal.
    raw.helm.short.mean <= Math.min(th.helm.watch * 0.75, (cellLearnedHelm(state, key) ?? Number.POSITIVE_INFINITY) + 1)
  ) {
    const cell = state.baselines[key] ?? { helmDeg: [], currentA: [], heelDeg: [] };
    const push = (list: number[], value: number | null) => {
      if (value == null) return;
      list.push(value);
      while (list.length > config.baselineMaxWindows) list.shift();
    };
    push(cell.helmDeg, raw.helm.short.mean);
    if (raw.current.short.mean != null && raw.current.short.coverageMs >= 0.7 * config.shortWindowMs) push(cell.currentA, raw.current.short.mean);
    if (raw.heel.short.mean != null && raw.heel.short.coverageMs >= 0.7 * config.shortWindowMs) push(cell.heelDeg, raw.heel.short.mean);
    state.baselines[key] = cell;
    state.lastRecordAtMs = nowMs;
  }

  const band = latest!.awaRad != null ? windBand(Math.abs(latest!.awaRad)) : null;
  const evidence: HelmEvidence = {
    helm: {
      mean2Deg: raw.helm.short.mean,
      mean10Deg: raw.helm.long.mean,
      fractionAbove: windowStats(state.samples, "helmDeg", nowMs, config.longWindowMs, config.maxGapMs, th.helm.watch).fractionAbove,
      coverageMs: raw.helm.long.coverageMs,
      windFrom: latest!.side === 1 ? "starboard" : latest!.side === -1 ? "port" : null,
      thresholdsDeg: { watch: th.helm.watch, advise: th.helm.advise, strong: th.helm.strong, source: th.helm.source },
    },
    current: currentUsable
      ? { mean2A: raw.current.short.mean, mean10A: raw.current.long.mean, elevatedAboveA: th.currentElevated, elevated: raw.currentElevated, source: th.currentSource }
      : null,
    heel: heelUsable
      ? { mean2Deg: raw.heel.short.mean, mean10Deg: raw.heel.long.mean, elevatedAboveDeg: th.heelElevated, elevated: raw.heelElevated, source: th.heelSource }
      : null,
    wind: {
      awaDeg: latest!.awaRad == null ? null : latest!.awaRad / DEG,
      awsKn: latest!.awsMps == null ? null : latest!.awsMps / KN,
      twsKn: latest!.twsMps == null ? null : latest!.twsMps / KN,
      band,
    },
    promotedByCorroboration: raw.promoted,
  };

  const options = suggestHelmOptions(sail, band, cappedLevel);
  const assessment: HelmLoadAssessment = {
    atMs: nowMs,
    advisory: true,
    deterministic: false,
    reviewOnly: true,
    status: "assessed",
    level: levelName(cappedLevel),
    uncappedLevel: levelName(level),
    rawLevel: levelName(raw.raw),
    notAssessed: [],
    confidence,
    confidencePoints: points,
    confidenceNotes: notes,
    headline: headline(cappedLevel, evidence, options, confidence),
    evidence,
    sources: sourceReports(state, nowMs),
    dataAgeMs: nowMs - latest!.atMs,
    sailPlanKey: state.planKey,
    sailPlan: describePlan(sail),
    baseline: baselineStatus(state, key),
    options,
    nextStep: cappedLevel === 1 ? nextStepText(sail) : null,
    checks: cappedLevel >= 1 ? CHECKS : [],
  };
  return { state, assessment };
}

function pilotUnknownAssumed(state: HelmLoadState): boolean {
  return state.config.allowUnknownPilotState && state.latest?.pilotStatus === "unknown";
}

function headline(level: HelmLevel, e: HelmEvidence, options: HelmOption[], confidence: Confidence): string {
  const helm = e.helm.mean10Deg;
  const helmText = helm == null ? "weather helm unavailable" : "weather helm averaging " + Math.round(helm) + "° over 10 min";
  const extras: string[] = [];
  if (e.current && e.current.mean10A != null) extras.push("pilot drawing " + round1(e.current.mean10A) + " A");
  if (e.heel && e.heel.mean10Deg != null) extras.push("heel " + Math.round(e.heel.mean10Deg) + "° to leeward");
  const tail = extras.length ? ", " + extras.join(", ") : "";
  const conf = confidence === "high" ? "" : " (confidence " + confidence + ")";
  if (level === 0) return "Helm balanced: " + helmText + tail + ".";
  if (level === 1) return "Helm loading up: " + helmText + tail + ". Keep an eye on it" + conf + ".";
  const first = options[0];
  const consider = first ? " Consider: " + first.label.charAt(0).toLowerCase() + first.label.slice(1) + "." : "";
  const word = level === 3 ? "Heavily overpressed" : "Overpressed";
  return word + ": " + helmText + tail + "." + consider + conf;
}

/** Run a list of timed inputs through the monitor, for replay and tests. */
export function replayHelmLoad(
  inputs: HelmLoadInput[],
  options: { config?: Partial<HelmLoadConfig>; baselines?: HelmBaselines } = {},
): { state: HelmLoadState; assessments: HelmLoadAssessment[] } {
  let state = createHelmLoadMonitor(options);
  const assessments: HelmLoadAssessment[] = [];
  for (const input of inputs) {
    const out = stepHelmLoad(state, input);
    state = out.state;
    assessments.push(out.assessment);
  }
  return { state, assessments };
}
