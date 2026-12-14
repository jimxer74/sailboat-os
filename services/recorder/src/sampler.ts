import type { PathKind, PathRule, RecorderConfig } from "./config.js";

/** Explicit quality for every stored row. Missing is never stored as 0. */
export const QUALITIES = ["valid", "estimated", "stale", "missing", "invalid"] as const;
export type Quality = (typeof QUALITIES)[number];
export const qualityCode = (quality: Quality): number => QUALITIES.indexOf(quality);
export const qualityName = (code: number): Quality => QUALITIES[code] ?? "invalid";

/** "No data" states. While a path is in one of these a gap is open for it. */
export const isGapQuality = (quality: Quality): boolean => quality === "stale" || quality === "missing" || quality === "invalid";
export const hasValue = (quality: Quality): boolean => quality === "valid" || quality === "estimated";

/** The latest delta for one path as the recorder received it. */
export type LiveReading = {
  value: unknown;
  source?: string;
  /** Signal K timestamp, ms. Null when absent or unparseable. */
  observedAt: number | null;
  /** When the recorder received it, ms. */
  receivedAt: number;
};

export type SampleRow = {
  path: string;
  t: number;
  quality: Quality;
  /** The raw value for valid, estimated and invalid rows. Null for stale and missing. */
  value: unknown;
  observedAt: number | null;
  receivedAt: number | null;
  source: string | null;
};

export type GapOp =
  | { op: "open"; key: string; path: string | null; start: number; reason: string }
  | { op: "close"; key: string; end: number };

export type StepResult = { rows: SampleRow[]; gaps: GapOp[] };

export type PathState = {
  path: string;
  quality: Quality;
  /** Time of the last stored row. */
  t: number;
  value: unknown;
  receivedAt: number | null;
  source: string | null;
  gapSince: number | null;
};

export type SamplerOptions = { estimatedSources: readonly string[]; clockToleranceMs: number };

export function optionsFrom(config: RecorderConfig): SamplerOptions {
  return { estimatedSources: config.estimatedSources, clockToleranceMs: config.clockToleranceS * 1000 };
}

/** True when the path matches the pattern, where "*" matches exactly one segment. */
export function matchesPattern(pattern: string, path: string): boolean {
  if (!pattern.includes("*")) return pattern === path;
  const a = pattern.split(".");
  const b = path.split(".");
  if (a.length !== b.length) return false;
  return a.every((part, i) => part === "*" || part === b[i]);
}

export function patternRegex(patterns: readonly string[]): (path: string) => boolean {
  return (path) => patterns.length === 0 || patterns.some((pattern) => matchesPattern(pattern, path));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function validValue(kind: PathKind, value: unknown): boolean {
  switch (kind) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "position": {
      if (!isPlainObject(value)) return false;
      const { latitude, longitude } = value as { latitude?: unknown; longitude?: unknown };
      return typeof latitude === "number" && typeof longitude === "number" && Number.isFinite(latitude) && Number.isFinite(longitude)
        && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
    }
    case "text":
      return typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
    case "object":
      return isPlainObject(value) && Object.values(value).some((field) => typeof field === "number" && Number.isFinite(field));
  }
}

export function isEstimatedSource(source: string | undefined, estimated: readonly string[]): boolean {
  if (!source) return false;
  return estimated.some((prefix) => source === prefix || source.startsWith(prefix + "."));
}

/** Quality of the latest reading at time now. */
export function classify(reading: LiveReading | undefined, rule: PathRule, now: number, options: SamplerOptions): Quality {
  if (!reading || reading.value == null) return "missing";
  if (now - reading.receivedAt > rule.staleAfterS * 1000) return "stale";
  if (!validValue(rule.kind, reading.value)) return "invalid";
  if (reading.observedAt != null && reading.observedAt - now > options.clockToleranceMs) return "invalid";
  return isEstimatedSource(reading.source, options.estimatedSources) ? "estimated" : "valid";
}

const EARTH_M = 6_371_008.8;
export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** True when the value moved by at least the deadband. A deadband of 0 counts every new value. */
export function movedBeyond(kind: PathKind, deadband: number, before: unknown, after: unknown): boolean {
  if (deadband <= 0) return true;
  switch (kind) {
    case "number":
      return Math.abs((after as number) - (before as number)) >= deadband;
    case "position":
      return distanceM(before as { latitude: number; longitude: number }, after as { latitude: number; longitude: number }) >= deadband;
    case "text":
      return before !== after;
    case "object": {
      const a = before as Record<string, unknown>;
      const b = after as Record<string, unknown>;
      const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
      for (const key of keys) {
        const x = a?.[key];
        const y = b?.[key];
        if (typeof x === "number" && typeof y === "number") {
          if (Math.abs(x - y) >= deadband) return true;
        } else if (x !== y) {
          return true;
        }
      }
      return false;
    }
  }
}

