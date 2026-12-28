import type { BoatConfig } from "@sailboat/boat-config";
import type { AisAlarmConfig } from "./ais-alarm-config.js";
import { aisLabel, type AisTarget } from "./ais-targets.js";
import type { AwaConfig } from "./awa-config.js";
import { cpaTcpa, haversineM, METERS_PER_NM, watchRadiusM, type Mover } from "./geo.js";
import {
  asNumber,
  asPosition,
  asRatio,
  formatMeters,
  formatPercent,
  formatVolts,
  isSwitchOn,
  roundTo,
} from "./values.js";

export type Severity = "warning" | "alarm";

export type AlarmId =
  | "anchor-drag"
  | "stale-gps"
  | "stale-data"
  | "data-lost"
  | "house-soc"
  | "starter-voltage"
  | "bilge-float"
  | "awa-range"
  | "aws-high"
  | "tws-high"
  | "aws-lost"
  | "tws-lost"
  | "ais-cpa"
  | "autopilot-overload";

/**
 * Alarms that can fall back to a warning for hours without ending. Each new rise to alarm is news again:
 * it notifies, sounds and needs its own acknowledgement. Their own delay and margin keep this from chattering.
 */
export const REARMS_AFTER_EASING: ReadonlySet<AlarmId> = new Set<AlarmId>(["aws-high", "tws-high"]);

export type ActiveAlarm = {
  id: AlarmId;
  severity: Severity;
  message: string;
  details: Record<string, number | string | boolean | null>;
};

export type Reading = {
  value: unknown;
  receivedAt: number;
  observedAt?: number;
  origin?: "snapshot" | "stream";
  source?: string;
  timestampStatus?: "present" | "missing" | "invalid" | "future";
};

/** Snapshot values age from observation. Stream deltas use local receipt time. */
export function readingTime(reading: Reading): number {
  return reading.origin === "stream" ? reading.receivedAt : reading.observedAt ?? reading.receivedAt;
}

export type AnchorWatch = {
  latitude: number;
  longitude: number;
  rodeOutM: number;
  setAt: string;
};

export type World = {
  now: number;
  readings: Partial<Record<string, Reading>>;
  /** When any Signal K delta was last received. Null before the first one. */
  streamReceivedAt: number | null;
  /** Baseline for data loss before any navigation or electrical reading arrives. */
  firstStreamAt?: number | null;
  anchor: AnchorWatch | null;
  /** Other vessels heard on AIS. Absent or empty is "no AIS data", never "clear water". */
  aisTargets?: readonly AisTarget[];
  /** True once the Signal K client knows which vessel is ours and asked for AIS targets. */
  aisSubscribed?: boolean;
};

export type AnchorStatus = {
  set: boolean;
  latitude: number | null;
  longitude: number | null;
  rodeOut_m: number | null;
  setAt: string | null;
  distance_m: number | null;
  radius_m: number | null;
  depth_m: number | null;
  dragging: boolean;
  gpsFresh: boolean;
};

const SEVERITY_RANK: Record<Severity, number> = { warning: 1, alarm: 2 };

export function severityRank(severity: Severity): number {
  return SEVERITY_RANK[severity];
}

function readingValue(world: World, path: string, maxAgeMs: number): unknown | undefined {
  const reading = world.readings[path];
  if (!reading) return undefined;
  if (world.now - readingTime(reading) > maxAgeMs) return undefined;
  return reading.value;
}

export function latestBoatDataAt(readings: World["readings"]): number | null {
  let latest: number | null = null;
  for (const [path, reading] of Object.entries(readings)) {
    if (!reading) continue;
    if (!path.startsWith("navigation.") && !path.startsWith("electrical.")) continue;
    const at = readingTime(reading);
    if (latest == null || at > latest) latest = at;
  }
  return latest;
}

function ageSeconds(now: number, then: number | null): number | null {
  if (then == null) return null;
  return roundTo((now - then) / 1000, 1);
}

