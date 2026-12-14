import type { Envelope, Quality, QualityReason } from "./quality.js";
import { DEFAULT_CLOCK_TOLERANCE_MS, DEFAULT_ESTIMATED_SOURCES, type ValueKind } from "./rules.js";

/** A reading as a process received it. Absent means nothing was received. */
export type RawReading = {
  value: unknown;
  observedAt?: number | null;
  receivedAt?: number | null;
  source?: string | null;
};

export type ClassifyRule = { kind?: ValueKind | "any"; min?: number; max?: number; staleAfterMs: number };

export type ClassifyOptions = {
  rule: ClassifyRule;
  /** Source labels whose values are estimates. Prefix match on dot boundaries. */
  estimatedSources?: readonly string[];
  /** An observation time further than this ahead of now is invalid. */
  clockToleranceMs?: number;
  /**
   * Which time staleness is measured from. "received" (the default) suits live streams, where the
   * sender's clock may be wrong. "observed" suits snapshots and replays. Either falls back to the
   * other when it is absent.
   */
  ageFrom?: "received" | "observed";
  /**
   * Which check comes first once a reading has a value. "stale-first" (the default) lets a stopped
   * feed always read as stale. "invalid-first" checks the value, range and clock before age, for
   * consumers that must never call a bad value merely old.
   */
  order?: "stale-first" | "invalid-first";
  /**
   * A reading with no usable time is missing (and one with a non-finite time is invalid) instead of
   * being judged on its value alone. For consumers that need every sample timestamped.
   */
  requireTime?: boolean;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function inRange(value: number, min?: number, max?: number): boolean {
  return (min == null || value >= min) && (max == null || value <= max);
}

/** Null when the value suits the kind and range, otherwise the reason it does not. */
export function valueProblem(kind: ValueKind | "any", value: unknown, min?: number, max?: number): QualityReason | null {
  switch (kind) {
    case "number":
      if (typeof value !== "number") return "wrong-type";
      if (!Number.isFinite(value)) return "not-finite";
      return inRange(value, min, max) ? null : "out-of-range";
    case "position": {
      if (!isPlainObject(value)) return "wrong-type";
      const { latitude, longitude } = value as { latitude?: unknown; longitude?: unknown };
      if (typeof latitude !== "number" || typeof longitude !== "number") return "wrong-type";
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return "not-finite";
      return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180 ? null : "out-of-range";
    }
    case "text":
      if (typeof value === "string" || typeof value === "boolean") return null;
      if (typeof value === "number") return Number.isFinite(value) ? null : "not-finite";
      return "wrong-type";
    case "object": {
      if (!isPlainObject(value)) return "wrong-type";
      const numbers = Object.values(value).filter((field): field is number => typeof field === "number");
      if (numbers.length === 0) return "wrong-type";
      if (numbers.some((field) => !Number.isFinite(field))) return "not-finite";
      return numbers.every((field) => inRange(field, min, max)) ? null : "out-of-range";
    }
    case "any":
      if (typeof value === "number" && !Number.isFinite(value)) return "not-finite";
      return null;
  }
}

export function isEstimatedSource(source: string | null | undefined, estimated: readonly string[] = DEFAULT_ESTIMATED_SOURCES): boolean {
  if (!source) return false;
  return estimated.some((prefix) => source === prefix || source.startsWith(prefix + "."));
}

/** The time staleness is measured from, or null when the reading has no usable time. */
export function ageReference(reading: RawReading, ageFrom: "received" | "observed" = "received"): number | null {
  const received = typeof reading.receivedAt === "number" && Number.isFinite(reading.receivedAt) ? reading.receivedAt : null;
  const observed = typeof reading.observedAt === "number" && Number.isFinite(reading.observedAt) ? reading.observedAt : null;
  return ageFrom === "observed" ? observed ?? received : received ?? observed;
}

/**
 * Classify one reading at time now.
 *
 * Order: missing (nothing, or no value), then stale (too old), then invalid (wrong kind, not
 * finite, out of range, or an observation time beyond the clock tolerance), then estimated (a
 * calculating source), then valid. An old reading is stale even when its value is also bad, so a
 * stopped feed always reads as stale. options.order "invalid-first" swaps the stale and invalid
 * checks, and options.requireTime makes a missing observation time a missing reading.
 */
export function classify(path: string, reading: RawReading | null | undefined, now: number, options: ClassifyOptions): Envelope {
  const observedAt = reading && typeof reading.observedAt === "number" && Number.isFinite(reading.observedAt) ? reading.observedAt : null;
  const receivedAt = reading && typeof reading.receivedAt === "number" && Number.isFinite(reading.receivedAt) ? reading.receivedAt : null;
  const source = reading?.source ?? null;
  const base = { path, observedAt, receivedAt, source };
  const out = (quality: Quality, reason: QualityReason, value: unknown, ageMs: number | null): Envelope => ({ ...base, value: value ?? null, quality, reason, ageMs });
  if (!reading) return out("missing", "no-reading", null, null);
  const reference = ageReference(reading, options.ageFrom);
  const ageMs = reference == null ? null : now - reference;
  if (reading.value == null) return out("missing", "no-value", null, ageMs);
  if (options.requireTime && reference == null) {
    return reading.observedAt != null || reading.receivedAt != null ? out("invalid", "not-finite", reading.value, null) : out("missing", "no-timestamp", null, null);
  }
  const tooOld = ageMs != null && ageMs > options.rule.staleAfterMs;
  const stale = () => out("stale", "too-old", null, ageMs);
  if (tooOld && options.order !== "invalid-first") return stale();
  const problem = valueProblem(options.rule.kind ?? "any", reading.value, options.rule.min, options.rule.max);
  if (problem) return out("invalid", problem, reading.value, ageMs);
  const tolerance = options.clockToleranceMs ?? DEFAULT_CLOCK_TOLERANCE_MS;
  if (observedAt != null && observedAt - now > tolerance) return out("invalid", "future-timestamp", reading.value, ageMs);
  if (tooOld) return stale();
  if (isEstimatedSource(source, options.estimatedSources)) return out("estimated", "estimated-source", reading.value, ageMs);
  return out("valid", "ok", reading.value, ageMs);
}
