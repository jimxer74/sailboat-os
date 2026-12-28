/**
 * Read-only weather along one planned passage, for the animated map layer.
 *
 * Pure. Values come from the forecast the plan was calculated with, through the planner's own
 * sampling rule (nearest returned cell within 12 NM, linear between hours). Each short piece of the
 * route holds its own sample: nothing is interpolated across the track or between pieces. A missing
 * value stays null and is never drawn as calm. Nothing here feeds back into routing or alarms.
 */
import { cacheAge, hour, type Forecast, type Point } from "./ionian-forecast";
import { nearestGustSeries, previewWeather } from "./voyage-weather";

export type AnimationLeg = { start: number; end: number; course: number; motorHours: number };
export type Conditions = {
  windKn: number | null;
  windFromDeg: number | null;
  waveM: number | null;
  waveFromDeg: number | null;
  periodS: number | null;
  /** Largest gust forecast somewhere in the hour ending at endMs. Not a timed event. */
  gust: { kn: number; endMs: number } | null;
};
export type Section = { from: Point; to: Point; mid: Point; courseDeg: number; encounterMs: number };
export type WeatherPassage = {
  sections: Section[];
  departureMs: number;
  arrivalMs: number;
  /** Hours the downloaded forecast covers, from the hour it was retrieved. */
  forecastFromMs: number;
  forecastToMs: number;
  retrieved: number;
  expiresAt: number;
  points: Point[];
  legs: { startMs: number; endMs: number; courseDeg: number; propulsion: "sail" | "engine" | "mixed" }[];
  forecasts: Forecast[];
};
export type TimeMode = "encounter" | "forecast";

const MAX_SECTIONS = 300;
const SECTION_NM = 2.5;
const rad = Math.PI / 180;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const known = (v: number | null) => (finite(v) ? v : null);

function nauticalMiles(a: Point, b: Point) {
  return 60 * Math.hypot(b.latitude - a.latitude, (b.longitude - a.longitude) * Math.cos((a.latitude + b.latitude) / 2 * rad));
}
const between = (a: Point, b: Point, f: number): Point =>
  ({ latitude: a.latitude + (b.latitude - a.latitude) * f, longitude: a.longitude + (b.longitude - a.longitude) * f });

/** Binds one timed route to the forecast it was planned with, or says why it cannot be shown. */
export function weatherPassage(
  card: { positions?: readonly Point[]; sailplanLegs?: readonly AnimationLeg[]; leaveUtc: string } | undefined,
  forecasts: Forecast[] | undefined,
): { ok: true; passage: WeatherPassage } | { ok: false; reason: string } {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!card) return no("No route selected.");
  if (!forecasts?.length) return no("No forecast was used for this route.");
  const retrieved = forecasts[0].retrieved;
  if (!finite(retrieved) || forecasts.some(f => f.retrieved !== retrieved)) return no("The forecast parts do not belong together.");
  const { positions, sailplanLegs: legs } = card;
  const departureMs = Date.parse(card.leaveUtc);
  if (!legs?.length || !positions || positions.length !== legs.length + 1 || !finite(departureMs) ||
      positions.some(p => !finite(p?.latitude) || !finite(p?.longitude)) ||
      legs.some((leg, i) => !finite(leg.start) || !finite(leg.end) || leg.end < leg.start ||
        (i > 0 && leg.start < legs[i - 1].end - 1e-6)))
    return no("This route has no complete timing.");

  const at = (hours: number) => departureMs + (hours - legs[0].start) * hour;
  let miles = 0;
  legs.forEach((_, i) => { miles += nauticalMiles(positions[i], positions[i + 1]); });
  const size = Math.max(SECTION_NM, miles / (MAX_SECTIONS / 2));
  const sections: Section[] = [];
  const timed = legs.map((leg, i) => {
    const a = positions[i], b = positions[i + 1];
    const startMs = at(leg.start), endMs = at(leg.end);
    const parts = Math.min(MAX_SECTIONS, Math.max(1, Math.ceil(nauticalMiles(a, b) / size)));
    const courseDeg = (Math.atan2((b.longitude - a.longitude) * Math.cos((a.latitude + b.latitude) / 2 * rad), b.latitude - a.latitude) / rad + 360) % 360;
    for (let n = 0; n < parts; n++) sections.push({
      from: between(a, b, n / parts), to: between(a, b, (n + 1) / parts), mid: between(a, b, (n + .5) / parts),
      courseDeg, encounterMs: startMs + (endMs - startMs) * (n + .5) / parts,
    });
    const hours = leg.end - leg.start;
    return { startMs, endMs, courseDeg,
      propulsion: !(leg.motorHours > 0) ? "sail" as const : leg.motorHours >= hours - 1e-6 ? "engine" as const : "mixed" as const };
  });

  let first = Infinity, last = -Infinity;
  for (const f of forecasts) for (const series of [f.wind, f.waves]) for (const [time, value] of series.values) {
    if (value == null) continue;
    first = Math.min(first, time);
    last = Math.max(last, time);
  }
  first = Math.max(first, Math.floor(retrieved / hour) * hour);
  if (!(last > first)) return no("The forecast has no usable hours.");
  return { ok: true, passage: { sections, legs: timed, points: [...positions], departureMs, arrivalMs: timed[timed.length - 1].endMs,
    forecastFromMs: first, forecastToMs: last, retrieved, expiresAt: retrieved + cacheAge, forecasts } };
}

