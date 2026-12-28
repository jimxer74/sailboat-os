import { screenPassages, type Exposure, type Reading, type SyntheticLimit } from "./experiments/mvp-005a/screen";

/**
 * Adapter between planned routes and the MVP-005A margin engine. Observe and advise only:
 * nothing here feeds routing, option ranking or alarms.
 */

/**
 * No verified wind, gust or wave limit is recorded for the HR38, so every margin reads unknown.
 * The planner's maximum wind and wave settings are trip limits, not vessel capability, and must
 * not be used here. The engine only accepts reviewed fixture limits; real limits need their own
 * reviewed contract.
 */
export const vesselLimits: readonly unknown[] = [];

export const metrics = ["sustained", "gust", "hs"] as const;
export type Metric = (typeof metrics)[number];
export type ExposureLeg = { start: number; end: number; wind: number; wave: number };
/** Highest sampled value for the hour ending at `end` (epoch ms). */
export type GustHour = { end: number; kn: number };
export type Margin = {
  metric: Metric;
  status: "exceeded" | "at-limit" | "positive" | "unknown";
  /** False when any part of the passage lacks supported evidence, even if a breach is known. */
  complete: boolean;
  /** Smallest sampled margin. Present only when a usable limit exists. */
  margin?: number;
  /** Highest usable sampled exposure. Never defaults to zero. */
  peak?: number;
  limit?: number;
  reason?: string;
};

const contract = {
  sustained: { unit: "kn", frame: "true-wind-10m-sustained", max: 200 },
  gust: { unit: "kn", frame: "true-wind-10m-preceding-hour-max", max: 200 },
  hs: { unit: "m", frame: "significant-wave-height", max: 40 },
} as const;
const maxIntervals = 64, maxMinutes = 48 * 60;

const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160;
const usable = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;

/** Limits are checked one by one so a malformed record cannot hide a breach of another limit. */
function checkLimits(input: unknown) {
  const accepted = new Map<Metric, SyntheticLimit>();
  const rejected = new Set<Metric>();
  if (!Array.isArray(input)) return { accepted, rejected };
  const seen = new Set<Metric>();
  for (const value of input) {
    const limit = value as SyntheticLimit | null | undefined;
    if (!limit || typeof limit !== "object" || !metrics.includes(limit.metric)) continue;
    const { metric } = limit;
    const { unit, frame, max } = contract[metric];
    const valid = usable(limit.upper, max) && limit.upper > 0 && limit.unit === unit && limit.frame === frame &&
      text(limit.source) && limit.review === "synthetic-reviewed" && limit.applicability === "fixture-only";
    if (valid && !seen.has(metric)) accepted.set(metric, limit);
    else {
      // Conflicting records for one metric leave no trustworthy limit.
      accepted.delete(metric);
      rejected.add(metric);
    }
    seen.add(metric);
  }
  return { accepted, rejected };
}

const reading = (metric: Metric, value: unknown, quality: "supported" | "partial"): Reading | undefined =>
  usable(value, contract[metric].max)
    ? { value, unit: contract[metric].unit, frame: contract[metric].frame, quality } : undefined;

const evidence = { source: "planned route forecast samples", revision: "current calculation", coverage: "supported" } as const;

/** Wind and wave maxima per leg, on a contiguous minute clock starting at departure. */
function legIntervals(legs: readonly ExposureLeg[]) {
  const intervals: Exposure[] = [];
  let contiguous = legs.length > 0;
  let cursor = 0;
  const departure = legs[0]?.start;
  let previousEnd = departure;
  for (const leg of legs) {
    const sound = !!leg && Number.isFinite(leg.start) && Number.isFinite(leg.end) && leg.end >= leg.start &&
      Math.abs(leg.start - previousEnd!) < 1e-6;
    if (!sound) contiguous = false;
    if (Number.isFinite(leg?.end)) previousEnd = leg.end;
    // A leg shorter than a minute, or with unusable times, still keeps its samples.
    const target = sound ? Math.round((leg.end - departure!) * 60) : cursor + 1;
    const end = Math.max(cursor + 1, target);
    while (cursor < end) {
      const next = Math.min(end, cursor + maxMinutes);
      intervals.push({ ...evidence, startMinute: cursor, endMinute: next,
        sustained: reading("sustained", leg?.wind, "supported"), hs: reading("hs", leg?.wave, "supported") });
      cursor = next;
    }
  }
  return { intervals, contiguous };
}

/**
 * Hourly gust maxima on a UTC-hour clock. Samples cannot prove what happens between cells, so the
 * evidence is always partial: it can establish a breach but never a clear margin. An hour only
 * partly on passage is clipped, which the engine reports as unknown.
 */
