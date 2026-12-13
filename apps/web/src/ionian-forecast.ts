// Fixed bench point. No vessel position, route or user settings enter these requests.
const query = "latitude=39.27&longitude=20.33&forecast_days=2&timeformat=unixtime&cell_selection=sea";
export const sources = {
  wind: `https://api.open-meteo.com/v1/forecast?${query}&hourly=wind_speed_10m&wind_speed_unit=kn&models=icon_global`,
  waves: `https://marine-api.open-meteo.com/v1/marine?${query}&hourly=wave_height&models=gwam`,
};
export const hour = 3600000;
export const cacheAge = 6 * hour;
export const forecastKey = "sailboat-ionian-dwd-v1";

type Series = { latitude: number; longitude: number; values: Map<number, number | null> };
export type Forecast = { retrieved: number; wind: Series; waves: Series };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Missing forecast data");
  return value as Record<string, unknown>;
}

function series(raw: unknown, field: string, unit: string): Series {
  const { latitude, longitude, hourly, hourly_units, utc_offset_seconds } = object(raw);
  const units = object(hourly_units);
  const data = object(hourly);
  const times = data.time;
  const readings = data[field];
  if (typeof latitude !== "number" || !(Math.abs(latitude - 39.27) < 0.5) ||
      typeof longitude !== "number" || !(Math.abs(longitude - 20.33) < 0.5) ||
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

export function parseForecast(raw: unknown): Forecast {
  const data = object(raw);
  const retrieved = data.retrieved;
  if (data.windSource !== sources.wind || data.waveSource !== sources.waves ||
      typeof retrieved !== "number" || !Number.isSafeInteger(retrieved) || retrieved <= 0 ||
      retrieved > 8640000000000000) throw new Error("Unknown forecast source or retrieval time");
  const forecast = {
    retrieved,
    wind: series(data.wind, "wind_speed_10m", "kn"),
    waves: series(data.waves, "wave_height", "m"),
  };
  if (!rowsAt(forecast, retrieved).some(row => row.wind !== null && row.waves !== null))
    throw new Error("No matching wind and wave hours");
  return forecast;
}

export async function downloadForecast(request = fetch, clock = Date.now) {
  const signal = AbortSignal.timeout(12000);
  async function get(url: string) {
    const response = await request(url, { signal, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Forecast request failed");
    return response.json();
  }
  const [wind, waves] = await Promise.all([get(sources.wind), get(sources.waves)]);
  const raw = { windSource: sources.wind, waveSource: sources.waves, retrieved: clock(), wind, waves };
  return { forecast: parseForecast(raw), serialized: JSON.stringify(raw) };
}
