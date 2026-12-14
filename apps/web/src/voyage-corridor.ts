import { coastalDetour, maxSections } from "./voyage-detour";
import type { Point } from "./ionian-forecast";
import { touchesLand } from "./voyage-coast";

type XY = [number, number];
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function decode(line: string, precision: number) {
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
  while (i < line.length) points.push([(x += delta()) / precision, (y += delta()) / precision]);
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
export const region = { west: 14, south: 35, east: 24, north: 41.5 };
function bounds({ mid, radius, scale }: View) {
  return { west: mid.longitude - radius / scale, east: mid.longitude + radius / scale,
    south: mid.latitude - radius, north: mid.latitude + radius };
}

export function coverage(view?: View) {
  if (!view) return "Natural Earth";
  const { west, east, south, north } = bounds(view);
  if (east < region.west || west > region.east || north < region.south || south > region.north) return "Natural Earth";
  return west > region.west && east < region.east && south > region.south && north < region.north
    ? "Ionian detail" : "Ionian detail + Natural Earth";
}

function extract(database: string, precision: number, box: typeof region) {
  const { west, east, south, north } = box;
  const rings: XY[][] = [];
  for (const line of database.split("\n")) {
    const [w, s, e, n, data] = line.split(",");
    if (+w > east || +s > north || +e < west || +n < south) continue;
    const ring = clip(clip(clip(clip(decode(data, precision), 0, west, 1), 0, east, -1), 1, south, 1), 1, north, -1);
    if (ring.length) rings.push(ring);
  }
  return rings;
}

export async function coastline(view: View) {
  const box = bounds(view);
  const source = coverage(view);
  const land: XY[][] = [];
  if (source !== "Natural Earth") {
    const local = await import("./voyage-ionian-land");
    land.push(...extract(local.default, 100000, {
      west: Math.max(box.west, region.west), east: Math.min(box.east, region.east),
      south: Math.max(box.south, region.south), north: Math.min(box.north, region.north),
    }));
  }
  if (source === "Ionian detail") return land;
  const world = await import("./voyage-world");
  const coarse = extract(world.default, 10000, box);
  if (source === "Natural Earth") return coarse;
  // Retain Natural Earth only outside the detailed rectangle. Both sources
  // include the boundary itself so crossing a seam cannot open a thin gap.
  for (const ring of coarse) {
    const middle = clip(clip(ring, 0, region.west, 1), 0, region.east, -1);
    for (const piece of [clip(ring, 0, region.west, -1), clip(ring, 0, region.east, 1),
      clip(middle, 1, region.south, -1), clip(middle, 1, region.north, 1)]) {
      if (piece.length) land.push(piece);
    }
  }
  return land;
}

// Index once per search area. Most detailed tiles are far from any given leg.
function blockers(land: XY[][], clearance: number, scale: number) {
  const pad = clearance / 60;
  const boxes = land.map(ring => {
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    for (const [x, y] of ring) {
      west = Math.min(west, x); east = Math.max(east, x);
      south = Math.min(south, y); north = Math.max(north, y);
    }
    return { west: west - pad / scale, east: east + pad / scale, south: south - pad, north: north + pad, ring };
  });
  return (a: Point, b: Point) => {
    const lo = Math.min(a.longitude, b.longitude), hi = Math.max(a.longitude, b.longitude);
    const bottom = Math.min(a.latitude, b.latitude), top = Math.max(a.latitude, b.latitude);
    return boxes.some(box => box.west <= hi && box.east >= lo && box.south <= top && box.north >= bottom &&
      touchesLand([a.longitude, a.latitude], [b.longitude, b.latitude], [box.ring], clearance, scale));
  };
}

export class PointConflict extends Error {
  constructor(message: string, readonly index: number, readonly scale: number) {
    super(message);
  }
}

// Sample nearby points only. A route to each point still needs a full search.
export async function nearbyPoints(points: Point[], conflict: PointConflict, clearance: number) {
  const { index, scale } = conflict;
  const mid = points[index];
  const land = await coastline({ mid, radius: (4.1 + clearance) / 60, scale });
  const blocked = blockers(land, clearance, scale);
  const choices: { point: Point; nm: number; bearing: number }[] = [];
  for (const nm of [.1, .2, .4, .75, 1, 1.5, 2, 3, 4]) {
    if (choices.length && nm > 2 * choices[0].nm) break;
    for (let bearing = 0; bearing < 360; bearing += 15) {
      if (choices.some(c => Math.abs((bearing - c.bearing + 540) % 360 - 180) < 60)) continue;
      const angle = bearing * Math.PI / 180;
      const point = {
        latitude: +(mid.latitude + nm * Math.cos(angle) / 60).toFixed(5),
        longitude: +(mid.longitude + nm * Math.sin(angle) / (60 * scale)).toFixed(5),
      };
      if (Math.abs(point.latitude) > 80 || Math.abs(point.longitude) > 180) continue;
      if (points.some((p, i) => i !== index && Math.hypot(p.latitude - point.latitude,
        (p.longitude - point.longitude) * scale) * 60 < .1)) continue;
      if (blocked(point, point)) continue;
      choices.push({ point, nm, bearing });
      if (choices.length === 3) return choices;
    }
  }
  return choices;
}

export type Corridor = Awaited<ReturnType<typeof corridor>>;
export async function corridor(start: Point, end: Point, via: Point[] = [], clearance = 0) {
  if (!Number.isFinite(clearance) || clearance < 0 || clearance > 2)
    throw Error("Enter a shore margin of 0–2 NM.");
  if (via.length > 2) throw Error("Choose up to two intermediate waypoints.");
  const points = [start, ...via, end];
  for (const p of points) {
    if (!(Math.abs(p.latitude) <= 80 && Math.abs(p.longitude) <= 180))
      throw Error("Use decimal coordinates within 80° north or south and 180° east or west.");
  }
  const center = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const mid = { latitude: center(points.map(p => p.latitude)), longitude: center(points.map(p => p.longitude)) };
  const scale = Math.cos(mid.latitude * Math.PI / 180);
  function build(path: Point[]) {
    const sections = path.slice(1).map((b, i) => {
      const a = path[i];
      const east = (b.longitude - a.longitude) * scale, north = b.latitude - a.latitude;
      return { a, b, east, north, length: Math.hypot(east, north), rows: 2, first: 0 };
    });
    // Short approach legs each need a forecast station. Keep sampling the
    // longer legs about every 10 NM within the request budget.
    const desired = sections.reduce((sum, s) => sum + 2 * Math.ceil(60 * s.length / 10), 0);
    const long = sections.reduce((sum, s) => sum + s.length, 0) * 60 > 180;
    const budget = long || sections.length > 14 ? maxSections * 2 : 28;
    const levels = Math.max(12, sections.length * 2, Math.min(budget, desired));
    // Keep the side forecast stations near the centre on offshore crossings.
    const spacing = (length: number) => long ? Math.max(16, 60 * length / 5) : 16;
    // Every waypoint occupies an even row so that it receives a forecast request.
    for (let rows = sections.length * 2; rows < levels; rows += 2)
      sections.reduce((a, b) => a.length / a.rows >= b.length / b.rows ? a : b).rows += 2;
    sections.forEach((s, i) => { if (i) s.first = sections[i - 1].first + sections[i - 1].rows; });
    const gates = sections.slice(1).map(s => s.first);
    const section = (row: number) => sections.find(s => row < s.first + s.rows) ?? sections.at(-1)!;
    function position(row: number, lane: number, sectionRow = row) {
      const { a, b, north, first, rows, east, length } = section(sectionRow);
      const f = (row - first) / rows, side = (lane - 4) / spacing(length);
      if (lane === 4 && f === 0) return a;
      if (lane === 4 && f === 1) return b;
      return { latitude: a.latitude + north * f - east * side,
        longitude: a.longitude + (b.longitude - a.longitude) * f + north * side / scale };
    }
    function inverse(latitude: number, longitude: number, fromRow = 0) {
      const { a, north, east, length, first, rows } = section(fromRow);
      const x = (longitude - a.longitude) * scale, y = latitude - a.latitude;
      return { row: first + rows * (east * x + north * y) / length ** 2,
        lane: 4 + spacing(length) * (north * x - east * y) / length ** 2 };
    }
    const stops = sections.filter(s => via.includes(s.a)).map(s => s.first);
    return { position: Object.assign(position, { levels }), inverse, section, sections, gates, stops, levels };
  }
  let grid = build(points);
  const miles = 60 * grid.sections.reduce((total, section) => total + section.length, 0);
  if (grid.sections.some(s => s.length * 60 < .1) || miles > 300)
    throw Error("Keep successive points at least 0.1 NM apart and the total within 300 NM. Date line crossings are unsupported.");
  const extent = () => Math.max(...grid.sections.flatMap(s => [s.a, s.b].map(p =>
    Math.max(Math.abs(p.longitude - mid.longitude) * scale + Math.abs(s.north) / 4,
      Math.abs(p.latitude - mid.latitude) + Math.abs(s.east) / 4)))) * 1.25 + clearance / 60;
  let radius = extent();
  if (Math.abs(mid.longitude) + radius / scale >= 180) throw Error("The search area crosses the date line.");
  let land = await coastline({ mid, radius, scale });
  let blocked = blockers(land, clearance, scale);
  points.forEach((p, i) => {
    if (!blocked(p, p)) return;
    const label = i === 0 ? "Departure" : i === points.length - 1 ? "Arrival" : `Waypoint ${i}`;
    const xy: XY = [p.longitude, p.latitude];
    if (touchesLand(xy, xy, land)) throw new PointConflict(`${label} touches mapped land. Choose an offshore point.`, i, scale);
    throw new PointConflict(`${label} is within the ${clearance} NM shore margin. Choose a point farther offshore.`, i, scale);
  });
  // Keep the original search space if a continuous chain of grid edges exists.
  function connected(first: number, rows: number) {
    let reachable = new Set([4]);
    for (let row = first; row < first + rows; row++) {
      const next = new Set<number>();
      for (const lane of reachable) for (const to of [lane - 1, lane, lane + 1]) {
        if (to < 0 || to > 8 || next.has(to) || (row + 1 === first + rows && to !== 4)) continue;
        if (!blocked(grid.position(row, lane), grid.position(row + 1, to))) next.add(to);
      }
      reachable = next;
    }
    return reachable.has(4);
  }
  if (grid.sections.some(s => blocked(s.a, s.b) && !connected(s.first, s.rows))) {
    const path = [start];
    for (const [i, { a, b, length }] of grid.sections.entries()) {
      if (blocked(a, b)) {
        const center = { latitude: (a.latitude + b.latitude) / 2, longitude: (a.longitude + b.longitude) / 2 };
        let bends: Point[] | undefined;
        for (const size of [Math.max(length * .85, .05), Math.max(length * 1.6, .25)]) {
          if (Math.abs(center.longitude) + size / scale >= 180) continue;
          const view = { mid: center, radius: size, scale };
          const coast = await coastline({ ...view, radius: size + clearance / 60 });
          const check = edgeCheck(coast, view, clearance);
          bends = coastalDetour(a, b, view, check);
          if (bends) break;
        }
        if (!bends) throw Error(`No continuous passage found around mapped land on section ${i + 1} with a ${clearance} NM shore margin. The search may miss narrow openings. Check the points or split this section with an offshore waypoint.`);
        path.push(...bends);
      }
      path.push(b);
    }
    grid = build(path);
    if (grid.sections.length > maxSections) throw Error("Too many coastal turns for one search. Split this passage into shorter trips.");
    radius = extent();
    if (Math.abs(mid.longitude) + radius / scale >= 180) throw Error("The detour crosses the date line.");
    land = await coastline({ mid, radius, scale });
    blocked = blockers(land, clearance, scale);
    if (grid.sections.some(s => blocked(s.a, s.b))) throw Error("Could not verify the detour against mapped land.");
  }
  return { ...grid, land, scale, mid, radius, miles, blocked, clearance };
}

// A* always starts in water. Testing every crossing is sufficient for its
// connected edges. The planner independently checks complete polygons again.
function edgeCheck(land: XY[][], view: View, clearance: number) {
  const pad = clearance / 60;
  // A 2D index keeps fine harbour searches local even on long passages.
  const side = 192;
  const bins: XY[][][] = Array.from({ length: side * side }, () => []);
  const bin = (v: number) => Math.max(0, Math.min(side - 1, Math.floor(side / 2 * (1 + v / view.radius))));
  const col = (lon: number) => bin((lon - view.mid.longitude) * view.scale);
  const row = (lat: number) => bin(lat - view.mid.latitude);
  const dx = pad / view.scale;
  for (const ring of land) {
    let p = ring.at(-1)!;
    for (const q of ring) {
      const edge = [p, q];
      const east = col(Math.max(p[0], q[0]) + dx), north = row(Math.max(p[1], q[1]) + pad);
      for (let x = col(Math.min(p[0], q[0]) - dx); x <= east; x++)
        for (let y = row(Math.min(p[1], q[1]) - pad); y <= north; y++) bins[y * side + x].push(edge);
      p = q;
    }
  }
  return (a: Point, b: Point) => {
    const start: XY = [a.longitude, a.latitude], end: XY = [b.longitude, b.latitude];
    const east = col(Math.max(a.longitude, b.longitude)), north = row(Math.max(a.latitude, b.latitude));
    for (let x = col(Math.min(a.longitude, b.longitude)); x <= east; x++)
      for (let y = row(Math.min(a.latitude, b.latitude)); y <= north; y++) {
        const edges = bins[y * side + x];
        if (edges.length && touchesLand(start, end, edges, clearance, view.scale)) return true;
      }
    return false;
  };
}
