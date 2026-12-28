/**
 * Deterministic wind speed alarms, apparent and true, from the boat's own readings. Never from a forecast.
 *
 * Pure: no clock reads, sockets or files. Quality comes from the shared rules. Only a usable reading can
 * raise or clear. Missing, stale or invalid data is never calm: a raised alarm is held and says that it
 * cannot be re-checked, and nothing new is raised.
 */
import type { BoatConfig } from "@sailboat/boat-config";
import type { Quality } from "@sailboat/data-quality";
import { boatRules, envelopeFor } from "./data-quality.js";
import { readingTime, severityRank, type ActiveAlarm, type AlarmId, type Reading, type Severity } from "./engine.js";
import { roundTo } from "./values.js";
import type { WindSpeedRule } from "./wind-speed-config.js";

export type WindKind = "apparent" | "true";
export const WIND_KINDS: readonly WindKind[] = ["apparent", "true"];
export const WIND_ALARM_ID: Record<WindKind, AlarmId> = { apparent: "aws-high", true: "tws-high" };
const NAME: Record<WindKind, string> = { apparent: "Apparent wind", true: "True wind" };
const KN_PER_MPS = 3600 / 1852;

export type WindSpeedLatch = {
  /** Reading times, not clock times: a silent instrument cannot run out a delay. */
  warnSince: number | null;
  alarmSince: number | null;
  /** Each level waits out its own clear delay, so easing from alarm still passes through the warning. */
  warnBelowSince: number | null;
  alarmBelowSince: number | null;
  raised: Severity | null;
  last: ActiveAlarm | null;
};
export const IDLE_WIND_SPEED_LATCH: WindSpeedLatch = {
  warnSince: null, alarmSince: null, warnBelowSince: null, alarmBelowSince: null, raised: null, last: null,
};

export type WindSpeedStatus = {
  enabled: boolean;
  path: string;
  quality: Quality;
  /** Null unless the reading is usable. Never 0 for missing data. */
  windKn: number | null;
  ageS: number | null;
  severity: Severity | null;
  /** The alarm is kept from an earlier reading because the data is not usable now. */
  held: boolean;
};

const rank = (severity: Severity | null) => (severity == null ? 0 : severityRank(severity));

export function stepWindSpeed(input: {
  kind: WindKind;
  rule: WindSpeedRule;
  config: BoatConfig;
  reading: Reading | undefined;
  now: number;
  latch: WindSpeedLatch;
}): { latch: WindSpeedLatch; alarm: ActiveAlarm | null; status: WindSpeedStatus } {
  const { kind, rule, config, reading, now, latch: prev } = input;
  const path = kind === "apparent" ? config.signalk.paths.aws : config.signalk.paths.tws;
  // Stream data ages from receipt, as in every other alarm. A sender's wrong clock must not blind this one.
  const timed = reading?.origin === "stream" ? { ...reading, observedAt: undefined } : reading;
  const envelope = envelopeFor(config, boatRules(config), path, timed, now);
  const usable = (envelope.quality === "valid" || envelope.quality === "estimated") && typeof envelope.value === "number";
  const kn = usable ? roundTo((envelope.value as number) * KN_PER_MPS, 3) : null;
  const status = (severity: Severity | null, held: boolean): WindSpeedStatus => ({
    enabled: rule.enabled, path, quality: envelope.quality, windKn: kn == null ? null : roundTo(kn, 1),
    ageS: envelope.ageMs == null ? null : roundTo(Math.max(0, envelope.ageMs) / 1000, 1), severity, held,
  });

  if (!rule.enabled) return { latch: IDLE_WIND_SPEED_LATCH, alarm: null, status: status(null, false) };

  if (kn == null || !reading) {
    const latch = { ...prev, warnSince: null, alarmSince: null, warnBelowSince: null, alarmBelowSince: null };
    if (!prev.raised || !prev.last) return { latch, alarm: null, status: status(null, false) };
    const alarm: ActiveAlarm = {
      ...prev.last,
      message: `${NAME[kind]} ${prev.raised}: wind speed is ${envelope.quality}; cannot re-check. Last ${Number(prev.last.details.wind_kn).toFixed(1)} kn.`,
      details: { ...prev.last.details, held: true },
    };
    return { latch, alarm, status: status(prev.raised, true) };
  }

  const at = readingTime(reading);
  const delayMs = rule.delayS * 1000;
  /** Start of an unbroken run. A clock set back restarts it. */
  const since = (holds: boolean, start: number | null) => (!holds ? null : start != null && start <= at ? start : at);
  const over = (limit: number | null, margin = 0) => limit != null && kn >= limit - margin;

  const warnSince = since(over(rule.warnKn), prev.warnSince);
  const alarmSince = since(over(rule.alarmKn), prev.alarmSince);
  const warnBelowSince = since(!over(rule.warnKn, rule.hysteresisKn), prev.warnBelowSince);
  const alarmBelowSince = since(!over(rule.alarmKn, rule.hysteresisKn), prev.alarmBelowSince);
  const lasted = (start: number | null) => start != null && at - start >= delayMs;
  const entry: Severity | null = lasted(alarmSince) ? "alarm" : lasted(warnSince) ? "warning" : null;
  const stay: Severity | null =
    prev.raised === "alarm" && !lasted(alarmBelowSince) ? "alarm"
      : prev.raised && rule.warnKn != null && !lasted(warnBelowSince) ? "warning" : null;
  const raised = rank(entry) >= rank(stay) ? entry : stay;

  const limitKn = raised === "alarm" ? rule.alarmKn : rule.warnKn;
  const alarm: ActiveAlarm | null = raised && {
    id: WIND_ALARM_ID[kind],
    severity: raised,
    message: `${NAME[kind]} ${raised}: ${kn.toFixed(1)} kn` +
      (kn >= limitKn! ? `, at or above ${limitKn} kn.` : `, easing. Limit ${limitKn} kn.`),
    details: { wind_kn: roundTo(kn, 1), limit_kn: limitKn, warn_kn: rule.warnKn, alarm_kn: rule.alarmKn },
  };
  return { latch: { warnSince, alarmSince, warnBelowSince, alarmBelowSince, raised, last: alarm }, alarm, status: status(raised, false) };
}