/**
 * Pure alarm evaluation. No sockets, no clock reads, no notifications.
 * The same inputs always produce the same active alarms.
 */
export function evaluate(config: BoatConfig, world: World): ActiveAlarm[] {
  const alarms: ActiveAlarm[] = [];
  const paths = config.signalk.paths;
  const streamMaxMs = config.alarms.stale.streamMaxAgeS * 1000;
  const gpsMaxMs = config.alarms.stale.gpsMaxAgeS * 1000;
  const streamFresh =
    world.streamReceivedAt != null && world.now - world.streamReceivedAt <= streamMaxMs;

  if (config.alarms.stale.enabled) {
    if (!streamFresh) {
      alarms.push({
        id: "stale-data",
        severity: "alarm",
        message: "No Signal K data is arriving.",
        details: { lastMessageAge_s: ageSeconds(world.now, world.streamReceivedAt) },
      });
    } else {
      const position = world.readings[paths.position];
      if (!asPosition(readingValue(world, paths.position, gpsMaxMs))) {
        alarms.push({
          id: "stale-gps",
          severity: "alarm",
          message: "GPS position is missing, invalid or stale.",
          details: {
            lastPositionAge_s: position
              ? ageSeconds(world.now, readingTime(position))
              : null,
          },
        });
      }
    }
  }

  if (config.alarms.dataLost.enabled) {
    const afterMs = config.alarms.dataLost.afterS * 1000;
    const last = latestBoatDataAt(world.readings);
    const clock = last ?? world.firstStreamAt ?? world.streamReceivedAt;
    if (clock != null && world.now - clock > afterMs) {
      alarms.push({
        id: "data-lost",
        severity: "alarm",
        message: `Boat data lost: no navigation or electrical data for ${Math.round((world.now - clock) / 1000)} s.`,
        details: { age_s: ageSeconds(world.now, clock) },
      });
    }
  }

  if (config.alarms.houseBattery.enabled) {
    const ratio = asRatio(readingValue(world, paths.houseSoc, streamMaxMs));
    if (ratio != null && ratio < config.alarms.houseBattery.warnBelow) {
      const severity: Severity =
        ratio < config.alarms.houseBattery.alarmBelow ? "alarm" : "warning";
      const limit =
        severity === "alarm"
          ? config.alarms.houseBattery.alarmBelow
          : config.alarms.houseBattery.warnBelow;
      alarms.push({
        id: "house-soc",
        severity,
        message: `House battery is low: ${formatPercent(ratio)} (${severity} below ${formatPercent(limit)}).`,
        details: {
          stateOfCharge: roundTo(ratio, 3),
          warnBelow: config.alarms.houseBattery.warnBelow,
          alarmBelow: config.alarms.houseBattery.alarmBelow,
        },
      });
    }
  }

  if (config.alarms.starterBattery.enabled) {
    const volts = asNumber(readingValue(world, paths.starterVoltage, streamMaxMs));
    if (volts != null && volts < config.alarms.starterBattery.warnBelowV) {
      const severity: Severity =
        volts < config.alarms.starterBattery.alarmBelowV ? "alarm" : "warning";
      const limit =
        severity === "alarm"
          ? config.alarms.starterBattery.alarmBelowV
          : config.alarms.starterBattery.warnBelowV;
      alarms.push({
        id: "starter-voltage",
        severity,
        message: `Starter battery is low: ${formatVolts(volts)} (${severity} below ${formatVolts(limit)}).`,
        details: {
          voltage_V: roundTo(volts, 2),
          warnBelow_V: config.alarms.starterBattery.warnBelowV,
          alarmBelow_V: config.alarms.starterBattery.alarmBelowV,
        },
      });
    }
  }

  if (config.alarms.bilge.enabled) {
    const raw = readingValue(world, paths.bilgeFloat, streamMaxMs);
    if (raw !== undefined && isSwitchOn(raw)) {
      alarms.push({
        id: "bilge-float",
        severity: "alarm",
        message: "Bilge float switch is on.",
        details: { path: paths.bilgeFloat },
      });
    }
  }

  if (config.alarms.anchorDrag.enabled && world.anchor) {
    const position = asPosition(readingValue(world, paths.position, gpsMaxMs));
    if (position) {
      const depth = asNumber(readingValue(world, paths.depth, streamMaxMs));
      const distance = haversineM(world.anchor, position);
      const radius = watchRadiusM(
        world.anchor.rodeOutM,
        depth,
        config.alarms.anchorDrag.swingToleranceM,
      );
      if (distance > radius) {
        alarms.push({
          id: "anchor-drag",
          severity: "alarm",
          message: `Anchor drag: ${formatMeters(distance)} from the drop, outside the ${formatMeters(radius)} watch circle.`,
          details: {
            distance_m: roundTo(distance, 1),
            radius_m: roundTo(radius, 1),
            rodeOut_m: world.anchor.rodeOutM,
            depth_m: depth == null ? null : roundTo(depth, 1),
            swingTolerance_m: config.alarms.anchorDrag.swingToleranceM,
          },
        });
      }
    }
  }

  return alarms;
}

