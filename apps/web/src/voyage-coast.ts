import { land } from "./voyage-land";

type XY = [number, number];
const cross = (a: XY, b: XY, c: XY) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Squared distance in a local projection, in latitude degrees squared.
function distance2(p: XY, a: XY, b: XY, scale: number) {
  const x = (p[0] - a[0]) * scale, y = p[1] - a[1];
  const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.min(1, Math.max(0, (x * dx + y * dy) / length2)) : 0;
  return (x - t * dx) ** 2 + (y - t * dy) ** 2;
}

// Reject intersections including boundary touches and travel along a polygon edge.
export function touchesLand(a: XY, b: XY, polygons = land, clearanceNM = 0, scale = 1) {
  const pad = clearanceNM / 60, limit = pad ** 2;
  const left = Math.min(a[0], b[0]) - pad / scale, right = Math.max(a[0], b[0]) + pad / scale;
  const bottom = Math.min(a[1], b[1]) - pad, top = Math.max(a[1], b[1]) + pad;
  for (const ring of polygons) {
    let inside = false;
    let p = ring[ring.length - 1];
    for (const q of ring) {
      if ((p[1] > a[1]) !== (q[1] > a[1]) &&
          a[0] < p[0] + (q[0] - p[0]) * (a[1] - p[1]) / (q[1] - p[1])) inside = !inside;
      if (Math.max(a[0], b[0]) >= Math.min(p[0], q[0]) && Math.min(a[0], b[0]) <= Math.max(p[0], q[0]) &&
          Math.max(a[1], b[1]) >= Math.min(p[1], q[1]) && Math.min(a[1], b[1]) <= Math.max(p[1], q[1]) &&
          cross(a, b, p) * cross(a, b, q) <= 0 && cross(p, q, a) * cross(p, q, b) <= 0) return true;
      // For disjoint segments the minimum occurs at an endpoint of one of them.
      if (pad && Math.max(p[0], q[0]) >= left && Math.min(p[0], q[0]) <= right &&
          Math.max(p[1], q[1]) >= bottom && Math.min(p[1], q[1]) <= top &&
          (distance2(a, p, q, scale) <= limit || distance2(b, p, q, scale) <= limit ||
           distance2(p, a, b, scale) <= limit || distance2(q, a, b, scale) <= limit)) return true;
      p = q;
    }
    if (inside) return true;
  }
  return false;
}