function gustIntervals(hours: readonly GustHour[], departureMs: number, durationHours: number) {
  const origin = Math.floor(departureMs / 3600000) * 3600000;
  const from = (departureMs - origin) / 60000;
  const departure = Math.ceil(from - 1e-6);
  const arrival = Math.floor(from + durationHours * 60 + 1e-6);
  const byEnd = new Map<number, number>();
  for (const sample of hours) {
    const end = (sample?.end - origin) / 60000;
    if (!Number.isSafeInteger(end) || end % 60 !== 0 || !usable(sample.kn, contract.gust.max)) continue;
    byEnd.set(end, Math.max(byEnd.get(end) ?? 0, sample.kn));
  }
  const intervals: Exposure[] = [];
  for (const [end, kn] of [...byEnd].sort((a, b) => a[0] - b[0])) {
    const startMinute = Math.max(departure, end - 60), endMinute = Math.min(arrival, end);
    if (endMinute <= startMinute) continue;
    intervals.push({ ...evidence, startMinute, endMinute, gustWindowEndMinute: end, gust: reading("gust", kn, "partial") });
  }
  return intervals;
}

/** The engine accepts 64 intervals and 48 hours at a time. Longer passages are screened in pieces. */
function screen(metric: Metric, intervals: readonly Exposure[], limit: SyntheticLimit) {
  const rows = [];
  for (let i = 0; i < intervals.length;) {
    // Hour alignment keeps each preceding-hour gust window comparable after the clock shift.
    const base = Math.floor(intervals[i].startMinute / 60) * 60;
    const origin = metric === "gust" ? base : intervals[i].startMinute;
    const piece: Exposure[] = [];
    while (i < intervals.length && piece.length < maxIntervals && intervals[i].endMinute - origin <= maxMinutes) {
      const at = intervals[i++];
      piece.push({ ...at, startMinute: at.startMinute - origin, endMinute: at.endMinute - origin,
        gustWindowEndMinute: at.gustWindowEndMinute === undefined ? undefined : at.gustWindowEndMinute - origin });
    }
    const [baseline] = screenPassages([{ id: "option", durationMinutes: piece[piece.length - 1].endMinute, intervals: piece }], [limit]);
    rows.push(baseline.routes[0].margins.find(row => row.metric === metric)!);
  }
  return rows;
}

export function capabilityMargins(option: {
  legs?: readonly ExposureLeg[];
  gustHours?: readonly GustHour[];
  leaveUtc: string;
}, limits: unknown = vesselLimits): Margin[] {
  const { accepted, rejected } = checkLimits(limits);
  const legs = Array.isArray(option.legs) ? option.legs as readonly ExposureLeg[] : [];
  const { intervals: sampled, contiguous } = legIntervals(legs);
  const departureMs = Date.parse(option.leaveUtc);
  const duration = legs.length ? legs[legs.length - 1]?.end - legs[0]?.start : NaN;
  const gusts = Number.isFinite(departureMs) && Number.isFinite(duration) && Array.isArray(option.gustHours)
    ? gustIntervals(option.gustHours, departureMs, duration) : [];

  return metrics.map(metric => {
    const intervals = metric === "gust" ? gusts : sampled;
    const values = intervals.flatMap(row => row[metric] ? [row[metric]!.value] : []);
    const peak = values.length ? Math.max(...values) : undefined;
    const limit = accepted.get(metric);
    if (!limit) return { metric, status: "unknown", complete: false, peak,
      reason: rejected.has(metric) ? "vessel limit record not usable" : "no verified vessel limit" };
    if (peak === undefined) return { metric, status: "unknown", complete: false, limit: limit.upper, reason: "no usable forecast samples" };

    const rows = screen(metric, intervals, limit);
    const complete = rows.every(row => row.complete) && (metric === "gust" || contiguous);
    const known = rows.flatMap(row => row.sampledMinimum === undefined ? [] : [row.sampledMinimum]);
    const status = rows.some(row => row.status === "exceeded") ? "exceeded" : !complete ? "unknown" :
      rows.some(row => row.status === "at-limit") ? "at-limit" : "positive";
    return { metric, status, complete, peak, limit: limit.upper,
      margin: known.length ? Math.min(...known) : undefined,
      reason: status !== "unknown" ? undefined : peak > limit.upper
        ? "sample over limit in an hour only partly on passage" : "coverage incomplete" };
  });
}

const magnitude = (value: number, unit: string) => {
  const size = Math.abs(value);
  return (size > 0 && size < 0.05 ? "<0.1" : size.toFixed(1)) + " " + unit;
};

/** Plain-text cell. Status is always written out, never carried by colour alone. */
export function marginText(row: Margin): string {
  const { unit } = contract[row.metric];
  const limit = row.limit === undefined ? "" : " · synthetic limit " + row.limit + " " + unit;
  if (row.status === "exceeded")
    return "Exceeded by " + magnitude(row.margin!, unit) + (row.complete ? "" : " · coverage incomplete") + limit;
  if (row.status === "at-limit") return "At limit, no margin" + limit;
  if (row.status === "positive") return magnitude(row.margin!, unit) + " margin" + limit;
  return "Unknown · " + row.reason +
    (row.peak === undefined ? " · no sampled value" : " · sampled peak " + magnitude(row.peak, unit)) + limit;
}
