import { hour, type Forecast, type GustQuality } from "./ionian-forecast";
import { position, type Route } from "./voyage-planner";
import { nearestGustSeries, nearestWindCell } from "./voyage-weather";

type Locate = typeof position & { levels?: number };

export type GustExposure = {
  status: GustQuality;
  peakKn?: number;
  covered: number;
  required: number;
  unmapped: number;
  visits: number;
  spatial: "mapped" | "partial" | "unmapped";
  interval: "preceding-hour-maximum";
  nativeResolution: "unknown";
  modelIssueTime: "unknown";
  note: string;
};

const maxDays = 5;
const maxLegs = 240;
const maxVisits = 5 * 24 * 8;
const sampleFractions = [0, 0.5, 1] as const;

function cellId(cell: { latitude: number; longitude: number }) {
  return cell.latitude.toFixed(4) + "," + cell.longitude.toFixed(4);
}

function intervalKey(id: string, endUtcMs: number) {
  return id + "@" + endUtcMs;
}

function failed(status: GustQuality, note: string): GustExposure {
  return { status, covered: 0, required: 0, unmapped: 0, visits: 0, spatial: "unmapped",
    interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown", note };
}

/** Distinct preceding-hour gust maxima along a timed route. No interpolation or exact event times. */
export function assessRouteGustExposure(route: Route, batch: Forecast[], midnight: number, locate: Locate = position): GustExposure {
  if (!Number.isFinite(midnight) || midnight % (24 * hour) || !route?.legs?.length)
    return failed("invalid", "Route timing or forecast midnight is invalid.");
  if (route.legs.length > maxLegs) return failed("invalid", "Route exceeds the bounded segment budget.");
  const horizon = midnight + maxDays * 24 * hour;
  const keys = new Map<string, { point: { latitude: number; longitude: number }; end: number }>();
  let unmapped = 0, visits = 0, mappedSamples = 0, sampleCount = 0;
  let previousEnd = route.departure;
  if (!Number.isFinite(previousEnd) || previousEnd < 0) return failed("invalid", "Route departure is invalid.");

  for (const [index, leg] of route.legs.entries()) {
    if (!Number.isFinite(leg.start) || !Number.isFinite(leg.end) || leg.end < leg.start)
      return failed("invalid", "Leg timestamps are invalid.");
    if (index && leg.start + 1e-9 < previousEnd) return failed("invalid", "Route timing does not progress.");
    previousEnd = leg.end;
    const startUtc = midnight + Math.round(leg.start * hour);
    const endUtc = midnight + Math.round(leg.end * hour);
    if (startUtc < midnight || endUtc > horizon) return failed("invalid", "Route exceeds the supported five-day planning horizon.");
    if (endUtc === startUtc) continue;

    const from = index ? route.legs[index - 1].endPoint : { row: 0, lane: 4 };
    const to = leg.endPoint;
    const cells = new Map<string, { latitude: number; longitude: number }>();
    for (const fraction of sampleFractions) {
      sampleCount++;
      const geo = locate(from.row + fraction * (to.row - from.row), from.lane + fraction * (to.lane - from.lane));
      const wind = nearestWindCell(batch, geo);
      if (!wind) { unmapped++; continue; }
      mappedSamples++;
      cells.set(cellId(wind), geo);
    }
    if (!cells.size) continue;

    for (const point of cells.values()) {
      const wind = nearestWindCell(batch, point);
      if (!wind) continue;
      for (let cursor = Math.floor(startUtc / hour) * hour; cursor < endUtc; cursor += hour) {
        visits++;
        if (visits > maxVisits) return failed("invalid", "Interval visits exceed the bounded processing budget.");
        const end = cursor + hour;
        keys.set(intervalKey(cellId(wind), end), { point, end });
      }
    }
  }

  const required = keys.size;
  const spatial = mappedSamples === 0 ? "unmapped" : unmapped ? "partial" : "mapped";
  if (!required) {
    return { status: "unknown", covered: 0, required: 0, unmapped, visits, spatial,
      interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown",
      note: "No mapped preceding-hour gust intervals. Missing gust evidence is unknown, not zero." };
  }

  let covered = 0, invalidValues = 0, missing = 0;
  let peakKn: number | undefined;
  for (const { point, end } of keys.values()) {
    const series = nearestGustSeries(batch, point);
    if (!series || series.quality === "unknown") { missing++; continue; }
    if (series.quality === "invalid") { invalidValues++; continue; }
    const value = series.values.get(end);
    if (value == null) { missing++; continue; }
    if (!Number.isFinite(value) || value < 0) { invalidValues++; continue; }
    covered++;
    peakKn = peakKn === undefined ? value : Math.max(peakKn, value);
  }

  const status: GustQuality = invalidValues ? "invalid" : !covered ? "unknown" :
    covered === required && spatial === "mapped" && !missing ? "known" : "partial";
  return {
    status, peakKn: status === "invalid" ? undefined : peakKn, covered, required, unmapped, visits, spatial,
    interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown",
    note: spatial === "mapped"
      ? "Gust timestamps are preceding-hour interval ends. Hourly output is not proof of independently resolved native maxima."
      : "Within-leg route-to-cell mapping is incomplete. Coverage uses sampled nearest cells only; unmapped intervals stay unknown.",
  };
}
