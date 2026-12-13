import type { BoatConfig } from "@sailboat/boat-config";
import type { AwaConfig } from "./awa-config.js";
import { haversineM, watchRadiusM } from "./geo.js";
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
  | "awa-range";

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