export type AwaLatch = {
  outsideSince: number | null;
  alarming: boolean;
};

/** Signed degrees in (-180, 180], starboard positive, matching Signal K. */
export function signedAwaDegrees(radians: number): number {
  const degrees = (radians * 180) / Math.PI;
  const wrapped = (((degrees + 180) % 360) + 360) % 360 - 180;
  return wrapped === -180 ? 180 : wrapped;
}

function outsideRange(absDeg: number, config: AwaConfig, alarming: boolean): boolean {
  const inset = alarming ? config.hysteresisDeg : 0;
  return absDeg < config.minDeg + inset || absDeg > config.maxDeg - inset;
}

/**
 * Apparent-wind range. A missing or stale angle does not raise an out-of-range
 * alarm. The delay holds the raise; hysteresis holds the clear.
 */
export function stepAwa(input: {
  config: AwaConfig;
  awaRad: number | null;
  now: number;
  latch: AwaLatch;
}): { latch: AwaLatch; alarm: ActiveAlarm | null } {
  if (!input.config.enabled || input.awaRad == null || !Number.isFinite(input.awaRad)) {
    return { latch: { outsideSince: null, alarming: false }, alarm: null };
  }
  const signed = signedAwaDegrees(input.awaRad);
  const absDeg = Math.abs(signed);
  if (!outsideRange(absDeg, input.config, input.latch.alarming)) {
    return { latch: { outsideSince: null, alarming: false }, alarm: null };
  }
  const since = input.latch.outsideSince ?? input.now;
  const ready = input.latch.alarming || input.now - since >= input.config.delayS * 1000;
  if (!ready) return { latch: { outsideSince: since, alarming: false }, alarm: null };
  const shown = Math.round(signed);
  return {
    latch: { outsideSince: since, alarming: true },
    alarm: {
      id: "awa-range",
      severity: "alarm",
      message: `AWA ${shown}° outside set range ${input.config.minDeg}–${input.config.maxDeg}°.`,
      details: {
        awaDeg: shown,
        minDeg: input.config.minDeg,
        maxDeg: input.config.maxDeg,
      },
    },
  };
}

