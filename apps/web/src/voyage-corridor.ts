import type { Point } from "./ionian-forecast";
import { touchesLand } from "./voyage-coast";

type XY = [number, number];
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function decode(line: string) {
  let i = 0, x = 0, y = 0;
  function delta() {
    let n = 0, bits = 0, chunk;
    do {
      chunk = alphabet.indexOf(line[i++]);
      n |= (chunk & 31) << bits;
      bits += 5;
    } while (chunk >= 32);
    return n & 1 ? -(n + 1) / 2 : n / 2;
  }
  const points: XY[] = [];
  while (i < line.length) points.push([(x += delta()) / 10000, (y += delta()) / 10000]);
  return points;
}

// Clip before the many repeated segment checks. Clip edges are outside the search grid.
function clip(points: XY[], axis: 0 | 1, bound: number, sign: number) {
  const output: XY[] = [];
  let a = points.at(-1)!;
  for (const b of points) {
    const inside = (b[axis] - bound) * sign >= 0;
    if (inside !== ((a[axis] - bound) * sign >= 0)) {
      const t = (bound - a[axis]) / (b[axis] - a[axis]);
      output.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
    if (inside) output.push(b);
    a = b;
  }
  return output;
}

export type Corridor = Awaited<ReturnType<typeof corridor>>;
export async function corridor(start: Point, end: Point) {
  for (const p of [start, end]) {
    if (!(Math.abs(p.latitude) <= 80 && Math.abs(p.longitude) <= 180))
      throw Error("Use decimal coordinates within 80° north or south and 180° east or west.");
  }
  const mid = { latitude: (start.latitude + end.latitude) / 2, longitude: (start.longitude + end.longitude) / 2 };
  const scale = Math.cos(mid.latitude * Math.PI / 180);
  const east = (end.longitude - start.longitude) * scale, north = end.latitude - start.latitude;
  const length = Math.hypot(east, north);
  const miles = 60 * length;
  if (miles < 1 || miles > 180) throw Error("Choose two locations 1–180 NM apart. Date line crossings are unsupported.");
  const radius = length * .7;
  if (Math.abs(mid.longitude) + radius / scale >= 180) throw Error("The search area crosses the date line.");
  function position(row: number, lane: number) {
    const f = row / 12, side = (lane - 4) / 16;
    return { latitude: start.latitude + north * f - east * side,
      longitude: start.longitude + (end.longitude - start.longitude) * f + north * side / scale };
  }
  function inverse(latitude: number, longitude: number) {
    const x = (longitude - start.longitude) * scale, y = latitude - start.latitude;
    return { row: 12 * (east * x + north * y) / length ** 2, lane: 4 + 16 * (north * x - east * y) / length ** 2 };
  }
  const left = mid.longitude - radius / scale, right = mid.longitude + radius / scale;
  const bottom = mid.latitude - radius, top = mid.latitude + radius;
  const land: XY[][] = [];
  const world = await import("./voyage-world");
  for (const line of world.default.split("\n")) {
    const [w, s, e, n, data] = line.split(",");
    if (+w > right || +s > top || +e < left || +n < bottom) continue;
    const ring = clip(clip(clip(clip(decode(data), 0, left, 1), 0, right, -1), 1, bottom, 1), 1, top, -1);
    if (ring.length) land.push(ring);
  }
  function blocked(a: Point, b: Point) {
    return touchesLand([a.longitude, a.latitude], [b.longitude, b.latitude], land);
  }
  if (blocked(start, start)) throw Error("Departure touches mapped land. Choose an offshore starting point.");
  if (blocked(end, end)) throw Error("Arrival touches mapped land. Choose an offshore arrival point.");
  return { position, inverse, land, scale, mid, radius, miles, blocked };
}
