import { land } from "./voyage-land";

type XY = [number, number];
const cross = (a: XY, b: XY, c: XY) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Reject intersections including boundary touches and travel along a polygon edge.
export function touchesLand(a: XY, b: XY, polygons = land) {
  for (const ring of polygons) {
    let inside = false;
    let p = ring[ring.length - 1];
    for (const q of ring) {
      if ((p[1] > a[1]) !== (q[1] > a[1]) &&
          a[0] < p[0] + (q[0] - p[0]) * (a[1] - p[1]) / (q[1] - p[1])) inside = !inside;
      if (Math.max(a[0], b[0]) >= Math.min(p[0], q[0]) && Math.min(a[0], b[0]) <= Math.max(p[0], q[0]) &&
          Math.max(a[1], b[1]) >= Math.min(p[1], q[1]) && Math.min(a[1], b[1]) <= Math.max(p[1], q[1]) &&
          cross(a, b, p) * cross(a, b, q) <= 0 && cross(p, q, a) * cross(p, q, b) <= 0) return true;
      p = q;
    }
    if (inside) return true;
  }
  return false;
}
