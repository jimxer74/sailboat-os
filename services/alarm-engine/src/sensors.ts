import type { BoatConfig } from "@sailboat/boat-config";
import { readingTime, type World } from "./engine.js";
import { asNumber, asPosition, asRatio } from "./values.js";

export function maxReadingAgeMs(config: BoatConfig, path: string): number {
  const { gpsMaxAgeS, streamMaxAgeS } = config.alarms.stale;
  return 1000 * (path === config.signalk.paths.position ? gpsMaxAgeS : streamMaxAgeS);
}

function valueStatus(alias: string, value: unknown) {
  if (value == null) return "missing";
  if (alias === "position") return asPosition(value) ? "valid" : "invalid";
  if (alias === "houseSoc") return asRatio(value) == null ? "invalid" : "valid";
  if (alias === "bilgeFloat") {
    if (typeof value === "boolean" || value === 0 || value === 1) return "valid";
    return typeof value === "string" && /^(on|off|high|low|true|false|triggered|0|1)$/i.test(value.trim())
      ? "valid" : "invalid";
  }
  return asNumber(value) == null ? "invalid" : "valid";
}

/** Report timing and value quality independently. Never return the sensor payload. */
export function sensorDiagnostics(config: BoatConfig, readings: World["readings"], now: number) {
  return Object.entries(config.signalk.paths).map(([alias, path]) => {
    const reading = readings[path];
    const maxAgeMs = maxReadingAgeMs(config, path);
    const ageMs = reading ? now - readingTime(reading) : null;
    const observedAt = reading?.observedAt ?? null;
    return {
      alias, path, maxAgeMs, ageMs,
      freshness: ageMs == null ? "missing" : ageMs < 0 ? "clock-error" : ageMs > maxAgeMs ? "stale" : "fresh",
      valueStatus: valueStatus(alias, reading?.value),
      origin: reading?.origin ?? null,
      source: reading?.source ?? null,
      timestampStatus: reading?.timestampStatus ?? "missing",
      receivedAt: reading?.receivedAt ?? null,
      observedAt,
      clockDifferenceMs: reading && observedAt != null ? reading.receivedAt - observedAt : null,
    };
  });
}
