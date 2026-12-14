import {
  classify as classifyReading,
  defaultRules,
  isEstimatedSource,
  matchesPattern,
  QUALITIES,
  ruleFor,
  valueProblem,
  type Quality,
} from "@sailboat/data-quality";
import type { PathKind, PathRule, RecorderConfig } from "./config.js";

// Explicit quality for every stored row, from the shared data-quality model. Missing is never stored as 0.
export { isEstimatedSource, matchesPattern, QUALITIES, type Quality };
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

export function patternRegex(patterns: readonly string[]): (path: string) => boolean {
  return (path) => patterns.length === 0 || patterns.some((pattern) => matchesPattern(pattern, path));
}

/** True when the value suits the kind. Plausible ranges are checked by classify, from the shared rules. */
export function validValue(kind: PathKind, value: unknown): boolean {
  return valueProblem(kind, value) === null;
}

/** Plausible ranges come from the shared rule table. Stale limits come from the recorder rule. */
const SHARED_RULES = defaultRules();

/** Quality of the latest reading at time now, by the shared classify: missing, stale, invalid, estimated, valid. */
export function classify(reading: LiveReading | undefined, rule: PathRule, now: number, options: SamplerOptions): Quality {
  const shared = ruleFor(rule.path, SHARED_RULES);
  return classifyReading(rule.path, reading, now, {
    rule: { kind: rule.kind, min: shared?.min, max: shared?.max, staleAfterMs: rule.staleAfterS * 1000 },
    estimatedSources: options.estimatedSources,
    clockToleranceMs: options.clockToleranceMs,
    ageFrom: "received",
  }).quality;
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
