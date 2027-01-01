/**
 * Calculated SIM context only, independent of authored daylight windows.
 * USNO approximate Sun coordinates and equation of time (UTC approximates UT1):
 * https://aa.usno.navy.mil/faq/sun_approx
 * https://aa.usno.navy.mil/faq/RST_defs
 * At rise/set the geometric centre is 50 arcminutes below a level sea horizon.
 * The convention includes average refraction and solar radius. No terrain,
 * observer height, clouds, twilight, visibility or safe-arrival assessment.
 */
const rad = Math.PI / 180;
const day = 86_400_000;
const epoch = Date.UTC(2000, 0, 1, 12);
const horizon = Math.sin(-50 / 60 * rad);

function aboveHorizon(at: number, lon: number, lat: number): boolean {
  const days = (at - epoch) / day;
  const anomaly = (357.529 + 0.98560028 * days) * rad;
  const mean = (280.459 + 0.98564736 * days) * rad;
  const longitude = mean + (1.915 * Math.sin(anomaly) + 0.020 * Math.sin(2 * anomaly)) * rad;
  const tilt = (23.439 - 0.00000036 * days) * rad;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  // Equation of time in radians. Whole revolutions cancel inside the cosine.
  const hourAngle = ((at % day) / day - 0.5) * 2 * Math.PI + lon * rad + (mean - ascension);
  const sine = Math.sin(lat * rad) * Math.sin(declination)
    + Math.cos(lat * rad) * Math.cos(declination) * Math.cos(hourAngle);
  return sine >= horizon;
}

function crossing(low: number, high: number, light: (time: number) => boolean, rising: boolean): number {
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (light(mid) === rising) high = mid;
    else low = mid;
  }
  return high;
}

type Position = readonly [number, number];
type Step = { from: number; until: number; start: Position; end: Position };

function supported(at: number, position: Position | null | undefined): position is Position {
  if (!Number.isSafeInteger(at) || at < Date.UTC(2020, 0) || at >= Date.UTC(2036, 0)) return false;
  if (!Array.isArray(position) || position.length !== 2) return false;
  const [lon, lat] = position;
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 179 && Math.abs(lat) <= 60;
}

/** A complete geographic practice passage only. Interpolate exactly as the
 * chart does (the study projection is affine). At sailing speeds up to 60° of
 * latitude, where the Sun rises and sets every day, there is at most one transition in an hour. Do not bridge missing steps. */
export function passageLight(steps: readonly Step[], departure: number, arrival: number | null) {
  if (arrival === null || steps.length === 0 || steps.length > 24 ||
      steps[0]!.from !== departure || steps.at(-1)!.until !== arrival || arrival - departure > 14 * day) return null;
  const days: { from: number; until: number }[] = [];
  let previous: Step | undefined;
  let start: number | null = null;
  for (const step of steps) {
    const { from, until, start: a, end: b } = step;
    if (!supported(from, a) || !supported(until, b) || until <= from) return null;
    if (previous && (previous.until !== from || Math.abs(previous.end[0] - a[0]) > 1e-8 ||
        Math.abs(previous.end[1] - a[1]) > 1e-8)) return null;
    if (!previous && aboveHorizon(from, a[0], a[1])) start = from;
    previous = step;
    const light = (at: number) => {
      const t = (at - from) / (until - from);
      return aboveHorizon(at, a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]));
    };
    for (let left = from; left < until; left += 3_600_000) {
      const right = Math.min(until, left + 3_600_000);
      const rising = light(right);
      if (rising === (start !== null)) continue;
      const at = crossing(left, right, light, rising);
      if (start === null) start = at;
      else {
        days.push({ from: start, until: at });
        start = null;
      }
    }
  }
  if (start !== null && start < arrival) days.push({ from: start, until: arrival });
  return { from: departure, until: arrival, days };
}

/** Epoch milliseconds, WGS84 [longitude, latitude] degrees. Both events belong
 * to the UTC date of the instant, even before dawn, as long as the Sun is highest
 * near the middle of it. From 30° east or west on they belong to the day by the
 * Sun there. Display to minutes only. Each half-day then has exactly one crossing. */
export function daylightAt(at: number | null | undefined, position: readonly [number, number] | null | undefined) {
  if (at == null || !supported(at, position)) return null;
  const [lon, lat] = position;
  const shift = Math.abs(lon) <= 30 ? 0 : Math.round(lon / 15) * 3_600_000;
  const midnight = Math.floor((at + shift) / day) * day - shift;
  const noon = midnight + day / 2;
  const light = (time: number) => aboveHorizon(time, lon, lat);
  const sunrise = crossing(midnight, noon, light, true);
  const sunset = crossing(noon, midnight + day, light, false);
  return { sunrise, sunset, daylight: at >= sunrise && at < sunset };
}
