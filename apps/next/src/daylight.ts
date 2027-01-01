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

/** Epoch milliseconds, WGS84 [longitude, latitude] degrees. Both events belong
 * to the UTC date of the instant, even before dawn. Display to minutes only.
 * Within this Ionian box each UTC half-day has exactly one crossing. */
export function daylightAt(at: number | null | undefined, position: readonly [number, number] | null | undefined) {
  if (at == null || !Number.isSafeInteger(at) || at < Date.UTC(2020, 0) || at >= Date.UTC(2036, 0)) return null;
  if (!Array.isArray(position) || position.length !== 2) return null;
  const [lon, lat] = position;
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < 19 || lon > 21 || lat < 39 || lat > 40) return null;
  const midnight = Math.floor(at / day) * day;
  const noon = midnight + day / 2;
  function crossing(low: number, high: number, rising: boolean): number {
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (aboveHorizon(mid, lon, lat) === rising) high = mid;
      else low = mid;
    }
    return high;
  }
  const sunrise = crossing(midnight, noon, true);
  const sunset = crossing(noon, midnight + day, false);
  return { sunrise, sunset, daylight: at >= sunrise && at < sunset };
}