export function conditionsAt(passage: WeatherPassage, point: Point, ms: number): Conditions {
  const w = previewWeather(passage.forecasts, point, ms, false);
  const endMs = Math.ceil(ms / hour) * hour;
  const gust = nearestGustSeries(passage.forecasts, point)?.values.get(endMs);
  return {
    windKn: known(w.wind), windFromDeg: known(w.windFrom),
    waveM: known(w.wave), waveFromDeg: known(w.waveFrom), periodS: known(w.period),
    gust: finite(gust) ? { kn: gust, endMs } : null,
  };
}

/** One sample per section: each at its own planned time, or all at the same forecast time. */
export function sectionConditions(passage: WeatherPassage, mode: TimeMode, ms: number): Conditions[] {
  return passage.sections.map(s => conditionsAt(passage, s.mid, mode === "encounter" ? s.encounterMs : ms));
}

export type Planned = { point: Point; courseDeg: number; propulsion: "sail" | "engine" | "mixed"; stationary: boolean };

/** Planned place at a time. Null before departure and after arrival: no track is invented there. */
export function plannedAt(passage: WeatherPassage, ms: number): Planned | null {
  if (!(ms >= passage.departureMs && ms <= passage.arrivalMs)) return null;
  const { legs, points } = passage;
  for (const [i, leg] of legs.entries()) {
    if (ms > leg.endMs) continue;
    // A pause between legs is the time the plan allows for a tack or gybe.
    const stationary = ms < leg.startMs;
    const f = stationary || leg.endMs <= leg.startMs ? 0 : (ms - leg.startMs) / (leg.endMs - leg.startMs);
    return { point: between(points[i], points[i + 1], f), courseDeg: leg.courseDeg, propulsion: leg.propulsion, stationary };
  }
  const end = legs[legs.length - 1];
  return { point: points[points.length - 1], courseDeg: end.courseDeg, propulsion: end.propulsion, stationary: false };
}

/** Weather is reported by where it comes from. Things move the opposite way. */
export const toward = (fromDeg: number) => (fromDeg + 180) % 360;
/** Screen direction (x right, y down) on a north-up map. */
export const heading = (deg: number) => ({ x: Math.sin(deg * rad), y: -Math.cos(deg * rad) });

/** Pixels between crests. Symbolic: wider for longer periods, bounded, not real wavelength. */
export const crestSpacing = (periodS: number) => Math.min(40, Math.max(9, 4 + 2.6 * periodS));
/** Pixels per second for a wind particle. A known calm does not move. */
export const particleSpeed = (kn: number) => (kn < .5 ? 0 : Math.min(110, 8 + 2.4 * kn));
