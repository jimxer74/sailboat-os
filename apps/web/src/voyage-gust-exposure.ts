import { hour, type Forecast, type GustQuality } from "./ionian-forecast";
import { position, type Route } from "./voyage-planner";
import { nearestWindCell } from "./voyage-weather";

type Locate = typeof position & { levels?: number };

export type GustWork = {
  nearestComparisons: number;
  identityFinds: number;
  remapReuses: number;
  gustLookups: number;
  visits: number;
  visitAttempts: number;
  validationChecks: number;
  seriesEntryChecks: number;
};

export type GustExposure = {
  status: GustQuality;
  peakKn?: number;
  /** Highest usable sample per preceding-hour interval end. Hours without samples are absent, never zero. */
  hours?: { end: number; kn: number }[];
  covered: number;
  required: number;
  unmapped: number;
  unprovenLegs: number;
  visits: number;
  work: GustWork;
  spatial: "sampled" | "partial" | "unmapped";
  interval: "preceding-hour-maximum";
  nativeResolution: "unknown";
  modelIssueTime: "unknown";
  sampledCells: number[];
  note: string;
};

const maxDays = 5;
const maxLegs = 240;
const maxBatch = 120;
const maxSeries = 120;
const maxVisits = 5 * 24 * 8;
const sampleFractions = [0, 0.5, 1] as const;
const maxEpoch = 8640000000000000;
const qualities = new Set<GustQuality>(["known", "partial", "unknown", "invalid"]);

/** Software budgets after Forecast-identity reuse. Not operational vessel limits. */
export const gustProcessingLimits = {
  maxDays,
  maxLegs,
  maxBatch,
  maxSeries,
  maxVisits,
  maxNearestComparisons: maxLegs * sampleFractions.length * maxBatch,
  maxIdentityFinds: maxLegs * sampleFractions.length * maxBatch,
  maxGustLookups: maxVisits,
  maxComparisons: maxLegs * sampleFractions.length * maxBatch * 2,
  maxSeriesEntryChecks: maxBatch * 3 * maxSeries,
} as const;

const exposureNote = "Sampled-cell/time-envelope maximum only. Coverage between samples is unknown. Retimed route exposure remains unknown. Gust timestamps are preceding-hour interval ends. Hourly output is not proof of independently resolved native maxima.";

function intervalKey(index: number, endUtcMs: number) {
  return index + "@" + endUtcMs;
}

function emptyWork(): GustWork {
  return { nearestComparisons: 0, identityFinds: 0, remapReuses: 0, gustLookups: 0, visits: 0, visitAttempts: 0,
    validationChecks: 0, seriesEntryChecks: 0 };
}

function failed(status: GustQuality, note: string, work: GustWork = emptyWork()): GustExposure {
  return { status, covered: 0, required: 0, unmapped: 0, unprovenLegs: 0, visits: work.visits, work, spatial: "unmapped",
    interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown", sampledCells: [], note };
}

function finitePoint(point: { latitude: number; longitude: number } | undefined) {
  return !!point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180;
}

function safeEpoch(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= maxEpoch;
}

function validSeries(series: Forecast["wind"] | undefined, work: GustWork) {
  if (!series || !finitePoint(series) || !(series.values instanceof Map) || series.values.size > maxSeries)
    return false;
  for (const [time, value] of series.values) {
    work.seriesEntryChecks++;
    work.validationChecks++;
    if (work.seriesEntryChecks > gustProcessingLimits.maxSeriesEntryChecks) return false;
    if (!safeEpoch(time) || time % hour) return false;
    if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) return false;
  }
  return true;
}

function validGustShape(gust: Forecast["gust"], retrieved: number, work: GustWork) {
  if (!gust) return true;
  if (!finitePoint(gust) || !qualities.has(gust.quality) || gust.interval !== "preceding-hour-maximum" ||
      gust.unit !== "kn" || !safeEpoch(gust.retrieved) || gust.retrieved !== retrieved ||
      typeof gust.source !== "string" || !gust.source ||
      gust.modelIssueTime !== "unknown" || gust.nativeResolution !== "unknown" ||
      !(gust.values instanceof Map) || gust.values.size > maxSeries) return false;
  let known = 0, missing = 0;
  for (const [time, value] of gust.values) {
    work.seriesEntryChecks++;
    work.validationChecks++;
    if (work.seriesEntryChecks > gustProcessingLimits.maxSeriesEntryChecks) return false;
    if (!safeEpoch(time) || time % hour) return false;
    if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) return false;
    if (value == null) missing++;
    else known++;
  }
  if (gust.quality === "known" && (known === 0 || missing > 0)) return false;
  if (gust.quality === "partial" && (known === 0 || missing === 0)) return false;
  if (gust.quality === "unknown" && known > 0) return false;
  return true;
}