export function describeAnchor(config: BoatConfig, world: World): AnchorStatus {
  if (!world.anchor) {
    return {
      set: false,
      latitude: null,
      longitude: null,
      rodeOut_m: null,
      setAt: null,
      distance_m: null,
      radius_m: null,
      depth_m: null,
      dragging: false,
      gpsFresh: false,
    };
  }
  const paths = config.signalk.paths;
  const gpsMaxMs = config.alarms.stale.gpsMaxAgeS * 1000;
  const streamMaxMs = config.alarms.stale.streamMaxAgeS * 1000;
  const position = asPosition(readingValue(world, paths.position, gpsMaxMs));
  const gpsFresh = position !== null;
  const depth = asNumber(readingValue(world, paths.depth, streamMaxMs));
  const radius = watchRadiusM(
    world.anchor.rodeOutM,
    depth,
    config.alarms.anchorDrag.swingToleranceM,
  );
  const distance = position ? haversineM(world.anchor, position) : null;
  return {
    set: true,
    latitude: world.anchor.latitude,
    longitude: world.anchor.longitude,
    rodeOut_m: world.anchor.rodeOutM,
    setAt: world.anchor.setAt,
    distance_m: distance == null ? null : roundTo(distance, 1),
    radius_m: roundTo(radius, 1),
    depth_m: depth == null ? null : roundTo(depth, 1),
    dragging: distance != null && distance > radius,
    gpsFresh,
  };
}

/* ------------------------------------------------------------------ */
/* AIS CPA/TCPA                                                        */
/* ------------------------------------------------------------------ */

export const KNOTS_TO_MPS = METERS_PER_NM / 3600;

/** Below this own speed over ground, own course does not change the CPA. */
const OWN_STOPPED_MPS = 0.2 * KNOTS_TO_MPS;

/** AIS navigation states that mean the target is not under way. */
const NOT_UNDER_WAY = new Set(["anchored", "at anchor", "moored", "aground"]);

export function isNotUnderWay(navState: string | undefined): boolean {
  return navState != null && NOT_UNDER_WAY.has(navState.trim().toLowerCase());
}

export type AisCpaLatch = {
  /** When a threat at warning level or worse was first seen without a break. */
  threatSince: number | null;
  /** When an alarm-level threat was first seen without a break. */
  alarmSince: number | null;
  /** Severity currently raised, or null while pending or clear. */
  raised: Severity | null;
  /** The last alarm raised, held while inputs are lost. */
  last: ActiveAlarm | null;
};

export const IDLE_AIS_CPA_LATCH: AisCpaLatch = { threatSince: null, alarmSince: null, raised: null, last: null };

export type OwnShip = { fix: Mover; missing: [] } | { fix: null; missing: string[] };

export type AisThreat = {
  targetId: string;
  label: string;
  mmsi: string | null;
  level: Severity;
  cpaNm: number;
  tcpaMin: number;
  rangeNm: number;
  bearingDeg: number;
  sogKn: number;
};

export type AisSkipReason = "stale" | "slow" | "not-under-way" | "diverging" | "beyond-window" | "clear";

/** Own position, course and speed from fresh readings only. Missing parts are listed, never zeroed. */
export function ownShipFromWorld(config: BoatConfig, world: World): OwnShip {
  const paths = config.signalk.paths;
  const streamMaxMs = config.alarms.stale.streamMaxAgeS * 1000;
  const gpsMaxMs = config.alarms.stale.gpsMaxAgeS * 1000;
  const streamFresh = world.streamReceivedAt != null && world.now - world.streamReceivedAt <= streamMaxMs;
  const position = streamFresh ? asPosition(readingValue(world, paths.position, gpsMaxMs)) : null;
  const sog = streamFresh ? asNumber(readingValue(world, paths.sog, streamMaxMs)) : null;
  const cog = streamFresh ? asNumber(readingValue(world, paths.cog, streamMaxMs)) : null;
  const missing: string[] = [];
  if (!position) missing.push("GPS position");
  if (sog == null || sog < 0) missing.push("SOG");
  // Stopped, the course cannot move the CPA, so a missing COG is not needed.
  const stopped = sog != null && sog >= 0 && sog < OWN_STOPPED_MPS;
  if (cog == null && !stopped) missing.push("COG");
  if (missing.length > 0 || !position || sog == null) return { fix: null, missing };
  return {
    fix: stopped
      ? { ...position, cogRad: 0, sogMps: 0 }
      : { ...position, cogRad: cog as number, sogMps: sog },
    missing: [],
  };
}

