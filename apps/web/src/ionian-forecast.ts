export type Point = { latitude: number; longitude: number };
export const centre = { latitude: 39.27, longitude: 20.33 };
export function forecastSources(points: Point[], directional = false, days: 2 | 3 | 5 = 2) {
  const query = `latitude=${points.map(p => p.latitude).join(",")}&longitude=${points.map(p => p.longitude).join(",")}&forecast_days=${days}&timeformat=unixtime&cell_selection=sea`;
  return {
    ensemble: `https://ensemble-api.open-meteo.com/v1/ensemble?${query}&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kn&models=icon_eu`,
    currents: `https://marine-api.open-meteo.com/v1/marine?${query}&hourly=ocean_current_velocity,ocean_current_direction&wind_speed_unit=kn`,
    wind: `https://api.open-meteo.com/v1/forecast?${query}&hourly=wind_speed_10m${directional ? ",wind_direction_10m" : ""}&wind_speed_unit=kn&models=icon_global`,
    waves: `https://marine-api.open-meteo.com/v1/marine?${query}&hourly=wave_height${directional ? ",wave_direction,wave_period" : ""}&models=gwam`,
  };
}
/** Candidate ICON Global directional URL including preceding-hour gust maxima. */
export function candidateGustSources(points: Point[], days: 2 | 3 | 5 = 2) {
  const live = forecastSources(points, true, days);
  return {
    ...live,
    wind: live.wind.replace("hourly=wind_speed_10m,wind_direction_10m",
      "hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m"),
  };
}

export type GustHorizonReadiness = "qualified-candidate" | "research-fixture" | "fail-closed";

function canonicalForecastUrl(source: unknown): URL | undefined {
  if (typeof source !== "string") return undefined;
  try {
    const url = new URL(source);
    if (url.protocol !== "https:" || url.hostname !== "api.open-meteo.com" || url.pathname !== "/v1/forecast")
      return undefined;
    return url;
  } catch {
    return undefined;
  }
}

const candidateGustParams = new Set([
  "latitude", "longitude", "forecast_days", "timeformat", "cell_selection", "hourly", "wind_speed_unit", "models",
]);

/** Exact candidate gust URL: no userinfo, port, extra query keys or noncanonical metadata. */
export function exactCandidateGustSource(source: unknown): source is string {
  const url = canonicalForecastUrl(source);
  if (!url || url.username || url.password || url.port || url.hash) return false;
  const keys = [...url.searchParams.keys()];
  if (keys.length !== candidateGustParams.size || keys.some(key => !candidateGustParams.has(key))) return false;
  if ([...candidateGustParams].some(name => url.searchParams.getAll(name).length !== 1)) return false;
  return canonicalWindSource(url, true) && forecastDaysFromWindSource(source) !== undefined;
}

/** Bind a parsed fixture batch to one exact expected candidate request. Mixed identity fails closed. */
export function bindExpectedGustBatch(batch: { retrieved?: number; gust?: { source?: string; retrieved?: number } }[],
    expectedSource: unknown): { ok: boolean; readiness: GustHorizonReadiness; days?: 2 | 3 | 5 } {
  if (!exactCandidateGustSource(expectedSource) || !Array.isArray(batch) || !batch.length)
    return { ok: false, readiness: "fail-closed" };
  const retrieved = batch[0]?.retrieved;
  if (!Number.isSafeInteger(retrieved) || retrieved! <= 0) return { ok: false, readiness: "fail-closed" };
  for (const forecast of batch) {
    if (!forecast || forecast.retrieved !== retrieved || forecast.gust?.source !== expectedSource ||
        forecast.gust?.retrieved !== retrieved)
      return { ok: false, readiness: "fail-closed" };
  }
  const policy = candidateGustHorizonPolicy(expectedSource);
  return { ok: policy.readiness !== "fail-closed", ...policy };
}

function singleParam(url: URL, name: string) {
  const values = url.searchParams.getAll(name);
  return values.length === 1 ? values[0] : undefined;
}

/** Exact forecast_days from a canonical Open-Meteo forecast URL. Never inferred from array length or retrieval time. */
export function forecastDaysFromWindSource(source: unknown): 2 | 3 | 5 | undefined {
  const url = canonicalForecastUrl(source);
  if (!url) return undefined;
  const days = singleParam(url, "forecast_days");
  if (days === "2" || days === "3" || days === "5") return Number(days) as 2 | 3 | 5;
  return undefined;
}

