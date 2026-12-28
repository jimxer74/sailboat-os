/**
 * Deterministic wind speed alarms, apparent and true, from the boat's own readings. Never from a forecast.
 *
 * Pure: no clock reads, sockets or files. Quality comes from the shared rules. Only a usable reading can
 * raise or clear. Missing, stale or invalid data is never calm: a raised alarm is held and says that it
 * cannot be re-checked, and no new wind speed alarm is raised. Losing the data raises its own alarm instead.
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
export const WIND_LOST_ID: Record<WindKind, AlarmId> = { apparent: "aws-lost", true: "tws-lost" };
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
  /** The wind data lost alarm is active. */
  lost: boolean;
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
  // Giving receipt as the observation time also refuses a reading "from the future" after this computer's clock is set back.
  const timed = reading?.origin === "stream" ? { ...reading, observedAt: reading.receivedAt } : reading;
  const envelope = envelopeFor(config, boatRules(config), path, timed, now);
  const usable = (envelope.quality === "valid" || envelope.quality === "estimated") && typeof envelope.value === "number";
  const kn = usable ? roundTo((envelope.value as number) * KN_PER_MPS, 3) : null;
  const status = (severity: Severity | null, held: boolean): WindSpeedStatus => ({
    enabled: rule.enabled, path, quality: envelope.quality, windKn: kn == null ? null : roundTo(kn, 1),
    ageS: envelope.ageMs == null ? null : roundTo(Math.max(0, envelope.ageMs) / 1000, 1), severity, held, lost: false,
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

export type WindLostLatch = {
  /** Start of the trouble. Kept through brief returns, so a reading that comes and goes still counts as lost. */
  badSince: number | null;
  /** Reading time of the first usable reading in the present unbroken run. */
  goodSince: number | null;
  lost: boolean;
};
export const IDLE_WIND_LOST_LATCH: WindLostLatch = { badSince: null, goodSince: null, lost: false };

/**
 * A wind speed alarm that is on but has no usable wind cannot protect anyone, so that is an alarm itself.
 * It raises after the boat's data age limit without usable wind, and clears once usable wind has lasted.
 */
export function stepWindLost(input: {
  kind: WindKind;
  rule: WindSpeedRule;
  status: WindSpeedStatus;
  reading: Reading | undefined;
  now: number;
  maxAgeMs: number;
  latch: WindLostLatch;
}): { latch: WindLostLatch; alarm: ActiveAlarm | null } {
  const { kind, rule, status, reading, now, maxAgeMs, latch: prev } = input;
  if (!rule.enabled) return { latch: IDLE_WIND_LOST_LATCH, alarm: null };
  const usable = status.windKn != null && reading != null;
  let { badSince, goodSince, lost } = prev;
  if (usable) {
    // Reading times: one good reading followed by silence is not a recovery.
    const at = readingTime(reading);
    goodSince = goodSince != null && goodSince <= at ? goodSince : at;
    // Always shorter than the raise time, so a single bad reading cannot grow into a lost alarm.
    if (at - goodSince >= Math.min(rule.delayS * 1000, maxAgeMs / 2)) {
      badSince = null;
      lost = false;
    }
  } else {
    goodSince = null;
    // A stale reading has been gone since it arrived. Otherwise the trouble starts now.
    const start = status.quality === "stale" && reading ? readingTime(reading) : now;
    badSince = badSince != null && badSince <= now ? badSince : start;
    lost = lost || now - badSince >= maxAgeMs;
  }
  const alarm: ActiveAlarm | null = lost ? {
    id: WIND_LOST_ID[kind],
    severity: "alarm",
    message: usable
      ? `${NAME[kind]} speed is back. Checking that it lasts.`
      : `${NAME[kind]} speed is ${status.quality}. The ${NAME[kind].toLowerCase()} speed alarm cannot work.`,
    details: { quality: status.quality, age_s: status.ageS },
  } : null;
  return { latch: { badSince, goodSince, lost }, alarm };
}