function fieldFresh(field: { at: number } | undefined, now: number, maxAgeMs: number): boolean {
  return field != null && now - field.at <= maxAgeMs && now - field.at >= -1000;
}

/** Assess one target. Returns a threat, or why it was not one. */
export function assessAisTarget(input: {
  config: AisAlarmConfig;
  own: Mover;
  target: AisTarget;
  now: number;
  targetMaxAgeMs: number;
  raised: Severity | null;
}): AisThreat | AisSkipReason {
  const { config, own, target, now, targetMaxAgeMs } = input;
  if (!fieldFresh(target.position, now, targetMaxAgeMs) || !fieldFresh(target.cogRad, now, targetMaxAgeMs) ||
      !fieldFresh(target.sogMps, now, targetMaxAgeMs)) return "stale";
  const position = target.position!.value;
  const sogMps = target.sogMps!.value;
  const cogRad = target.cogRad!.value;
  if (sogMps < config.minTargetSogKn * KNOTS_TO_MPS) return "slow";
  if (config.ignoreMooredOrAnchored && isNotUnderWay(target.navState?.value)) return "not-under-way";
  const approach = cpaTcpa(own, { ...position, cogRad, sogMps });
  if (approach.tcpaS == null || approach.tcpaS <= 0) return "diverging";
  if (approach.tcpaS > config.tcpaMin * 60) return "beyond-window";
  const cpaNm = approach.cpaM / METERS_PER_NM;
  const warnLimit = config.warnCpaNm + (input.raised ? config.hysteresisNm : 0);
  const alarmLimit = config.alarmCpaNm + (input.raised === "alarm" ? config.hysteresisNm : 0);
  const level: Severity | null = cpaNm <= alarmLimit ? "alarm" : cpaNm <= warnLimit ? "warning" : null;
  if (!level) return "clear";
  const bearing = ((approach.bearingRad * 180) / Math.PI + 360) % 360;
  return {
    targetId: target.id,
    label: aisLabel(target),
    mmsi: target.mmsi ?? null,
    level,
    cpaNm,
    tcpaMin: approach.tcpaS / 60,
    rangeNm: approach.rangeM / METERS_PER_NM,
    bearingDeg: Math.round(bearing) % 360,
    sogKn: sogMps / KNOTS_TO_MPS,
  };
}

function worse(a: AisThreat, b: AisThreat): number {
  return severityRank(b.level) - severityRank(a.level) || a.cpaNm - b.cpaNm || a.tcpaMin - b.tcpaMin;
}

function threatAlarm(threat: AisThreat, severity: Severity, config: AisAlarmConfig, count: number): ActiveAlarm {
  const bearing = String(threat.bearingDeg).padStart(3, "0");
  return {
    id: "ais-cpa",
    severity,
    message:
      `AIS CPA ${severity}: ${threat.label} CPA ${threat.cpaNm.toFixed(2)} NM in ${threat.tcpaMin.toFixed(1)} min, ` +
      `bearing ${bearing}° at ${threat.rangeNm.toFixed(2)} NM.`,
    details: {
      targetId: threat.targetId,
      target: threat.label,
      mmsi: threat.mmsi,
      cpa_nm: roundTo(threat.cpaNm, 2),
      tcpa_min: roundTo(threat.tcpaMin, 1),
      range_nm: roundTo(threat.rangeNm, 2),
      bearing_deg: threat.bearingDeg,
      targetSog_kn: roundTo(threat.sogKn, 1),
      warnCpaNm: config.warnCpaNm,
      alarmCpaNm: config.alarmCpaNm,
      tcpaWindowMin: config.tcpaMin,
      threats: count,
    },
  };
}