function gustMatchesWind(gust: Forecast["gust"], wind: Forecast["wind"]) {
  return !gust || (gust.latitude === wind.latitude && gust.longitude === wind.longitude);
}

function identityFind(batch: Forecast[], wind: Forecast["wind"], work: GustWork) {
  for (let index = 0; index < batch.length; index++) {
    work.identityFinds++;
    const forecast = batch[index];
    if (forecast.wind === wind) return { forecast, index };
  }
  return undefined;
}

/** Sampled-cell/time-envelope gust maximum. Not a full-route peak or occupancy proof. */
export function assessRouteGustExposure(route: Route, batch: Forecast[], midnight: number, locate: Locate = position): GustExposure {
  const work = emptyWork();
  try {
    return assessValidated(route, batch, midnight, locate, work);
  } catch {
    return failed("invalid", "Route or forecast input is malformed.", work);
  }
}

function assessValidated(route: Route, batch: Forecast[], midnight: number, locate: Locate, work: GustWork): GustExposure {
  work.validationChecks++;
  if (!safeEpoch(midnight) || midnight % (24 * hour) || !route || typeof route !== "object" ||
      !Array.isArray(route.legs) || route.legs.length < 1)
    return failed("invalid", "Route timing or forecast midnight is invalid.", work);
  if (!Array.isArray(batch) || batch.length === 0 || batch.length > maxBatch)
    return failed("invalid", "Forecast batch exceeds the bounded cell budget.", work);
  if (route.legs.length > maxLegs) return failed("invalid", "Route exceeds the bounded segment budget.", work);
  const horizon = midnight + maxDays * 24 * hour;
  if (!safeEpoch(horizon)) return failed("invalid", "Planning horizon timestamp is invalid.", work);
  if (!Number.isFinite(route.departure) || route.departure < 0)
    return failed("invalid", "Route departure is invalid.", work);
  let previousEnd = route.departure;
  const windows: { startUtc: number; endUtc: number }[] = [];
  for (const [index, leg] of route.legs.entries()) {
    work.validationChecks++;
    if (!leg || typeof leg !== "object" || !Number.isFinite(leg.start) || !Number.isFinite(leg.end) ||
        leg.end < leg.start || !leg.endPoint || typeof leg.endPoint !== "object" ||
        !Number.isFinite(leg.endPoint.row) || !Number.isFinite(leg.endPoint.lane))
      return failed("invalid", "Route leg structure or geometry is invalid.", work);
    if (!index && Math.abs(leg.start - route.departure) > 1e-9)
      return failed("invalid", "First leg does not start at the route departure.", work);
    if (index && Math.abs(leg.start - previousEnd) > 1e-9)
      return failed("invalid", "Route timing has a gap or does not progress.", work);
    previousEnd = leg.end;
    const startUtc = midnight + Math.round(leg.start * hour);
    const endUtc = midnight + Math.round(leg.end * hour);
    if (!safeEpoch(startUtc) || !safeEpoch(endUtc) || startUtc < midnight || endUtc > horizon)
      return failed("invalid", "Route exceeds the supported five-day planning horizon.", work);
    windows.push({ startUtc, endUtc });
  }
  if (!Number.isFinite(route.arrival) || Math.abs(route.arrival - route.legs[route.legs.length - 1].end) > 1e-9)
    return failed("invalid", "Route arrival does not match the final leg.", work);

  const retrieved = batch[0]?.retrieved;
  for (const forecast of batch) {
    work.validationChecks++;
    if (!forecast || typeof forecast !== "object" || !safeEpoch(forecast.retrieved) ||
        forecast.retrieved !== retrieved ||
        !validSeries(forecast.wind, work) || !validSeries(forecast.waves, work) ||
        !validGustShape(forecast.gust, forecast.retrieved, work))
      return failed("invalid", "Forecast batch cell structure, coordinates, timestamps or gust series are invalid.", work);
  }

  const keys = new Map<string, { forecast: Forecast; index: number; end: number }>();
  const sampled = new Set<number>();
  let unmapped = 0, mappedSamples = 0, unprovenLegs = 0;

  for (const [index, leg] of route.legs.entries()) {
    const { startUtc, endUtc } = windows[index];
    if (endUtc === startUtc) continue;

    const from = index ? route.legs[index - 1].endPoint : { row: 0, lane: 4 };
    const to = leg.endPoint;
    if (!Number.isFinite(from.row) || !Number.isFinite(from.lane) || !Number.isFinite(to.row) || !Number.isFinite(to.lane))
      return failed("invalid", "Route geometry is invalid.", work);
    const cells = new Map<number, Forecast>();
    for (const fraction of sampleFractions) {
      const geo = locate(from.row + fraction * (to.row - from.row), from.lane + fraction * (to.lane - from.lane));
      if (!finitePoint(geo)) return failed("invalid", "Mapped sample coordinates are invalid.", work);
      work.nearestComparisons += batch.length;
      if (work.nearestComparisons > gustProcessingLimits.maxNearestComparisons)
        return failed("invalid", "Cell lookups exceed the bounded processing budget.", work);
      const wind = nearestWindCell(batch, geo);
      if (wind) {
        const owned = identityFind(batch, wind, work);
        if (work.identityFinds > gustProcessingLimits.maxIdentityFinds)
          return failed("invalid", "Cell lookups exceed the bounded processing budget.", work);
        if (!owned || !finitePoint(owned.forecast.wind)) { unmapped++; continue; }
        mappedSamples++;
        cells.set(owned.index, owned.forecast);
        sampled.add(owned.index);
      } else unmapped++;
    }
    // Start/mid/end samples cannot prove occupancy or coverage between samples.
    unprovenLegs++;
    if (!cells.size) continue;

    for (const [cellIndex, forecast] of cells.entries()) {
      work.remapReuses++;
      for (let cursor = Math.floor(startUtc / hour) * hour; cursor < endUtc; cursor += hour) {
        work.visitAttempts++;
        if (work.visits >= maxVisits) return failed("invalid", "Interval visits exceed the bounded processing budget.", work);
        work.visits++;
        const end = cursor + hour;
        if (!safeEpoch(end)) return failed("invalid", "Gust interval timestamp is invalid.", work);
        keys.set(intervalKey(cellIndex, end), { forecast, index: cellIndex, end });
      }
    }
  }

  const required = keys.size;
  const sampledCells = [...sampled].sort((a, b) => a - b);
  const spatial = mappedSamples === 0 ? "unmapped" : unmapped ? "partial" : "sampled";
  if (!required) {
    return { status: "unknown", covered: 0, required: 0, unmapped, unprovenLegs, visits: work.visits, work, spatial,
      interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown", sampledCells,
      note: "No sampled preceding-hour gust intervals. Missing gust evidence is unknown, not zero. Coverage between samples is unknown. Retimed route exposure remains unknown." };
  }

  let covered = 0, invalidValues = 0, missing = 0;
  let peakKn: number | undefined;
  const hours = new Map<number, number>();
  for (const { forecast, end } of keys.values()) {
    work.gustLookups++;
    if (work.gustLookups > gustProcessingLimits.maxGustLookups)
      return failed("invalid", "Gust-series lookups exceed the bounded processing budget.", work);
    const series = forecast.gust;
    if (!series || series.quality === "unknown") { missing++; continue; }
    if (series.quality === "invalid" || !gustMatchesWind(series, forecast.wind)) { invalidValues++; continue; }
    const value = series.values.get(end);
    if (value == null) { missing++; continue; }
    if (!Number.isFinite(value) || value < 0) { invalidValues++; continue; }
    covered++;
    peakKn = peakKn === undefined ? value : Math.max(peakKn, value);
    hours.set(end, Math.max(hours.get(end) ?? value, value));
  }

  // Sampled values can be complete while route occupancy remains unproven.
  const status: GustQuality = invalidValues ? "invalid" : !covered ? "unknown" : "partial";
  return {
    status, peakKn: status === "invalid" ? undefined : peakKn,
    hours: status === "invalid" ? undefined : [...hours].map(([end, kn]) => ({ end, kn })), covered, required, unmapped, unprovenLegs,
    visits: work.visits, work, spatial, sampledCells,
    interval: "preceding-hour-maximum", nativeResolution: "unknown", modelIssueTime: "unknown",
    note: exposureNote,
  };
}
