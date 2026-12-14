import type { AutopilotOverloadConfig } from "./autopilot-overload-config.js";
import { readingTime, severityRank, type ActiveAlarm, type Reading, type Severity } from "./engine.js";
import { roundTo } from "./values.js";

/**
 * Deterministic autopilot overload alarm.
 *
 * Pure: no clock reads, no sockets, no file access, and no input from the web app, the
 * advisory layer, the cloud or a language model. It reads one Signal K path, the autopilot's
 * supply current, and the configuration.
 *
 * Data quality is explicit and a missing value is never turned into 0:
 *   disabled, not-configured: the rule is off, so nothing is evaluated.
 *   awaiting-data: the path is configured but no reading has ever arrived. Nothing raises.
 *   valid: a fresh number. The only state that can raise or clear.
 *   stale, missing, invalid: the last raised alarm is HELD, marked as not re-checked, and is
 *   never cleared by bad data. No new alarm is raised from it.
 *   insufficient: fresh readings, but under half of the mean window is covered. Nothing
 *   raises and nothing clears.
 */
export type AutopilotCurrentState =
  | "disabled"
  | "not-configured"
  | "awaiting-data"
  | "valid"
  | "stale"
  | "missing"
  | "invalid"
  | "insufficient";

export type CurrentSample = { at: number; value: number };

export type AutopilotOverloadLatch = {
  samples: CurrentSample[];
  lastSampleAt: number | null;
  /** True once any reading, of any quality, has arrived on the path. */
  everReceived: boolean;
  warnSince: number | null;
  alarmSince: number | null;
  clearSince: number | null;
  raised: Severity | null;
  /** The last alarm raised, held while the data is bad. */
  last: ActiveAlarm | null;
};

export const IDLE_AUTOPILOT_OVERLOAD_LATCH: AutopilotOverloadLatch = {
  samples: [],
  lastSampleAt: null,
  everReceived: false,
  warnSince: null,
  alarmSince: null,
  clearSince: null,
  raised: null,
  last: null,
};

export type AutopilotOverloadStatus = {
  enabled: boolean;
  configured: boolean;
  path: string | null;
  state: AutopilotCurrentState;
  /** Mean over the window, in amperes. Null when it cannot be computed. Never 0 for missing data. */
  meanA: number | null;
  latestA: number | null;
  ageS: number | null;
  coverage: number | null;
  severity: Severity | null;
  held: boolean;
};

/** Share of the mean window that must hold fresh samples before a mean is trusted. */
export const MIN_MEAN_COVERAGE = 0.5;

function status(partial: Partial<AutopilotOverloadStatus> & Pick<AutopilotOverloadStatus, "state">, base: { enabled: boolean; path: string | null }): AutopilotOverloadStatus {
  return {
    enabled: base.enabled,
    configured: base.path != null,
    path: base.path,
    meanA: null,
    latestA: null,
    ageS: null,
    coverage: null,
    severity: null,
    held: false,
    ...partial,
  };
}

/** Time-weighted mean of fresh samples in the window. Each sample is held until the next, for at most staleMs. */
export function windowMean(samples: readonly CurrentSample[], now: number, windowMs: number, staleMs: number): { mean: number | null; coverage: number } {
  const start = now - windowMs;
  let weight = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] as CurrentSample;
    const nextAt = i + 1 < samples.length ? (samples[i + 1] as CurrentSample).at : Number.POSITIVE_INFINITY;
    const from = Math.max(s.at, start);
    const to = Math.min(nextAt, s.at + staleMs, now);
    if (to <= from) continue;
    weight += to - from;
    sum += s.value * (to - from);
  }
  return { mean: weight > 0 ? sum / weight : null, coverage: weight / windowMs };
}

function holdAlarm(last: ActiveAlarm, reason: string): ActiveAlarm {
  const mean = typeof last.details.mean_A === "number" ? last.details.mean_A.toFixed(1) + " A" : "unknown";
  return {
    ...last,
    message: "Autopilot overload " + last.severity + ": " + reason + "; cannot re-check. Last mean " + mean + ".",
    details: { ...last.details, held: true, holdReason: reason },
  };
}

function raisedAlarm(severity: Severity, meanA: number, latestA: number, config: AutopilotOverloadConfig): ActiveAlarm {
  const limit = severity === "alarm" ? config.alarmA : config.warnA;
  const forS = severity === "alarm" ? config.alarmForS : config.warnForS;
  return {
    id: "autopilot-overload",
    severity,
    message:
      "Autopilot overload " + severity + ": " + config.meanWindowS + " s mean " + meanA.toFixed(1) + " A at or above " + limit + " A for " + forS + " s.",
    details: {
      mean_A: roundTo(meanA, 2),
      latest_A: roundTo(latestA, 2),
      limit_A: limit,
      forS,
      meanWindow_s: config.meanWindowS,
      warnA: config.warnA,
      alarmA: config.alarmA,
    },
  };
}