/** Keep the last raised alarm while its inputs are gone, so data loss never reads as "cleared". */
function holdAlarm(last: ActiveAlarm, reason: string): ActiveAlarm {
  const target = typeof last.details.target === "string" ? last.details.target : "target";
  const cpa = typeof last.details.cpa_nm === "number" ? `${last.details.cpa_nm.toFixed(2)} NM` : "unknown";
  return {
    ...last,
    message: `AIS CPA ${last.severity}: ${reason}; cannot re-check. Last: ${target} CPA ${cpa}.`,
    details: { ...last.details, held: true, holdReason: reason },
  };
}

/**
 * Deterministic AIS CPA/TCPA alarm. Pure: no clock reads, no sockets.
 *
 * Only targets with a fresh position, course and speed, moving at least the
 * minimum speed, under way when that filter is on, and approaching with a
 * TCPA inside the window are considered. The delay holds a raise and an
 * escalation; the hysteresis widens the CPA limits for clearing.
 *
 * Missing own position, course or speed never produces a CPA. A raised alarm
 * is held, marked as not re-checked, until the inputs return; nothing raises
 * meanwhile. The same applies when the threatening target's AIS goes stale.
 */
export function evaluateAisCpa(input: {
  config: AisAlarmConfig;
  own: OwnShip;
  targets: readonly AisTarget[];
  now: number;
  targetMaxAgeMs: number;
  latch: AisCpaLatch;
}): { latch: AisCpaLatch; alarm: ActiveAlarm | null; threats: AisThreat[] } {
  const { config, own, latch, now } = input;
  if (!config.enabled) return { latch: IDLE_AIS_CPA_LATCH, alarm: null, threats: [] };
  if (!own.fix) {
    if (latch.raised && latch.last) {
      const reason = `own ${own.missing.join(", ")} unavailable`;
      return { latch: { ...latch, threatSince: null, alarmSince: null }, alarm: holdAlarm(latch.last, reason), threats: [] };
    }
    return { latch: IDLE_AIS_CPA_LATCH, alarm: null, threats: [] };
  }
  const threats: AisThreat[] = [];
  let latchedTargetStale = false;
  const latchedId = typeof latch.last?.details.targetId === "string" ? latch.last.details.targetId : null;
  for (const target of input.targets) {
    const result = assessAisTarget({ config, own: own.fix, target, now, targetMaxAgeMs: input.targetMaxAgeMs, raised: latch.raised });
    if (typeof result === "string") {
      if (result === "stale" && target.id === latchedId) latchedTargetStale = true;
      continue;
    }
    threats.push(result);
  }
  threats.sort(worse);
  const worst = threats[0];
  if (latch.raised && latch.last && latchedTargetStale &&
      (!worst || severityRank(worst.level) < severityRank(latch.raised))) {
    const label = typeof latch.last.details.target === "string" ? latch.last.details.target : "target";
    return { latch: { ...latch }, alarm: holdAlarm(latch.last, `AIS from ${label} lost`), threats };
  }
  if (!worst) return { latch: IDLE_AIS_CPA_LATCH, alarm: null, threats };

  const delayMs = config.delayS * 1000;
  const threatSince = latch.threatSince ?? now;
  const alarmSince = worst.level === "alarm" ? latch.alarmSince ?? now : null;
  const warnReady = latch.raised != null || now - threatSince >= delayMs;
  const alarmReady = worst.level === "alarm" && (latch.raised === "alarm" || (alarmSince != null && now - alarmSince >= delayMs));
  const severity: Severity | null = alarmReady ? "alarm" : warnReady ? "warning" : null;
  if (!severity) return { latch: { threatSince, alarmSince, raised: null, last: null }, alarm: null, threats };
  const alarm = threatAlarm(worst, severity, config, threats.length);
  return { latch: { threatSince, alarmSince, raised: severity, last: alarm }, alarm, threats };
}
