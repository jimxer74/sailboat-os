export type Point = { latitude: number; longitude: number };
export const centre = { latitude: 39.27, longitude: 20.33 };
export function forecastSources(points: Point[]) {
  const query = `latitude=${points.map(p => p.latitude).join(",")}&longitude=${points.map(p => p.longitude).join(",")}&forecast_days=2&timeformat=unixtime&cell_selection=sea`;
  return {
    wind: `https://api.open-meteo.com/v1/forecast?${query}&hourly=wind_speed_10m&wind_speed_unit=kn&models=icon_global`,
    waves: `https://marine-api.open-meteo.com/v1/marine?${query}&hourly=wave_height&models=gwam`,
  };
}
export const sources = forecastSources([centre]);
export const hour = 3600000;
export const cacheAge = 6 * hour;
export const forecastKey = "sailboat-ionian-dwd-v1";

type Series = { latitude: number; longitude: number; values: Map<number, number | null> };
export type Forecast = { retrieved: number; wind: Series; waves: Series };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Missing forecast data");
  return value as Record<string, unknown>;
}

function series(raw: unknown, field: string, unit: string, point: Point): Series {
  const { latitude, longitude, hourly, hourly_units, utc_offset_seconds } = object(raw);
  const units = object(hourly_units);
  const data = object(hourly);
  const times = data.time;
  const readings = data[field];
  if (typeof latitude !== "number" || !(Math.abs(latitude - point.latitude) < 0.5) ||
      typeof longitude !== "number" || !(Math.abs(longitude - point.longitude) < 0.5) ||
      utc_offset_seconds !== 0 || units.time !== "unixtime" || units[field] !== unit ||
      !Array.isArray(times) || !Array.isArray(readings) || times.length !== readings.length ||
      times.length === 0 || times.length > 48) throw new Error("Unexpected forecast format");
  const values = new Map<number, number | null>();
  for (const [i, seconds] of times.entries()) {
    const value = readings[i];
    if (!Number.isSafeInteger(seconds) || seconds % 3600 !== 0 || (i && seconds <= times[i - 1]) ||
        (value !== null && (!Number.isFinite(value) || value < 0))) throw new Error("Invalid hourly data");
    values.set(seconds * 1000, value);
  }
  return { latitude, longitude, values };
}

export function rowsAt(forecast: Forecast, now: number) {
  if (now < forecast.retrieved || now - forecast.retrieved >= cacheAge) return [];
  const start = Math.ceil(now / hour) * hour;
  return Array.from({ length: 12 }, (_, i) => {
    const time = start + i * hour;
    return { time, wind: forecast.wind.values.get(time) ?? null, waves: forecast.waves.values.get(time) ?? null };
  });
}

export function parseBatch(raw: unknown, points: Point[]): Forecast[] {
  const data = object(raw);
  const expected = forecastSources(points);
  const retrieved = data.retrieved;
  if (data.windSource !== expected.wind || data.waveSource !== expected.waves ||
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
  const waves = locations(data.waves);
  const forecasts = points.map((point, i) => ({
    retrieved,
    wind: series(winds[i], "wind_speed_10m", "kn", point),
    waves: series(waves[i], "wave_height", "m", point),
  }));
  if (!forecasts.some(f => rowsAt(f, retrieved).some(row => row.wind !== null && row.waves !== null)))
    throw new Error("No matching wind and wave hours");
  return forecasts;
}

export function parseForecast(raw: unknown): Forecast {
  return parseBatch(raw, [centre])[0];
}

export async function downloadBatch(points: Point[], request = fetch, clock = Date.now) {
  const urls = forecastSources(points);
  const signal = AbortSignal.timeout(12000);
  async function get(url: string) {
    const response = await request(url, { signal, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Forecast request failed");
    return response.json();
  }
  const [wind, waves] = await Promise.all([get(urls.wind), get(urls.waves)]);
  const raw = { windSource: urls.wind, waveSource: urls.waves, retrieved: clock(), wind, waves };
  return { forecasts: parseBatch(raw, points), serialized: JSON.stringify(raw) };
}

export async function downloadForecast(request = fetch, clock = Date.now) {
  const { forecasts, serialized } = await downloadBatch([centre], request, clock);
  return { forecast: forecasts[0], serialized };
}