function canonicalWindSource(url: URL, gusts: boolean) {
  return singleParam(url, "timeformat") === "unixtime" &&
    singleParam(url, "cell_selection") === "sea" &&
    singleParam(url, "wind_speed_unit") === "kn" &&
    singleParam(url, "models") === "icon_global" &&
    singleParam(url, "hourly") === (gusts
      ? "wind_speed_10m,wind_direction_10m,wind_gusts_10m"
      : "wind_speed_10m,wind_direction_10m");
}

/**
 * Fixture-only gust readiness from validated request metadata.
 * Two- and three-day candidate URLs are qualified candidate support, not a native-hourly guarantee.
 * Five-day candidate URLs stay research/fixture only. Unknown or invalid horizons fail closed.
 */
export function candidateGustHorizonPolicy(source: unknown): { readiness: GustHorizonReadiness; days?: 2 | 3 | 5 } {
  const url = canonicalForecastUrl(source);
  if (!url || !canonicalWindSource(url, true)) return { readiness: "fail-closed" };
  const days = forecastDaysFromWindSource(source);
  if (days === 2 || days === 3) return { readiness: "qualified-candidate", days };
  if (days === 5) return { readiness: "research-fixture", days };
  return { readiness: "fail-closed" };
}

/** Shared candidate source and horizon across a parsed fixture batch. Mixed or missing metadata fails closed. */
export function batchGustHorizonPolicy(batch: { gust?: { source?: string } }[]): { readiness: GustHorizonReadiness; days?: 2 | 3 | 5 } {
  if (!Array.isArray(batch) || !batch.length) return { readiness: "fail-closed" };
  const source = batch[0]?.gust?.source;
  if (typeof source !== "string" || batch.some(forecast => forecast.gust?.source !== source))
    return { readiness: "fail-closed" };
  return candidateGustHorizonPolicy(source);
}
export const sources = forecastSources([centre]);
export const hour = 3600000;
export const cacheAge = 6 * hour;
export const forecastKey = "sailboat-ionian-dwd-v1";

type Readings = Map<number, number | null>;
type Series = { latitude: number; longitude: number; values: Readings; direction?: Readings; period?: Readings };
export const memberCount = 40;
export type GustQuality = "known" | "partial" | "unknown" | "invalid";
/** Gust timestamps are interval ends of preceding-hour maxima. Model issue time and native resolution stay unknown unless supplied. */
export type GustSeries = {
  latitude: number; longitude: number; values: Readings; quality: GustQuality;
  interval: "preceding-hour-maximum"; unit: "kn"; retrieved: number; source: string;
  modelIssueTime: "unknown"; nativeResolution: "unknown"; runId?: string;
};
export type Forecast = { retrieved: number; wind: Series; waves: Series; current?: Series; members?: Series[]; gust?: GustSeries };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Missing forecast data");
  return value as Record<string, unknown>;
}

function readSeries(raw: unknown, field: string, unit: string, point: Point, days: number): Series {
  const { latitude, longitude, hourly, hourly_units, utc_offset_seconds } = object(raw);
  const units = object(hourly_units);
  const data = object(hourly);
  const times = data.time;
  const readings = data[field];
  if (typeof latitude !== "number" || !(Math.abs(latitude - point.latitude) < 0.5) ||
      typeof longitude !== "number" || !(Math.abs(longitude - point.longitude) < 0.5) ||
      utc_offset_seconds !== 0 || units.time !== "unixtime" || units[field] !== unit ||
      !Array.isArray(times) || !Array.isArray(readings) || times.length !== readings.length ||
      times.length === 0 || times.length > 24 * days) throw new Error("Unexpected forecast format");
  const values = new Map<number, number | null>();
  for (const [i, seconds] of times.entries()) {
    const value = readings[i];
    if (!Number.isSafeInteger(seconds) || seconds % 3600 !== 0 || (i && seconds <= times[i - 1]) ||
        (value !== null && (!Number.isFinite(value) || value < 0 || (unit === "°" && value > 360))))
      throw new Error("Invalid hourly data");
    values.set(seconds * 1000, value);
  }
  return { latitude, longitude, values };
}

function gustUnknown(point: Point, retrieved: number, source: string): GustSeries {
  return { latitude: point.latitude, longitude: point.longitude, values: new Map(), quality: "unknown",
    interval: "preceding-hour-maximum", unit: "kn", retrieved, source,
    modelIssueTime: "unknown", nativeResolution: "unknown" };
}

function optionalRunId(raw: Record<string, unknown>) {
  const value = raw.model_run ?? raw.run_id ?? raw.runId;
  return typeof value === "string" && value.trim() ? value : undefined;
}

