import { isComplete, RULES, type OutlookPoint, type Verdict } from "./assess.js";
import { turnDeg } from "./angle.js";

const HOUR = 3_600_000;
const HALF = 12 * HOUR;

export type Sky = "sun" | "part-cloud" | "cloud" | "showers" | "rain" | "unknown";

/**
 * Twelve hours at a glance: morning is 00:00 to 12:00 and afternoon is 12:00 to 24:00, so no hour is
 * left out. Wind values are the strongest in the period, never an average that hides a bad hour.
 */
export type HalfDay = {
  start: number;
  part: "Morning" | "Afternoon";
  state: "past" | "none" | Verdict;
  sky: Sky;
  speedKn: number | null;
  gustKn: number | null;
  /** Direction at the strongest gust. */
  directionDeg: number | null;
  /** First and last direction, when the wind turns a lot. */
  turn: { fromDeg: number; toDeg: number } | null;
};

const largest = (values: (number | null)[]): number | null => {
  const given = values.filter((value): value is number => value !== null);
  return given.length ? Math.max(...given) : null;
};

export function skyOf(points: Pick<OutlookPoint, "cloudPct" | "rainMm">[]): Sky {
  const cloud = points.map((point) => point.cloudPct).filter((value): value is number => value !== null);
  const mean = cloud.length ? cloud.reduce((sum, value) => sum + value, 0) / cloud.length : null;
  const complete = points.length > 0 && points.every((point) => point.cloudPct !== null && point.rainMm !== null);
  if ((largest(points.map((point) => point.rainMm)) ?? 0) >= 0.2) return mean !== null && mean < 65 ? "showers" : "rain";
  if (!complete || mean === null) return "unknown";
  return mean < 25 ? "sun" : mean < 70 ? "part-cloud" : "cloud";
}

/** Six half-days from the start of today. */
export function halfDays(points: OutlookPoint[], now: number, utcOffsetMinutes: number): HalfDay[] {
  const offset = utcOffsetMinutes * 60_000;
  const today = Math.floor((now + offset) / (2 * HALF)) * 2 * HALF - offset;
  return Array.from({ length: RULES.lookAheadDays * 2 }, (_, index): HalfDay => {
    const start = today + index * HALF;
    const end = start + HALF;
    const part = index % 2 === 0 ? "Morning" : "Afternoon";
    const from = Math.max(start, now);
    // The point covering now may be from the half-day before.
    const inside = points.filter((point) => Math.max(point.at, now) >= start && Math.max(point.at, now) < end);
    const empty = { start, part, sky: "unknown", speedKn: null, gustKn: null, directionDeg: null, turn: null } as const;
    if (end <= now) return { ...empty, state: "past" };
    if (!inside.length) return { ...empty, state: "none" };
    const edges = [from, ...inside.map((point) => Math.max(point.at, from)), end];
    const complete = inside.every(isComplete) && edges.every((time, i) => i === 0 || time - edges[i - 1]! <= RULES.forecastGapMs);
    const strength = (point: OutlookPoint) => Math.max(point.gustKn ?? 0, point.speedKn ?? 0);
    const peak = inside.reduce((best, point) => (strength(point) > strength(best) ? point : best));
    const first = inside[0]!.directionDeg;
    const last = inside.at(-1)!.directionDeg;
    return {
      start,
      part,
      state: inside.some((point) => point.verdict === "review") ? "review" : complete ? "minor" : "unknown",
      sky: skyOf(inside),
      speedKn: largest(inside.map((point) => point.speedKn)),
      gustKn: largest(inside.map((point) => point.gustKn)),
      directionDeg: peak.directionDeg,
      turn: first !== null && last !== null && Math.abs(turnDeg(first, last)) > 45 ? { fromDeg: first, toDeg: last } : null,
    };
  });
}
