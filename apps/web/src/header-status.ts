import { metersPerSecondToKnots, radiansToDegrees, trueWindFromApparent, wrapDegrees } from "./units";

/** Same 15 second limit the wind dial and layout bindings use. */
export const HEADER_STALE_MS = 15_000;

export type Stamp = { value: unknown; at: number };

export type SpeedUnit = "kn" | "m/s";

export function readNumber(reading: Stamp | undefined, now: number, staleAfterMs = HEADER_STALE_MS): number | null {
  if (!reading || typeof reading.value !== "number" || !Number.isFinite(reading.value)) return null;
  if (now - reading.at > staleAfterMs) return null;
  return reading.value;
}

export function formatAxis(degrees: number, positive: string, negative: string): string {
  const hemisphere = degrees < 0 ? negative : positive;
  const absolute = Math.abs(degrees);
  let whole = Math.floor(absolute + 1e-9);
  let minutes = Math.round((absolute - whole) * 60 * 10) / 10;
  if (minutes >= 60) {
    whole += 1;
    minutes = 0;
  }
  return `${whole}°${minutes.toFixed(1)}'${hemisphere}`;
}

/** Compact lat/lon, for example 38°57.1'N 20°45.3'E. Degrees are decimal degrees. */
export function formatPosition(latitude: number, longitude: number): string {
  return `${formatAxis(latitude, "N", "S")} ${formatAxis(longitude, "E", "W")}`;
}

export function headerPosition(
  reading: Stamp | undefined,
  now: number,
  staleAfterMs = HEADER_STALE_MS,
): { text: string; stale: boolean } {
  if (!reading || now - reading.at > staleAfterMs) return { text: "--", stale: true };
  const value = reading.value;
  if (!value || typeof value !== "object") return { text: "--", stale: true };
  const position = value as { latitude?: unknown; longitude?: unknown };
  if (typeof position.latitude !== "number" || typeof position.longitude !== "number") return { text: "--", stale: true };
  if (!Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) return { text: "--", stale: true };
  return { text: formatPosition(position.latitude, position.longitude), stale: false };
}

export function formatHousePercent(value: number | null): { text: string; stale: boolean } {
  if (value == null) return { text: "--", stale: true };
  const ratio = value > 1 ? value / 100 : value;
  return { text: `${Math.round(ratio * 100)}%`, stale: false };
}

export function formatVolts(value: number | null): { text: string; stale: boolean } {
  if (value == null) return { text: "--", stale: true };
  return { text: `${value.toFixed(1)}V`, stale: false };
}

export function headerAlarms(alarms: { severity: string }[]): { count: number; severity: "none" | "warning" | "alarm" } {
  let severity: "none" | "warning" | "alarm" = "none";
  for (const alarm of alarms) {
    if (alarm.severity === "alarm") severity = "alarm";
    else if (alarm.severity === "warning" && severity !== "alarm") severity = "warning";
  }
  return { count: alarms.length, severity };
}

export type HeaderWind = {
  source: "true" | "apparent";
  computed: boolean;
  speedLabel: "TWS" | "AWS";
  angleLabel: "TWA" | "AWA";
  speed: string;
  angle: string;
  staleSpeed: boolean;
  staleAngle: boolean;
};

export type WindInput = {
  now: number;
  staleAfterMs?: number;
  speedUnit: SpeedUnit;
  awa?: Stamp;
  aws?: Stamp;
  twaWater?: Stamp;
  twaGround?: Stamp;
  tws?: Stamp;
  stw?: Stamp;
};

/**
 * True wind when a published pair or the same computed true wind as the dial
 * is fresh. Otherwise apparent wind. A stale true-wind sample does not block
 * a fresh apparent pair.
 */
export function chooseHeaderWind(input: WindInput): HeaderWind {
  const limit = input.staleAfterMs ?? HEADER_STALE_MS;
  const fresh = (reading: Stamp | undefined) => readNumber(reading, input.now, limit);
  const water = fresh(input.twaWater);
  const ground = fresh(input.twaGround);
  const publishedSpeed = fresh(input.tws);
  const awa = fresh(input.awa);
  const aws = fresh(input.aws);
  const stw = fresh(input.stw);

  if (water != null && publishedSpeed != null) return trueWind(water, publishedSpeed, input.speedUnit, false);
  if (ground != null && publishedSpeed != null) return trueWind(ground, publishedSpeed, input.speedUnit, false);
  if (awa != null && aws != null && stw != null) {
    const derived = trueWindFromApparent(awa, aws, stw);
    return trueWind(derived.twaRad, derived.twsMps, input.speedUnit, true);
  }
  return {
    source: "apparent",
    computed: false,
    speedLabel: "AWS",
    angleLabel: "AWA",
    speed: formatSpeed(aws, input.speedUnit),
    angle: formatSignedAngle(awa),
    staleSpeed: aws == null,
    staleAngle: awa == null,
  };
}

export function formatCourse(radians: number | null): { text: string; stale: boolean } {
  if (radians == null) return { text: "--", stale: true };
  let degrees = Math.round(radiansToDegrees(radians) % 360);
  if (degrees < 0) degrees += 360;
  return { text: `${degrees}°`, stale: false };
}

function trueWind(angleRad: number, speedMps: number, unit: SpeedUnit, computed: boolean): HeaderWind {
  return {
    source: "true",
    computed,
    speedLabel: "TWS",
    angleLabel: "TWA",
    speed: formatSpeed(speedMps, unit),
    angle: formatSignedAngle(angleRad),
    staleSpeed: false,
    staleAngle: false,
  };
}

function formatSpeed(metersPerSecond: number | null, unit: SpeedUnit): string {
  if (metersPerSecond == null) return "--";
  const value = unit === "kn" ? metersPerSecondToKnots(metersPerSecond) : metersPerSecond;
  return unit === "kn" ? `${value.toFixed(1)}kn` : `${value.toFixed(1)}m/s`;
}

function formatSignedAngle(radians: number | null): string {
  if (radians == null) return "--";
  const degrees = Math.round(wrapDegrees(radiansToDegrees(radians)));
  if (degrees > 0) return `+${degrees}°`;
  return `${degrees}°`;
}
