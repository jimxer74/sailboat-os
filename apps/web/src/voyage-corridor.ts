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


export type View = { mid: Point; radius: number; scale: number };
export async function coastline({ mid, radius, scale }: View) {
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
  return land;
}

export type Corridor = Awaited<ReturnType<typeof corridor>>;
export async function corridor(start: Point, end: Point, via: Point[] = []) {
  if (via.length > 2) throw Error("Choose up to two intermediate waypoints.");
  const points = [start, ...via, end];
  for (const p of points) {
    if (!(Math.abs(p.latitude) <= 80 && Math.abs(p.longitude) <= 180))
      throw Error("Use decimal coordinates within 80° north or south and 180° east or west.");
  }
  const center = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const mid = { latitude: center(points.map(p => p.latitude)), longitude: center(points.map(p => p.longitude)) };
  const scale = Math.cos(mid.latitude * Math.PI / 180);
  const sections = points.slice(1).map((b, i) => {
    const a = points[i];
    const east = (b.longitude - a.longitude) * scale, north = b.latitude - a.latitude;
    return { a, b, east, north, length: Math.hypot(east, north), rows: 2, first: 0 };
  });
  const miles = 60 * sections.reduce((total, section) => total + section.length, 0);
  if (sections.some(s => s.length * 60 < 1) || miles > 180)
    throw Error("Keep successive points at least 1 NM apart and the total within 180 NM. Date line crossings are unsupported.");
  // Every waypoint occupies an even row so that it receives a forecast request.
  for (let rows = sections.length * 2; rows < 12; rows += 2)
    sections.reduce((a, b) => a.length / a.rows >= b.length / b.rows ? a : b).rows += 2;
  sections.forEach((s, i) => { if (i) s.first = sections[i - 1].first + sections[i - 1].rows; });
  const stops = sections.slice(1).map(s => s.first);
  const section = (row: number) => sections.find(s => row < s.first + s.rows) ?? sections.at(-1)!;
  function position(row: number, lane: number, sectionRow = row) {
    const { a, b, north, first, rows, east } = section(sectionRow);
    const f = (row - first) / rows, side = (lane - 4) / 16;
    if (lane === 4 && f === 0) return a;
    if (lane === 4 && f === 1) return b;
    return { latitude: a.latitude + north * f - east * side,
      longitude: a.longitude + (b.longitude - a.longitude) * f + north * side / scale };
  }
  function inverse(latitude: number, longitude: number, fromRow = 0) {
    const { a, north, east, length, first, rows } = section(fromRow);
    const x = (longitude - a.longitude) * scale, y = latitude - a.latitude;
    return { row: first + rows * (east * x + north * y) / length ** 2,
      lane: 4 + 16 * (north * x - east * y) / length ** 2 };
  }
  const radius = Math.max(...sections.flatMap(s => [s.a, s.b].map(p =>
    Math.max(Math.abs(p.longitude - mid.longitude) * scale + Math.abs(s.north) / 4,
      Math.abs(p.latitude - mid.latitude) + Math.abs(s.east) / 4)))) * 1.25;
  if (Math.abs(mid.longitude) + radius / scale >= 180) throw Error("The search area crosses the date line.");
  const land = await coastline({ mid, radius, scale });
  function blocked(a: Point, b: Point) {
    return touchesLand([a.longitude, a.latitude], [b.longitude, b.latitude], land);
  }
  if (blocked(start, start)) throw Error("Departure touches mapped land. Choose an offshore starting point.");
  if (blocked(end, end)) throw Error("Arrival touches mapped land. Choose an offshore arrival point.");
  via.forEach((p, i) => {
    if (blocked(p, p)) throw Error(`Waypoint ${i + 1} touches mapped land. Choose an offshore point.`);
  });
  return { position, inverse, land, scale, mid, radius, miles, blocked, stops, section };
}
