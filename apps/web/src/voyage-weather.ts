import { cacheAge, hour, type Forecast } from "./ionian-forecast";
import { position, type WeatherField } from "./voyage-planner";
import { blend, type CurrentField } from "./voyage-current";

export const plannerKey = "sailboat-planner-dwd-v2";
type Locator = typeof position & { levels?: number };
const stations = (locate: Locator) => (locate.levels ?? 12) / 2 + 1;
export const samplingPoints = (locate: Locator = position) => Array.from({ length: stations(locate) }, (_, i) => i * 2).flatMap(row => [1, 4, 7].map(lane => {
  const p = locate(row, lane);
  return { latitude: +p.latitude.toFixed(4), longitude: +p.longitude.toFixed(4) };
}));

export const plannerPoints = samplingPoints();

function interpolate(values: Map<number, number | null> | undefined, timestamp: number, kind: "scalar" | "direction" | "period" = "scalar") {
  if (!values) return null;
  const lower = Math.floor(timestamp / hour) * hour;
  const a = values.get(lower);
  if (a == null || (kind === "period" && a <= 0)) return null;
  if (timestamp === lower) return kind === "direction" ? a % 360 : a;
  const b = values.get(lower + hour);
  if (b == null || (kind === "period" && b <= 0)) return null;
  const fraction = (timestamp - lower) / hour;
  if (kind !== "direction") return a + (b - a) * fraction;
  const delta = (b - a + 540) % 360 - 180;
  return delta === -180 ? null : (a + delta * fraction + 360) % 360;
}

function validate(batch: Forecast[], midnight: number, now: number, locate: Locator) {
  const retrieved = batch[0]?.retrieved;
  if (!retrieved || batch.length !== stations(locate) * 3 || batch.some(f => f.retrieved !== retrieved) ||
      now < retrieved || now - retrieved >= cacheAge) throw new Error("Forecast unavailable or expired. Refresh the planner forecast.");
  if (!Number.isFinite(midnight) || midnight % (24 * hour)) throw new Error("Choose a UTC departure date.");
}

function nearest(batch: Forecast[], row: number, lane: number, field: "wind" | "waves" | "current", locate: typeof position) {
  return closest(batch, locate(row, lane), field);
}

function closest(batch: Forecast[], p: ReturnType<typeof position>, field: "wind" | "waves" | "current") {
  let best: Forecast["wind"] | undefined;
  let limit = 12;
  for (const forecast of batch) {
    const cell = forecast[field];
    if (!cell || !cell.values.size) continue;
    const nm = 60 * Math.hypot(cell.latitude - p.latitude,
      (cell.longitude - p.longitude) * Math.cos(p.latitude * Math.PI / 180));
    if (nm <= limit) { best = cell; limit = nm; }
  }
  return best;
}

/** Same 12 NM nearest-cell rule used by forecast sampling. Gusts reuse the returned wind cell. */
export function nearestWindCell(batch: Forecast[], point: ReturnType<typeof position>) {
  return closest(batch, point, "wind");
}

/** Same nearest-cell and later-tie rule as nearestWindCell, returning the owning Forecast identity. */
export function nearestWindForecast(batch: Forecast[], point: ReturnType<typeof position>) {
  const wind = nearestWindCell(batch, point);
  if (!wind) return undefined;
  return batch.find(forecast => forecast.wind === wind);
}

export function nearestGustSeries(batch: Forecast[], point: ReturnType<typeof position>) {
  return nearestWindForecast(batch, point)?.gust;
}

export function currentField(batch: Forecast[], midnight: number, now: number, locate = position): CurrentField {
  validate(batch, midnight, now, locate);
  if (!batch.every(f => f.current)) throw new Error("Refresh with ocean currents enabled to include them in this search.");
  const cells = new Map<string, Forecast["current"]>();
  return (row, lane, time) => {
    const key = row + "/" + lane;
    if (!cells.has(key)) cells.set(key, nearest(batch, row, lane, "current", locate));
    const cell = cells.get(key);
    function at(t: number) {
      const speed = cell?.values.get(t);
      const toward = cell?.direction?.get(t);
      if (speed === 0) return { speed, toward: 0 };
      return speed == null || toward == null ? null : { speed, toward: toward % 360 };
    }
    const t = midnight + Math.round(time * hour);
    const lower = Math.floor(t / hour) * hour;
    const a = at(lower);
    if (!a || lower === t) return a;
    const b = at(lower + hour);
    return b && blend(a, b, (t - lower) / hour);
  };
}

export function forecastField(batch: Forecast[], midnight: number, now: number, locate = position): WeatherField {
  validate(batch, midnight, now, locate);
  // Resolve the closest returned cell per model once for each grid point and edge midpoint.
  const cells = new Map<string, { wind?: Forecast["wind"]; waves?: Forecast["waves"] }>();
  return (row, lane, time) => {
    const key = row + "/" + lane;
    let pair = cells.get(key);
    if (!pair) {
      pair = { wind: nearest(batch, row, lane, "wind", locate), waves: nearest(batch, row, lane, "waves", locate) };
      cells.set(key, pair);
    }
    if (!pair.wind || !pair.waves) return null;
    const timestamp = midnight + Math.round(time * hour);
    const wind = interpolate(pair.wind.values, timestamp);
    const wave = interpolate(pair.waves.values, timestamp);
    const windFrom = interpolate(pair.wind.direction, timestamp, "direction");
    const waveFrom = interpolate(pair.waves.direction, timestamp, "direction");
    const period = interpolate(pair.waves.period, timestamp, "period");
    return wind === null || wave === null || windFrom === null || waveFrom === null || period === null
      ? null : { wind, wave, windFrom, waveFrom, period };
  };
}

// A preview retains known quantities independently. It never feeds partial
// samples to the polar, comfort model or strict route ranking.
export function previewWeather(batch: Forecast[], point: ReturnType<typeof position>, time: number, currents: boolean) {
  const wind = closest(batch, point, "wind"), waves = closest(batch, point, "waves");
  const current = currents ? closest(batch, point, "current") : undefined;
  const speed = interpolate(current?.values, time);
  return {
    wind: interpolate(wind?.values, time), wave: interpolate(waves?.values, time),
    windFrom: interpolate(wind?.direction, time, "direction"),
    waveFrom: interpolate(waves?.direction, time, "direction"),
    period: interpolate(waves?.period, time, "period"),
    current: speed, currentToward: interpolate(current?.direction, time, "direction"),
  };
}
