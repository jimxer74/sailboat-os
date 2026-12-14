import type { Point } from "./ionian-forecast";

export const atlanticLimitNm = 1000;
export const oceanDeadlineHours = 240;
const rad = Math.PI / 180;

const earthNm = 3440.065;
export function oceanDistance(a: Point, b: Point) {
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) *
    Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 2 * earthNm * Math.asin(Math.sqrt(Math.min(1, h)));
}

// Spherical interpolation along the shorter arc. Used only within the eastern
// Atlantic extract, where endpoints cannot be antipodal or span the date line.
export function oceanArc(a: Point, b: Point) {
  function vector(p: Point) {
    const lat = p.latitude * rad, lon = p.longitude * rad;
    return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  }
  const u = vector(a), v = vector(b);
  const angle = 2 * Math.asin(Math.hypot(...u.map((x, i) => x - v[i])) / 2);
  const nm = earthNm * angle;
  const count = Math.ceil(nm / 100);
  const turns: Point[] = [];
  for (let i = 1; i < count; i++) {
    const f = i / count;
    const [x, y, z] = u.map((c, j) => c * Math.sin((1 - f) * angle) + v[j] * Math.sin(f * angle));
    turns.push({ latitude: Math.atan2(z, Math.hypot(x, y)) / rad, longitude: Math.atan2(y, x) / rad });
  }
  return { nm, turns };
}