/** Independent gust validation. Failures never throw into sustained-wind or wave parsing. */
function readGustSeries(raw: unknown, point: Point, days: number, retrieved: number, source: string): GustSeries {
  const unknown = gustUnknown(point, retrieved, source);
  try {
    const cell = object(raw);
    const runId = optionalRunId(cell);
    const { latitude, longitude, hourly, hourly_units, utc_offset_seconds } = cell;
    if (typeof latitude !== "number" || !(Math.abs(latitude - point.latitude) < 0.5) ||
        typeof longitude !== "number" || !(Math.abs(longitude - point.longitude) < 0.5) ||
        utc_offset_seconds !== 0) return { ...unknown, quality: "invalid", runId };
    const units = object(hourly_units);
    const data = object(hourly);
    if (!("wind_gusts_10m" in data) && units.wind_gusts_10m === undefined) return { ...unknown, runId };
    if (units.time !== "unixtime" || units.wind_gusts_10m !== "kn") return { ...unknown, quality: "invalid", runId };
    const times = data.time;
    const readings = data.wind_gusts_10m;
    if (!Array.isArray(times) || !Array.isArray(readings) || times.length !== readings.length ||
        times.length === 0 || times.length > 24 * days) return { ...unknown, quality: "invalid", runId };
    const values = new Map<number, number | null>();
    let known = 0, missing = 0;
    for (const [i, seconds] of times.entries()) {
      const value = readings[i];
      const timestamp = seconds * 1000;
      if (!Number.isSafeInteger(seconds) || seconds % 3600 !== 0 || (i && seconds <= times[i - 1]) ||
          !Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > 8640000000000000 ||
          (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0)))
        return { ...unknown, quality: "invalid", runId };
      values.set(timestamp, value);
      if (value === null) missing++;
      else known++;
    }
    const quality: GustQuality = known === 0 ? "unknown" : missing ? "partial" : "known";
    return { latitude, longitude, values, quality, interval: "preceding-hour-maximum", unit: "kn",
      retrieved, source, modelIssueTime: "unknown", nativeResolution: "unknown", runId };
  } catch {
    return { ...unknown, quality: raw && typeof raw === "object" &&
      (raw as { hourly?: { wind_gusts_10m?: unknown } }).hourly &&
      "wind_gusts_10m" in ((raw as { hourly: object }).hourly) ? "invalid" : "unknown" };
  }
}

export function rowsAt(forecast: Forecast, now: number) {
  if (now < forecast.retrieved || now - forecast.retrieved >= cacheAge) return [];
  const start = Math.ceil(now / hour) * hour;
  return Array.from({ length: 12 }, (_, i) => {
    const time = start + i * hour;
    return { time, wind: forecast.wind.values.get(time) ?? null, waves: forecast.waves.values.get(time) ?? null };
  });
}

