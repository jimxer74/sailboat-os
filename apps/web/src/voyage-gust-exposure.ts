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
  unprovenLegs: number;
  visits: number;
  spatial: "sampled" | "partial" | "unmapped";
  interval: "preceding-hour-maximum";
  nativeResolution: "unknown";
  modelIssueTime: "unknown";
  note: string;
};

const maxDays = 5;
const maxLegs = 240;
const maxBatch = 120;
const maxVisits = 5 * 24 * 8;
const maxLookups = maxLegs * 3 * maxBatch;
const sampleFractions = [0, 0.5, 1] as const;
const maxEpoch = 8640000000000000;

function cellId(cell: { latitude: number; longitude: number }) {
  return cell.latitude.toFixed(4) + "," + cell.longitude.toFixed(4);
}

function intervalKey(id: string, endUtcMs: number) {
  return id + "@" + endUtcMs;
}

function failed(status: GustQuality, note: string): GustExposure {
  return { status, covered: 0, required: 0, unmapped: 0, unprovenLegs: 0, visits: 0, spatial: "unmapped",
    interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown", note };
}

function finitePoint(point: { latitude: number; longitude: number } | undefined) {
  return !!point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180;
}

function safeEpoch(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= maxEpoch;
}

/** Sampled-cell/time-envelope gust maximum. Not a full-route peak or occupancy proof. */
export function assessRouteGustExposure(route: Route, batch: Forecast[], midnight: number, locate: Locate = position): GustExposure {
  if (!safeEpoch(midnight) || midnight % (24 * hour) || !route?.legs?.length)
    return failed("invalid", "Route timing or forecast midnight is invalid.");
  if (!Array.isArray(batch) || batch.length === 0 || batch.length > maxBatch)
    return failed("invalid", "Forecast batch exceeds the bounded cell budget.");
  if (route.legs.length > maxLegs) return failed("invalid", "Route exceeds the bounded segment budget.");
  const horizon = midnight + maxDays * 24 * hour;
  if (!safeEpoch(horizon)) return failed("invalid", "Planning horizon timestamp is invalid.");
  const keys = new Map<string, { point: { latitude: number; longitude: number }; end: number }>();
  let unmapped = 0, visits = 0, lookups = 0, mappedSamples = 0, sampleCount = 0, unprovenLegs = 0;
  let previousEnd = route.departure;
  if (!Number.isFinite(previousEnd) || previousEnd < 0) return failed("invalid", "Route departure is invalid.");

  for (const [index, leg] of route.legs.entries()) {
    if (!Number.isFinite(leg.start) || !Number.isFinite(leg.end) || leg.end < leg.start)
      return failed("invalid", "Leg timestamps are invalid.");
    if (!index && Math.abs(leg.start - route.departure) > 1e-9)
      return failed("invalid", "First leg does not start at the route departure.");
    if (index && Math.abs(leg.start - previousEnd) > 1e-9)
      return failed("invalid", "Route timing has a gap or does not progress.");
    previousEnd = leg.end;
    const startUtc = midnight + Math.round(leg.start * hour);
    const endUtc = midnight + Math.round(leg.end * hour);
    if (!safeEpoch(startUtc) || !safeEpoch(endUtc) || startUtc < midnight || endUtc > horizon)
      return failed("invalid", "Route exceeds the supported five-day planning horizon.");
    if (endUtc === startUtc) continue;

    const from = index ? route.legs[index - 1].endPoint : { row: 0, lane: 4 };
    const to = leg.endPoint;
    if (!Number.isFinite(from.row) || !Number.isFinite(from.lane) || !Number.isFinite(to.row) || !Number.isFinite(to.lane))
      return failed("invalid", "Route geometry is invalid.");
    const cells = new Map<string, { latitude: number; longitude: number }>();
    for (const fraction of sampleFractions) {
      sampleCount++;
      const geo = locate(from.row + fraction * (to.row - from.row), from.lane + fraction * (to.lane - from.lane));
      if (!finitePoint(geo)) return failed("invalid", "Mapped sample coordinates are invalid.");
      lookups += batch.length;
      if (lookups > maxLookups) return failed("invalid", "Cell lookups exceed the bounded processing budget.");
      const wind = nearestWindCell(batch, geo);
      if (!wind || !finitePoint(wind)) { unmapped++; continue; }
      mappedSamples++;
      cells.set(cellId(wind), geo);
    }
    // Start/mid/end samples cannot prove occupancy or coverage between samples.
    unprovenLegs++;
    if (!cells.size) continue;

    for (const point of cells.values()) {
      lookups += batch.length;
      if (lookups > maxLookups) return failed("invalid", "Cell lookups exceed the bounded processing budget.");
      const wind = nearestWindCell(batch, point);
      if (!wind) continue;
      for (let cursor = Math.floor(startUtc / hour) * hour; cursor < endUtc; cursor += hour) {
        visits++;
        if (visits > maxVisits) return failed("invalid", "Interval visits exceed the bounded processing budget.");
        const end = cursor + hour;
        if (!safeEpoch(end)) return failed("invalid", "Gust interval timestamp is invalid.");
        keys.set(intervalKey(cellId(wind), end), { point, end });
      }
    }
  }

  const required = keys.size;
  const spatial = mappedSamples === 0 ? "unmapped" : unmapped ? "partial" : "sampled";
  if (!required) {
    return { status: "unknown", covered: 0, required: 0, unmapped, unprovenLegs, visits, spatial,
      interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown",
      note: "No sampled preceding-hour gust intervals. Missing gust evidence is unknown, not zero. Coverage between samples is unknown." };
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

  // Sampled values can be complete while route occupancy remains unproven.
  const status: GustQuality = invalidValues ? "invalid" : !covered ? "unknown" : "partial";
  return {
    status, peakKn: status === "invalid" ? undefined : peakKn, covered, required, unmapped, unprovenLegs, visits, spatial,
    interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown",
    note: "Sampled-cell/time-envelope maximum only. Coverage between samples is unknown. Gust timestamps are preceding-hour interval ends. Hourly output is not proof of independently resolved native maxima.",
  };
}