export const GLOBAL_GAP_KEY = "*";

/**
 * Decides what to store. A pure state machine: given the clock and the latest readings it returns
 * rows and gap changes. It has no I/O, so tests drive it with a fake clock.
 *
 * - A change of quality is always stored, and opens or closes a gap.
 * - A good value is stored when there is a new delta, the interval has passed, and it moved past the
 *   deadband, or the heartbeat is due, or the source changed.
 * - While a path stays stale, missing or invalid nothing more is stored. The open gap says so.
 */
export class Sampler {
  private readonly states = new Map<string, PathState>();
  private readonly ruleFor = new Map<string, PathRule>();
  private connected: boolean | null = null;

  constructor(private readonly rules: readonly PathRule[], private readonly options: SamplerOptions) {}

  /** Concrete paths being tracked: exact rules, plus wildcard matches seen in the readings. */
  private concrete(readings: ReadonlyMap<string, LiveReading>): Array<[string, PathRule]> {
    const out: Array<[string, PathRule]> = [];
    for (const rule of this.rules) {
      if (!rule.path.includes("*")) out.push([rule.path, rule]);
    }
    for (const path of readings.keys()) {
      if (this.ruleFor.has(path)) continue;
      const rule = this.rules.find((candidate) => candidate.path.includes("*") && matchesPattern(candidate.path, path));
      if (rule) this.ruleFor.set(path, rule);
    }
    for (const [path, rule] of this.ruleFor) out.push([path, rule]);
    return out;
  }

  step(now: number, readings: ReadonlyMap<string, LiveReading>, connected: boolean): StepResult {
    const rows: SampleRow[] = [];
    const gaps: GapOp[] = [];
    if (connected !== this.connected) {
      if (!connected) gaps.push({ op: "open", key: GLOBAL_GAP_KEY, path: null, start: now, reason: "signalk-disconnected" });
      else if (this.connected === false) gaps.push({ op: "close", key: GLOBAL_GAP_KEY, end: now });
      this.connected = connected;
    }
    for (const [path, rule] of this.concrete(readings)) {
      const reading = readings.get(path);
      const quality = classify(reading, rule, now, this.options);
      const state = this.states.get(path);
      const row = (): SampleRow => ({
        path,
        t: now,
        quality,
        value: quality === "stale" || quality === "missing" ? null : reading?.value ?? null,
        observedAt: reading?.observedAt ?? null,
        receivedAt: reading?.receivedAt ?? null,
        source: reading?.source ?? null,
      });
      if (!state || state.quality !== quality) {
        const next = row();
        rows.push(next);
        let gapSince = state?.gapSince ?? null;
        if (state && isGapQuality(state.quality)) {
          gaps.push({ op: "close", key: path, end: now });
          gapSince = null;
        }
        if (isGapQuality(quality)) {
          gaps.push({ op: "open", key: path, path, start: now, reason: quality });
          gapSince = now;
        }
        this.states.set(path, { path, quality, t: now, value: next.value, receivedAt: next.receivedAt, source: next.source, gapSince });
        continue;
      }
      if (!hasValue(quality) || !reading) continue;
      const fresh = reading.receivedAt > (state.receivedAt ?? -Infinity);
      const elapsed = now - state.t;
      if (!fresh || elapsed < rule.intervalS * 1000) continue;
      const due = elapsed >= rule.heartbeatS * 1000
        || (reading.source ?? null) !== state.source
        || movedBeyond(rule.kind, rule.deadband, state.value, reading.value);
      if (!due) continue;
      const next = row();
      rows.push(next);
      this.states.set(path, { ...state, t: now, value: next.value, receivedAt: next.receivedAt, source: next.source });
    }
    return { rows, gaps };
  }

  /** Close every open gap, used on a clean stop. */
  closeAll(now: number): GapOp[] {
    const out: GapOp[] = [];
    for (const state of this.states.values()) {
      if (isGapQuality(state.quality)) out.push({ op: "close", key: state.path, end: now });
    }
    if (this.connected === false) out.push({ op: "close", key: GLOBAL_GAP_KEY, end: now });
    return out;
  }

  snapshot(): PathState[] {
    return [...this.states.values()].sort((a, b) => a.path.localeCompare(b.path));
  }
}
