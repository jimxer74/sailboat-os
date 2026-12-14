/**
 * Per-path rules: kind, SI unit, plausible range, stale limit and expected update interval.
 *
 * The stale limits default to what the code already used before this package existed: 15 s for the
 * position (boat file alarms.stale.gpsMaxAgeS), 20 s for every other stream (alarms.stale.streamMaxAgeS),
 * 2 minutes for the autopilot state and the solar chargers, and 10 minutes for the barometer.
 * Ranges are physical plausibility limits, not alarm thresholds. Directions (heading, COG, TWD) accept
 * -π..2π because some sources publish signed angles; the display normalises them to 0..360°.
 */
export type ValueKind = "number" | "position" | "text" | "object" | "any";

export type SiUnit = "rad" | "m/s" | "m" | "Pa" | "K" | "V" | "A" | "W" | "ratio" | "position" | "text" | "object" | "unknown";

export type PathRule = {
  /** Signal K path. "*" matches exactly one segment. */
  path: string;
  label: string;
  kind: ValueKind;
  unit: SiUnit;
  /** Plausible range in the SI unit. For "object" it applies to every numeric field. */
  min?: number;
  max?: number;
  /** No update for longer than this makes the reading stale. */
  staleAfterMs: number;
  /** How often a healthy source normally updates, for display and diagnosis. */
  expectedIntervalMs: number;
};

export type StaleLimits = { gpsMaxAgeS?: number; streamMaxAgeS?: number };

export const DEFAULT_GPS_MAX_AGE_S = 15;
export const DEFAULT_STREAM_MAX_AGE_S = 20;
/** The same two limits in milliseconds, for code that compares ages in ms. */
export const GPS_STALE_MS = DEFAULT_GPS_MAX_AGE_S * 1000;
export const STREAM_STALE_MS = DEFAULT_STREAM_MAX_AGE_S * 1000;
/** An AIS target not heard from for this long is shown as stale (never as clear water). */
export const DEFAULT_AIS_STALE_S = 3 * 60;
/** An AIS target not heard from for this long is dropped from the lists. */
export const DEFAULT_AIS_DROP_S = 10 * 60;
/** Barometric pressure changes slowly, so it may be up to ten minutes old. */
export const PRESSURE_STALE_MS = 10 * 60 * 1000;
export const AUTOPILOT_STATE_STALE_MS = 2 * 60 * 1000;
export const SOLAR_STALE_MS = 2 * 60 * 1000;
export const DEFAULT_ESTIMATED_SOURCES: readonly string[] = ["derived-data"];
export const DEFAULT_CLOCK_TOLERANCE_MS = 5_000;

const PI = Math.PI;
const TWO_PI = 2 * Math.PI;

/** The shared rule table. Pass the boat file's alarms.stale limits so every service agrees. */
export function defaultRules(limits: StaleLimits = {}): PathRule[] {
  const gps = (limits.gpsMaxAgeS ?? DEFAULT_GPS_MAX_AGE_S) * 1000;
  const stream = (limits.streamMaxAgeS ?? DEFAULT_STREAM_MAX_AGE_S) * 1000;
  const n = (path: string, label: string, unit: SiUnit, min: number, max: number, staleAfterMs = stream, expectedIntervalMs = 1000): PathRule =>
    ({ path, label, kind: "number", unit, min, max, staleAfterMs, expectedIntervalMs });
  return [
    { path: "navigation.position", label: "Position", kind: "position", unit: "position", staleAfterMs: gps, expectedIntervalMs: 1000 },
    n("navigation.courseOverGroundTrue", "COG", "rad", -PI, TWO_PI),
    n("navigation.speedOverGround", "SOG", "m/s", 0, 30),
    n("navigation.headingTrue", "Heading true", "rad", -PI, TWO_PI),
    n("navigation.headingMagnetic", "Heading magnetic", "rad", -PI, TWO_PI),
    n("navigation.speedThroughWater", "Speed through water", "m/s", 0, 25),
    { path: "navigation.attitude", label: "Attitude (heel is roll)", kind: "object", unit: "object", min: -PI, max: PI, staleAfterMs: stream, expectedIntervalMs: 1000 },
    n("environment.depth.belowTransducer", "Depth below transducer", "m", 0, 11000),
    n("environment.depth.belowSurface", "Depth below surface", "m", 0, 11000),
    n("environment.depth.belowKeel", "Depth below keel", "m", -5, 11000),
    n("environment.wind.angleApparent", "AWA", "rad", -PI, PI),
    n("environment.wind.speedApparent", "AWS", "m/s", 0, 75),
    n("environment.wind.angleTrueWater", "TWA (water)", "rad", -PI, PI),
    n("environment.wind.angleTrueGround", "TWA (ground)", "rad", -PI, PI),
    n("environment.wind.speedTrue", "TWS", "m/s", 0, 75),
    n("environment.wind.directionTrue", "TWD", "rad", -PI, TWO_PI),
    n("environment.outside.pressure", "Barometric pressure", "Pa", 87_000, 108_500, PRESSURE_STALE_MS, 60_000),
    n("environment.outside.temperature", "Outside temperature", "K", 223, 343, PRESSURE_STALE_MS, 60_000),
    n("environment.water.temperature", "Water temperature", "K", 271, 313, PRESSURE_STALE_MS, 10_000),
    n("steering.rudderAngle", "Rudder angle", "rad", -PI / 2, PI / 2),
    { path: "steering.autopilot.state", label: "Autopilot state", kind: "text", unit: "text", staleAfterMs: AUTOPILOT_STATE_STALE_MS, expectedIntervalMs: 1000 },
    n("electrical.batteries.*.voltage", "Battery voltage", "V", 0, 70),
    n("electrical.batteries.*.current", "Battery current", "A", -2000, 2000),
    n("electrical.batteries.*.capacity.stateOfCharge", "State of charge", "ratio", 0, 1),
    n("electrical.dcload.autopilot.current", "Autopilot current", "A", -5, 100),
    n("electrical.solar.*.panelPower", "Solar panel power", "W", 0, 5000, SOLAR_STALE_MS, 5000),
    { path: "sensors.bilge.float", label: "Bilge float switch", kind: "text", unit: "text", staleAfterMs: stream, expectedIntervalMs: 1000 },
  ];
}

/** True when the path matches the pattern, where "*" matches exactly one segment. */
export function matchesPattern(pattern: string, path: string): boolean {
  if (!pattern.includes("*")) return pattern === path;
  const a = pattern.split(".");
  const b = path.split(".");
  if (a.length !== b.length) return false;
  return a.every((part, i) => part === "*" || part === b[i]);
}

/** The rule for a path: an exact match first, then the first wildcard match. */
export function ruleFor(path: string, rules: readonly PathRule[]): PathRule | undefined {
  return rules.find((rule) => rule.path === path) ?? rules.find((rule) => rule.path.includes("*") && matchesPattern(rule.path, path));
}

/** A rule for a path the table does not know: any value, the stream stale limit. */
export function fallbackRule(path: string, limits: StaleLimits = {}): PathRule {
  return {
    path,
    label: path,
    kind: "any",
    unit: "unknown",
    staleAfterMs: (limits.streamMaxAgeS ?? DEFAULT_STREAM_MAX_AGE_S) * 1000,
    expectedIntervalMs: 1000,
  };
}