export function stepAutopilotOverload(input: {
  config: AutopilotOverloadConfig;
  /** Signal K path of the autopilot's supply current. Null or empty when the boat file has none. */
  path: string | null | undefined;
  reading: Reading | undefined;
  now: number;
  latch: AutopilotOverloadLatch;
}): { latch: AutopilotOverloadLatch; alarm: ActiveAlarm | null; status: AutopilotOverloadStatus } {
  const { config, now } = input;
  const path = input.path && input.path.length > 0 ? input.path : null;
  const base = { enabled: config.enabled, path };
  if (!config.enabled) {
    return { latch: IDLE_AUTOPILOT_OVERLOAD_LATCH, alarm: null, status: status({ state: "disabled" }, base) };
  }
  if (!path) {
    return { latch: IDLE_AUTOPILOT_OVERLOAD_LATCH, alarm: null, status: status({ state: "not-configured" }, base) };
  }
  const prev = input.latch;
  const staleMs = config.staleAfterS * 1000;
  const windowMs = config.meanWindowS * 1000;
  const everReceived = prev.everReceived || input.reading != null;

  // Classify the reading. Only "valid" may raise or clear.
  let quality: AutopilotCurrentState = "valid";
  let value: number | null = null;
  let at: number | null = null;
  if (!input.reading) {
    quality = everReceived ? "missing" : "awaiting-data";
  } else if (input.reading.value == null) {
    quality = "missing";
  } else if (typeof input.reading.value !== "number" || !Number.isFinite(input.reading.value)) {
    quality = "invalid";
  } else {
    at = readingTime(input.reading);
    value = config.useMagnitude ? Math.abs(input.reading.value) : input.reading.value;
    if (at - now > 1000) quality = "invalid";
    else if (now - at > staleMs) quality = "stale";
  }

  const ageS = at == null ? null : roundTo(Math.max(0, now - at) / 1000, 1);
  if (quality !== "valid") {
    // Bad data. Hold a raised alarm, raise nothing, and restart the pending timers.
    const held = prev.raised != null && prev.last != null;
    const latch: AutopilotOverloadLatch = {
      ...prev,
      everReceived,
      warnSince: null,
      alarmSince: null,
      clearSince: null,
      samples: prev.samples.filter((s) => now - s.at <= windowMs + staleMs),
    };
    const alarm = held ? holdAlarm(prev.last as ActiveAlarm, "autopilot current is " + quality) : null;
    return {
      latch,
      alarm,
      status: status({ state: quality, latestA: value, ageS, severity: held ? prev.raised : null, held }, base),
    };
  }

  const samples = prev.samples.filter((s) => now - s.at <= windowMs + staleMs);
  let lastSampleAt = prev.lastSampleAt;
  if (lastSampleAt == null || (at as number) > lastSampleAt) {
    samples.push({ at: at as number, value: value as number });
    lastSampleAt = at;
  }
  const { mean, coverage } = windowMean(samples, now, windowMs, staleMs);
  if (mean == null || coverage < MIN_MEAN_COVERAGE) {
    const held = prev.raised != null && prev.last != null;
    const latch: AutopilotOverloadLatch = { ...prev, everReceived, samples, lastSampleAt, warnSince: null, alarmSince: null, clearSince: null };
    return {
      latch,
      alarm: held ? holdAlarm(prev.last as ActiveAlarm, "the autopilot current mean window is not yet covered") : null,
      status: status({ state: "insufficient", latestA: value, ageS, coverage: roundTo(coverage, 2), severity: held ? prev.raised : null, held }, base),
    };
  }

  // Entry needs the limit to hold for its time. Staying raised needs the mean to stay above
  // clearRatio of the limit, and a drop is confirmed only after clearAfterS.
  const warnSince = mean >= config.warnA ? (prev.warnSince ?? now) : null;
  const alarmSince = mean >= config.alarmA ? (prev.alarmSince ?? now) : null;
  const entry: Severity | null =
    alarmSince != null && now - alarmSince >= config.alarmForS * 1000
      ? "alarm"
      : warnSince != null && now - warnSince >= config.warnForS * 1000
        ? "warning"
        : null;
  const stay: Severity | null =
    prev.raised == null
      ? null
      : prev.raised === "alarm" && mean >= config.alarmA * config.clearRatio
        ? "alarm"
        : mean >= config.warnA * config.clearRatio
          ? "warning"
          : null;
  const supported: Severity | null = rank(entry) >= rank(stay) ? entry : stay;

  let raised = prev.raised;
  let clearSince = prev.clearSince;
  if (rank(supported) >= rank(raised)) {
    raised = supported;
    clearSince = null;
  } else {
    clearSince = clearSince ?? now;
    if (now - clearSince >= config.clearAfterS * 1000) {
      raised = supported;
      clearSince = null;
    }
  }

  const alarm = raised ? raisedAlarm(raised, mean, value as number, config) : null;
  const latch: AutopilotOverloadLatch = {
    samples,
    lastSampleAt,
    everReceived,
    warnSince,
    alarmSince,
    clearSince,
    raised,
    last: alarm,
  };
  return {
    latch,
    alarm,
    status: status({ state: "valid", meanA: roundTo(mean, 2), latestA: roundTo(value as number, 2), ageS, coverage: roundTo(coverage, 2), severity: raised }, base),
  };
}

function rank(severity: Severity | null): number {
  return severity == null ? 0 : severityRank(severity);
}