function parseForecastBatch(raw: unknown, points: Point[], directional: boolean, days: 2 | 3 | 5, allowCandidateGust: boolean, routeCells = false): Forecast[] {
  const data = object(raw);
  const expected = forecastSources(points, directional, days);
  const candidate = directional ? candidateGustSources(points, days) : undefined;
  const gustEnabled = allowCandidateGust && !!candidate && data.windSource === candidate.wind;
  // A sea-grid lookup for an inland side lane can snap far offshore.
  // Leave that layer empty without discarding other stations or models.
  function series(raw: unknown, field: string, unit: string, point: Point): Series {
    if (routeCells) {
      const { latitude, longitude } = object(raw);
      if (typeof latitude !== "number" || !(Math.abs(latitude) <= 90) ||
          typeof longitude !== "number" || !(Math.abs(longitude) <= 180)) throw Error("Invalid grid coordinates");
      if (60 * Math.hypot(latitude - point.latitude,
          (longitude - point.longitude) * Math.cos(point.latitude * Math.PI / 180)) > 12)
        return { latitude, longitude, values: new Map() };
    }
    return readSeries(raw, field, unit, point, days);
  }
  const retrieved = data.retrieved;
  if ((data.windSource !== expected.wind && !gustEnabled) || data.waveSource !== expected.waves ||
      typeof retrieved !== "number" || !Number.isSafeInteger(retrieved) || retrieved <= 0 ||
      retrieved > 8640000000000000) throw new Error("Unknown forecast source or retrieval time");
  function locations(value: unknown) {
    const list = points.length === 1 ? [value] : value;
    if (!Array.isArray(list) || list.length !== points.length) throw new Error("Missing locations");
    // Open-Meteo omits location_id for the first point.
    const indexed = new Map(list.map(item => {
      const id = object(item).location_id;
      return [id === undefined ? 0 : id, item];
    }));
    return points.map((_, i) => object(indexed.get(i)));
  }
  const winds = locations(data.wind);
  const waveLocations = locations(data.waves);
  if (data.currentSource !== undefined && data.currentSource !== expected.currents)
    throw new Error("Unknown current source");
  const currents = data.currentSource === expected.currents ? locations(data.currents) : undefined;
  if (data.ensembleSource !== undefined && data.ensembleSource !== expected.ensemble)
    throw new Error("Unknown wind ensemble source");
  const ensemble = data.ensembleSource === expected.ensemble ? locations(data.ensemble) : undefined;
  const forecasts = points.map((point, i) => {
    const wind = series(winds[i], "wind_speed_10m", "kn", point);
    const waves = series(waveLocations[i], "wave_height", "m", point);
    if (directional) {
      wind.direction = series(winds[i], "wind_direction_10m", "°", point).values;
      waves.direction = series(waveLocations[i], "wave_direction", "°", point).values;
      waves.period = series(waveLocations[i], "wave_period", "s", point).values;
    }
    const forecast: Forecast = { retrieved, wind, waves };
    // Legacy sustained-only sources never become gust-enabled, even if a gust field is present.
    forecast.gust = gustEnabled
      ? readGustSeries(winds[i], point, days, retrieved, String(data.windSource))
      : gustUnknown(point, retrieved, String(data.windSource ?? expected.wind));
    if (currents) {
      forecast.current = series(currents[i], "ocean_current_velocity", "kn", point);
      forecast.current.direction = series(currents[i], "ocean_current_direction", "°", point).values;
    }
    if (ensemble) {
      forecast.members = Array.from({ length: memberCount }, (_, id) => {
        // Member zero is unsuffixed. Always pair speed and direction by ID, never by key order.
        const suffix = id === 0 ? "" : "_member" + String(id).padStart(2, "0");
        const member = series(ensemble[i], "wind_speed_10m" + suffix, "kn", point);
        member.direction = series(ensemble[i], "wind_direction_10m" + suffix, "°", point).values;
        return member;
      });
    }
    return forecast;
  });
  if (!forecasts.some(f => rowsAt(f, retrieved).some(row => row.wind !== null && row.waves !== null &&
      (!directional || hasDirections(f, row.time)))))
    throw new Error("No matching wind and wave hours");
  if (ensemble && !forecasts.some(f => f.members?.some(m => Array.from(m.values).some(([t, v]) =>
    t >= retrieved && v != null && m.direction?.get(t) != null && f.waves.values.get(t) != null &&
    f.waves.direction?.get(t) != null && (f.waves.period?.get(t) ?? 0) > 0))))
    throw new Error("No matching ensemble wind and wave hours");
  return forecasts;
}

/** Ordinary live/cache parser. Accepts the exact sustained-only source URL only. */
export function parseBatch(raw: unknown, points: Point[], directional = false, days: 2 | 3 | 5 = 2, routeCells = false): Forecast[] {
  return parseForecastBatch(raw, points, directional, days, false, routeCells);
}

// Keep acquisition times independent. Compare every supplied run identifier across wind responses.
export function compatibleRuns(count: number, ...batches: unknown[]) {
  let run: string | undefined;
  for (const cells of batches) {
    if (!Array.isArray(cells) || cells.length !== count) return false;
    for (const cell of cells) {
      for (const id of [cell.model_run, cell.run_id, cell.runId]) {
        if (id === undefined) continue;
        if (typeof id !== "string" || !id.trim() || id.length > 128 || (run && id !== run)) return false;
        run = id;
      }
    }
  }
  return true;
}

/** Separate from ordinary reloads and qualified two-day scenario replay. */
export function parseDesktopGustBatch(raw: unknown, points: Point[]) {
  if (!raw || typeof raw !== "object" || !("windSource" in raw) ||
      raw.windSource !== candidateGustSources(points, 5).wind) throw Error("Unexpected desktop gust source");
  const parsed = parseForecastBatch(raw, points, true, 5, true, true);
  if (!("wind" in raw) || !compatibleRuns(points.length, raw.wind)) {
    for (const cell of parsed) cell.gust = gustUnknown(cell.wind, cell.retrieved, String(raw.windSource));
  }
  return parsed;
}

/** Fixture/test parser. Candidate gust caches stay off the ordinary PWA reload path. */
export function parseFixtureGustBatch(raw: unknown, points: Point[], days: 2 | 3 | 5 = 2): Forecast[] {
  return parseForecastBatch(raw, points, true, days, true);
}

