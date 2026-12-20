import {
  bindExpectedGustBatch, candidateGustSources, hour, parseFixtureGustBatch, type Forecast, type Point,
} from "../../ionian-forecast";
import { plannerPoints } from "../../voyage-weather";

export const fixtureMidnightUtcMs = Date.UTC(2026, 11, 19);
export const fixtureRetrievedUtcMs = fixtureMidnightUtcMs - 2 * hour;
export const fixtureDays = 2 as const;
export const fixtureSlots = 48;
export const fixturePoints: Point[] = plannerPoints;

function cell(point: Point, index: number, gusts: (number | null)[]) {
  const time = Array.from({ length: fixtureSlots }, (_, i) => (fixtureMidnightUtcMs + i * hour) / 1000);
  return {
    latitude: point.latitude, longitude: point.longitude, utc_offset_seconds: 0, generationtime_ms: 12.3,
    ...(index ? { location_id: index } : {}),
    hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°", wave_height: "m",
      wave_direction: "°", wave_period: "s", wind_gusts_10m: "kn" },
    hourly: {
      time, wind_speed_10m: time.map(() => 14), wind_direction_10m: time.map(() => 270),
      wave_height: time.map(() => 1.25), wave_direction: time.map(() => 270), wave_period: time.map(() => 5),
      wind_gusts_10m: gusts,
    },
  };
}

/** Distinct interval gusts. Slot 0 is the midnight sentinel. Slot 9 is a coverage gap on the 08:00–09:00Z interval. */
export function fixtureGusts(cellIndex: number): (number | null)[] {
  return Array.from({ length: fixtureSlots }, (_, i) => {
    if (i === 0) return 55;
    if (i === 9) return null;
    if (i === 8) return cellIndex === 1 ? 42 : 24 + (cellIndex % 3);
    if (cellIndex === 0) return 18 + i;
    if (cellIndex === 1) return 28 + i;
    return 16 + (cellIndex % 5) + i;
  });
}

export function buildTwoDayFixture(points: Point[] = fixturePoints) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 120)
    throw new RangeError("Fixture requires 2–120 sea cells");
  const sources = candidateGustSources(points, fixtureDays);
  const wind = points.map((point, index) => cell(point, index, fixtureGusts(index)));
  const waves = points.map((point, index) => cell(point, index, fixtureGusts(index)));
  const forecasts = parseFixtureGustBatch({
    retrieved: fixtureRetrievedUtcMs, windSource: sources.wind, waveSource: sources.waves, wind, waves,
  }, points, fixtureDays);
  const binding = bindExpectedGustBatch(forecasts, sources.wind);
  if (!binding.ok) throw new Error("Fixture gust source binding failed");
  return { sources, forecasts, binding, midnightUtcMs: fixtureMidnightUtcMs, points };
}

export const maxGustCopyEntries = 2 * 120 * fixtureSlots;

export function perturbGustBatch(batch: Forecast[], addedKn: number, copyBudget = { entries: 0 }): Forecast[] {
  if (!addedKn) return batch;
  let pending = 0;
  for (const forecast of batch) {
    if (!(forecast.gust?.values instanceof Map)) throw new RangeError("Gust series map is malformed");
    pending += forecast.gust.values.size;
  }
  if (copyBudget.entries + pending > maxGustCopyEntries)
    throw new RangeError("Gust copy budget exceeded");
  return batch.map(forecast => {
    if (!forecast.gust) return forecast;
    const values = new Map<number, number | null>();
    for (const [time, value] of forecast.gust.values) {
      copyBudget.entries++;
      values.set(time, value == null ? null : value + addedKn);
    }
    return { ...forecast, gust: { ...forecast.gust, values } };
  });
}
