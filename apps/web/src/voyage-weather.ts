import { cacheAge, hour, type Forecast } from "./ionian-forecast";
import { position, type WeatherField } from "./voyage-planner";

export const plannerKey = "sailboat-planner-dwd-v1";
export const plannerPoints = [0, 2, 4, 6, 8, 10, 12].flatMap(row => [1, 4, 7].map(lane => {
  const p = position(row, lane);
  return { latitude: +p.latitude.toFixed(4), longitude: +p.longitude.toFixed(4) };
}));

function interpolate(values: Map<number, number | null>, timestamp: number) {
  const lower = Math.floor(timestamp / hour) * hour;
  const a = values.get(lower);
  if (timestamp === lower) return a ?? null;
  const b = values.get(lower + hour);
  return a == null || b == null ? null : a + (b - a) * (timestamp - lower) / hour;
}

export function forecastField(batch: Forecast[], midnight: number, now: number): WeatherField {
  const retrieved = batch[0]?.retrieved;
  if (!retrieved || batch.length !== plannerPoints.length || batch.some(f => f.retrieved !== retrieved) ||
      now < retrieved || now - retrieved >= cacheAge) throw new Error("Forecast unavailable or expired. Refresh the planner forecast.");
  if (!Number.isFinite(midnight) || midnight % (24 * hour)) throw new Error("Choose a UTC departure date.");
  // Resolve the closest returned cell per model once for each grid point and edge midpoint.
  const cells = new Map<number, { wind?: Forecast["wind"]; waves?: Forecast["waves"] }>();
  return (row, lane, time) => {
    const key = row * 100 + lane;
    let pair = cells.get(key);
    if (!pair) {
      const p = position(row, lane);
      function nearest(field: "wind" | "waves") {
        let best: Forecast["wind"] | undefined;
        let limit = 12;
        for (const forecast of batch) {
          const cell = forecast[field];
          const nm = 60 * Math.hypot(cell.latitude - p.latitude,
            (cell.longitude - p.longitude) * Math.cos(p.latitude * Math.PI / 180));
          if (nm <= limit) { best = cell; limit = nm; }
        }
        return best;
      }
      pair = { wind: nearest("wind"), waves: nearest("waves") };
      cells.set(key, pair);
    }
    if (!pair.wind || !pair.waves) return null;
    const timestamp = midnight + Math.round(time * hour);
    const wind = interpolate(pair.wind.values, timestamp);
    const wave = interpolate(pair.waves.values, timestamp);
    return wind === null || wave === null ? null : { wind, wave };
  };
}