export function hasDirections(f: Forecast, time: number) {
  const period = f.waves.period?.get(time);
  return f.wind.direction?.get(time) != null && f.waves.direction?.get(time) != null &&
    period != null && period > 0;
}

export function parseForecast(raw: unknown): Forecast {
  return parseBatch(raw, [centre])[0];
}

export async function downloadBatch(points: Point[], request = fetch, clock = Date.now, directional = false, includeCurrents = false, includeEnsemble = false, days: 2 | 3 | 5 = 2, allowPartial = false, routeCells = false, desktopGusts = false) {
  if (desktopGusts && (!routeCells || !directional || days !== 5)) throw Error("Invalid desktop gust request");
  const urls = desktopGusts ? candidateGustSources(points, 5) : forecastSources(points, directional, days);
  const signal = AbortSignal.timeout(12000);
  async function get(url: string) {
    const response = await request(url, { signal, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Forecast request failed");
    return response.json();
  }
  const load = (url: string) => allowPartial ? get(url).catch(() => undefined) : get(url);
  const [wind, waves, currents, ensemble] = await Promise.all([load(urls.wind), load(urls.waves),
    includeCurrents ? load(urls.currents) : undefined, includeEnsemble ? load(urls.ensemble) : undefined]);
  const raw = { windSource: urls.wind, waveSource: urls.waves, retrieved: clock(), wind, waves,
    ensembleSource: includeEnsemble ? urls.ensemble : undefined, ensemble,
    currentSource: includeCurrents ? urls.currents : undefined, currents };
  let forecasts: Forecast[];
  try {
    forecasts = desktopGusts ? parseDesktopGustBatch(raw, points) : parseBatch(raw, points, directional, days, routeCells);
  } catch (error) {
    if (!allowPartial) throw error;
    // Keep independently validated columns from this live request. Empty
    // series carry no readings. Never save a partial response as a valid cache.
    const index = (payload: unknown) => {
      const byId = new Map<number, unknown>();
      for (const cell of Array.isArray(payload) ? payload : [payload]) {
        if (!cell || typeof cell !== "object") continue;
        const id = cell.location_id ?? 0;
        if (Number.isInteger(id) && id >= 0 && id < points.length)
          byId.set(id, byId.has(id) ? undefined : cell);
      }
      return byId;
    };
    const air = index(wind), sea = index(waves), flow = index(currents);
    forecasts = points.map((point, i) => {
      function read(cell: unknown, key: string, unit: string): Series {
        try { return readSeries(cell, key, unit, point, days); }
        catch { return { ...point, values: new Map() }; }
      }
      const wind = read(air.get(i), "wind_speed_10m", "kn");
      const waves = read(sea.get(i), "wave_height", "m");
      wind.direction = read(air.get(i), "wind_direction_10m", "°").values;
      waves.direction = read(sea.get(i), "wave_direction", "°").values;
      waves.period = read(sea.get(i), "wave_period", "s").values;
      const current = includeCurrents ? read(flow.get(i), "ocean_current_velocity", "kn") : undefined;
      if (current) current.direction = read(flow.get(i), "ocean_current_direction", "°").values;
      return { retrieved: raw.retrieved, wind, waves, current };
    });
    return { forecasts, serialized: "" };
  }
  if (!allowPartial && includeCurrents && !forecasts.some(f => f.current && Array.from(f.current.values).some(([t, v]) =>
    v !== null && (v === 0 || f.current?.direction?.get(t) != null) && f.wind.values.get(t) != null && f.waves.values.get(t) != null)))
    throw new Error("No matching ocean current data");
  return { forecasts, serialized: JSON.stringify(raw) };
}

export async function downloadForecast(request = fetch, clock = Date.now) {
  const { forecasts, serialized } = await downloadBatch([centre], request, clock);
  return { forecast: forecasts[0], serialized };
}

/** Fixture/test path only. Requires an injected request; never defaults to live fetch. */
export async function downloadCandidateGustBatch(points: Point[], request: typeof fetch, clock = Date.now, days: 2 | 3 | 5 = 2) {
  const urls = candidateGustSources(points, days);
  const signal = AbortSignal.timeout(12000);
  async function get(url: string) {
    const response = await request(url, { signal, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Forecast request failed");
    return response.json();
  }
  const [wind, waves] = await Promise.all([get(urls.wind), get(urls.waves)]);
  const raw = { windSource: urls.wind, waveSource: urls.waves, retrieved: clock(), wind, waves };
  return { forecasts: parseFixtureGustBatch(raw, points, days), serialized: JSON.stringify(raw) };
}
