import { atlanticLimitNm, oceanArc, oceanDistance } from "./voyage-ocean";
import { regions } from "./voyage-coast-index";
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
type Box = { west: number; south: number; east: number; north: number };
export const region: Box = regions[0];
function intersects(a: Box, b: Box) {
  return a.east >= b.west && a.west <= b.east && a.north >= b.south && a.south <= b.north;
}
function contains(area: Box, box: Box) {
  return box.west <= box.east && box.south <= box.north && box.west > area.west &&
    box.east < area.east && box.south > area.south && box.north < area.north;
}
// Adjacent packs may overlap (Gibraltar). Require uninterrupted coverage
// across every latitude band, including the outer edges of the route box.
function detailed(box: Box) {
  if (box.west > box.east || box.south > box.north) return false;
  const local = regions.filter(area => intersects(area, box)).sort((a, b) => a.west - b.west);
  if (local.some(area => contains(area, box))) return true;
  const cuts = local.flatMap(a => [a.south, a.north])
    .filter(y => y > box.south && y < box.north).sort((a, b) => a - b);
  let south = box.south;
  for (const north of [...cuts, box.north]) {
    let east = box.west;
    for (const a of local) {
      if (a.south < south && a.north > north && a.west < east) east = Math.max(east, a.east);
    }
    if (east <= box.east) return false;
    south = north;
  }
  return true;
}
function bounds({ mid, radius, scale }: View) {
  return { west: mid.longitude - radius / scale, east: mid.longitude + radius / scale,
    south: mid.latitude - radius, north: mid.latitude + radius };
}

export function coverage(view?: View) {
  if (!view) return "Natural Earth";
  const box = bounds(view);
  const local = regions.filter(area => intersects(area, box));
  if (!local.length) return "Natural Earth";
  const single = local.find(area => contains(area, box));
  if (single) return single.name + " detail";
  return local.map(area => area.name + " detail").join(" + ") + (detailed(box) ? "" : " + Natural Earth");
}

function extract(database: string, precision: number, box: Box, seen?: Set<string>) {
  const { west, east, south, north } = box;
  const rings: XY[][] = [];
  for (const line of database.split("\n")) {
    const [w, s, e, n, data] = line.split(",");
    if (+w > east || +s > north || +e < west || +n < south) continue;
    if (seen?.has(line)) continue;
    seen?.add(line);
    const decoded = decode(data, precision);
    const ring = +w >= west && +s >= south && +e <= east && +n <= north ? decoded :
      clip(clip(clip(clip(decoded, 0, west, 1), 0, east, -1), 1, south, 1), 1, north, -1);
    if (ring.length) rings.push(ring);
  }
  return rings;
}

export async function coastline(view: View) {
  const box = bounds(view);
  const local = regions.filter(area => intersects(area, box));
  const single = local.find(area => contains(area, box));
  const complete = detailed(box);
  const seen = complete && !single ? new Set<string>() : undefined;
  const land: XY[][] = [];
  for (const area of single ? [single] : local) {
    const overlap = {
      west: Math.max(box.west, area.west), east: Math.min(box.east, area.east),
      south: Math.max(box.south, area.south), north: Math.min(box.north, area.north),
    };
    // Empty ocean is represented by the manifest. Missing chunks must reject
    // the whole request instead of being mistaken for an empty coastline.
    const tiles = area.chunks.filter(chunk => intersects(chunk, overlap));
    const modules = await Promise.all(tiles.map(tile => tile.load()));
    for (const { default: data } of modules) {
      if (!data) throw Error("Missing detailed coastline for " + area.name);
      // Across packs clip once to the view, never along the internal join.
      for (const ring of extract(data, 100000, complete ? box : overlap, seen)) land.push(ring);
    }
  }
  if (complete) return land;
  const world = await import("./voyage-world");
  let coarse = extract(world.default, 10000, box);
  // Remove each detailed rectangle from the fallback. Retain both boundaries.
  for (const area of local) {
    const outside: XY[][] = [];
    for (const ring of coarse) {
      const middle = clip(clip(ring, 0, area.west, 1), 0, area.east, -1);
      for (const piece of [clip(ring, 0, area.west, -1), clip(ring, 0, area.east, 1),
        clip(middle, 1, area.south, -1), clip(middle, 1, area.north, 1)]) {
        if (piece.length) outside.push(piece);
      }
    }
    coarse = outside;
  }
  return land.concat(coarse);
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
  // Latitude strips narrow the candidate set without simplifying any ring.
  const strips = new Map<number, typeof boxes>();
  const band = (latitude: number) => Math.floor(latitude * 60);
  for (const box of boxes) {
    for (let i = band(box.south); i <= band(box.north); i++) {
      if (!strips.has(i)) strips.set(i, []);
      strips.get(i)!.push(box);
    }
  }
  return (a: Point, b: Point) => {
    const lo = Math.min(a.longitude, b.longitude), hi = Math.max(a.longitude, b.longitude);
    const bottom = Math.min(a.latitude, b.latitude), top = Math.max(a.latitude, b.latitude);
    const start: XY = [a.longitude, a.latitude], end: XY = [b.longitude, b.latitude];
    for (let i = band(bottom); i <= band(top); i++) {
      for (const box of strips.get(i) ?? []) {
        if (i > band(bottom) && band(box.south) < i) continue;
        if (box.west <= hi && box.east >= lo && box.south <= top && box.north >= bottom &&
            touchesLand(start, end, [box.ring], clearance, scale)) return true;
      }
    }
    return false;
  };
}

export const maxWaypoints = 8;
export const maxPassageNm = 300;
export type CorridorCode = "too-many-waypoints" | "too-long" | "too-close" | "no-passage" |
  "invalid-coordinate" | "invalid-margin" | "date-line" | "point-conflict";

export class CorridorError extends Error {
  constructor(readonly code: CorridorCode, message: string, readonly limitNm?: number, readonly actualNm?: number) {
    super(message);
  }
}

export type RouteVertex = { position: Point; kind: "departure" | "waypoint" | "turn" | "arrival"; nm: number };
export type CoastCoverage = { covered: boolean; reason?: string };

// A map's source label describes the viewport. This checks only the actual
// route envelope and the evidence loaded for this calculation.
export function routeCoverage(box: Box, loaded: boolean): CoastCoverage {
  if (!detailed(box))
    return { covered: false, reason: "Detailed coastline does not cover the entire route. Land clearance is unknown." };
  if (!loaded) return { covered: false, reason: "Coastline data unavailable. Land clearance is unknown." };
  return { covered: true };
}

export class PointConflict extends CorridorError {
  constructor(message: string, readonly index: number, readonly scale: number) {
    super("point-conflict", message);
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
    throw new CorridorError("invalid-margin", "Enter a shore margin of 0–2 NM.");
  if (via.length > maxWaypoints) throw new CorridorError("too-many-waypoints", `Choose up to ${maxWaypoints} intermediate waypoints.`);
  const points = [start, ...via, end];
  for (const p of points) {
    if (!(Math.abs(p.latitude) <= 80 && Math.abs(p.longitude) <= 180))
      throw new CorridorError("invalid-coordinate", "Use decimal coordinates within 80° north or south and 180° east or west.");
  }
  const center = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const mid = { latitude: center(points.map(p => p.latitude)), longitude: center(points.map(p => p.longitude)) };
  const scale = Math.cos(mid.latitude * Math.PI / 180);
  // Arc samples shape the reference line. Only requested stops and coastal
  // detours require a return to the centre lane.
  const flexible = new Set<Point>();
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
    const gates = sections.slice(1).filter(s => !flexible.has(s.a)).map(s => s.first);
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
  const localMiles = 60 * grid.sections.reduce((total, section) => total + section.length, 0);
  const close = grid.sections.find(s => s.length * 60 < .1);
  if (close) throw new CorridorError("too-close", "Keep successive points at least 0.1 NM apart.", .1, close.length * 60);
  const atlantic = regions.find(r => r.name === "Eastern Atlantic")!;
  const ocean = localMiles > maxPassageNm && points.every(p => p.longitude > atlantic.west &&
    p.longitude < atlantic.east && p.latitude > atlantic.south && p.latitude < atlantic.north);
  const arcs = ocean ? grid.sections.map(s => oceanArc(s.a, s.b)) : [];
  for (const arc of arcs) for (const turn of arc.turns) flexible.add(turn);
  const miles = ocean ? arcs.reduce((sum, arc) => sum + arc.nm, 0) : localMiles;
  const limit = ocean ? atlanticLimitNm : maxPassageNm;
  if (miles > limit) throw new CorridorError("too-long",
    `Keep successive points at least 0.1 NM apart and the total within ${limit} NM. Requested ${miles.toFixed(2)} NM. Date line crossings are unsupported.`, limit, miles);

  const extent = () => Math.max(...grid.sections.flatMap(s => [s.a, s.b].map(p =>
    Math.max(Math.abs(p.longitude - mid.longitude) * scale + Math.abs(s.north) / 4,
      Math.abs(p.latitude - mid.latitude) + Math.abs(s.east) / 4)))) * 1.25 + clearance / 60;
  // Include the unsplit legs as well if a sample needs removing near land.
  const directRadius = extent();
  if (ocean) grid = build([start, ...arcs.flatMap((arc, i) => [...arc.turns, points[i + 1]])]);
  const loadedRadius = Math.max(directRadius, extent());
  let radius = loadedRadius;
  if (Math.abs(mid.longitude) + radius / scale >= 180) throw new CorridorError("date-line", "The search area crosses the date line.");
  let land = await coastline({ mid, radius, scale });
  // The northern edge gives the smallest NM per longitude degree.
  const marginScale = ocean ? Math.cos(atlantic.north * Math.PI / 180) : scale;
  const screen = () => {
    const test = blockers(land, clearance, marginScale);
    const outside = (p: Point) => p.longitude <= atlantic.west || p.longitude >= atlantic.east ||
      p.latitude <= atlantic.south || p.latitude >= atlantic.north;
    return ocean ? (a: Point, b: Point) => outside(a) || outside(b) || test(a, b) : test;
  };
  let blocked = screen();
  points.forEach((p, i) => {
    if (!blocked(p, p)) return;
    const label = i === 0 ? "Departure" : i === points.length - 1 ? "Arrival" : `Waypoint ${i}`;
    const xy: XY = [p.longitude, p.latitude];
    if (touchesLand(xy, xy, land)) throw new PointConflict(`${label} touches mapped land. Choose an offshore point.`, i, scale);
    throw new PointConflict(`${label} is within the ${clearance} NM shore margin. Choose a point farther offshore.`, i, scale);
  });
  // A connected grid can skirt land even when its centre line crosses it.
  // Retain a checked chain for the preview without constraining weather search.
  function previewBends({ a, b, first, rows }: typeof grid.sections[number]) {
    if (!blocked(a, b)) return [];
    let paths = new Map([[4, { cost: 0, points: [a] }]]);
    for (let row = first; row < first + rows; row++) {
      const next = new Map<number, { cost: number; points: Point[] }>();
      for (const [lane, path] of paths) for (const to of [lane, lane - 1, lane + 1]) {
        if (to < 0 || to > 8 || (row + 1 === first + rows && to !== 4)) continue;
        const p = path.points.at(-1)!, q = grid.position(row + 1, to);
        const cost = path.cost + Math.hypot(q.latitude - p.latitude, (q.longitude - p.longitude) * scale);
        if (cost >= (next.get(to)?.cost ?? Infinity) || blocked(p, q)) continue;
        next.set(to, { cost, points: [...path.points, q] });
      }
      paths = next;
    }
    const chain = paths.get(4)?.points;
    if (!chain) return undefined;
    const bends: Point[] = [];
    for (let i = 0; i < chain.length - 1;) {
      let j = chain.length - 1;
      while (j > i + 1 && blocked(chain[i], chain[j])) j--;
      if (j < chain.length - 1) bends.push(chain[j]);
      i = j;
    }
    return bends;
  }
  // Intermediate arc samples are optional steering points. Remove a blocked
  // sample so the coastal search can detour around its island.
  if (ocean) {
    const path = [start, ...arcs.flatMap((arc, i) =>
      [...arc.turns.filter(p => !blocked(p, p)), points[i + 1]])];
    grid = build(path);
  }
  let previews = grid.sections.map(previewBends);
  if (previews.includes(undefined)) {
    const path = [start];
    for (const [i, { a, b, length }] of grid.sections.entries()) {
      if (blocked(a, b)) {
        const center = { latitude: (a.latitude + b.latitude) / 2, longitude: (a.longitude + b.longitude) / 2 };
        let bends: Point[] | undefined;
        const sizes = [Math.max(length * .85, .05), Math.max(length * 1.6, .25)];
        // Reuse the loaded window for dense single-leg archipelago searches.
        const reuse = !ocean && grid.sections.length === 1 && land.length > 1000;
        if (reuse) sizes.unshift(radius - clearance / 60);
        for (const size of sizes) {
          if (Math.abs(center.longitude) + size / scale >= 180) continue;
          const view = { mid: center, radius: size, scale };
          const coast = reuse && size === sizes[0] ? land : await coastline({ ...view, radius: size + clearance / 60 * scale / marginScale });
          const check = edgeCheck(coast, view, clearance, marginScale);
          bends = coastalDetour(a, b, view, check);
          if (bends) break;
        }
        if (!bends) throw new CorridorError("no-passage", `No continuous passage found around mapped land on section ${i + 1} with a ${clearance} NM shore margin. The search may miss narrow openings. Check the points or split this section with an offshore waypoint.`);
        path.push(...bends);
      }
      path.push(b);
    }
    grid = build(path);
    if (grid.sections.length > maxSections) throw new CorridorError("no-passage", "Too many coastal turns for one search. Split this passage into shorter trips.");
    // The full lane envelope already includes the margin. Keep the existing
    // window when only the optional preview padding would require a reload.
    radius = (extent() - clearance / 60) / 1.25 * 1.02 + clearance / 60;
    if (Math.abs(mid.longitude) + radius / scale >= 180) throw new CorridorError("date-line", "The detour crosses the date line.");
    if (radius > loadedRadius) {
      land = await coastline({ mid, radius, scale });
      blocked = blockers(land, clearance, scale);
    } else radius = loadedRadius;
    if (grid.sections.some(s => blocked(s.a, s.b))) throw new CorridorError("no-passage", "Could not verify the detour against mapped land.");
    previews = grid.sections.map(() => []);
  }
  const route: RouteVertex[] = [{ position: start, kind: "departure", nm: 0 }];
  function append(position: Point, kind: RouteVertex["kind"]) {
    const prev = route.at(-1)!.position;
    const nm = ocean ? oceanDistance(prev, position) : 60 * Math.hypot(position.latitude - prev.latitude,
      (position.longitude - prev.longitude) * Math.cos((position.latitude + prev.latitude) * Math.PI / 360));
    route.push({ position, kind, nm });
  }
  grid.sections.forEach((s, i) => {
    for (const turn of previews[i]!) append(turn, "turn");
    append(s.b, i === grid.sections.length - 1 ? "arrival" : grid.stops.includes(s.first + s.rows) ? "waypoint" : "turn");
  });
  const lat = route.map(v => v.position.latitude), lon = route.map(v => v.position.longitude);
  const bbox = { west: Math.min(...lon), east: Math.max(...lon), north: Math.max(...lat), south: Math.min(...lat) };
  const legs = route.slice(1).map(({ position, nm }, i) => ({ from: route[i].position, to: position, nm }));
  const coverage = routeCoverage(bbox, true);
  // A covered preview near the outer boundary can still have off-centre
  // weather lanes in coarse water. Exclude those edges, including tacks.
  if (coverage.covered && !detailed(bounds({ mid, radius, scale }))) {
    const landBlocked = blocked;
    blocked = (a, b) => !detailed({
      west: Math.min(a.longitude, b.longitude), east: Math.max(a.longitude, b.longitude),
      south: Math.min(a.latitude, b.latitude), north: Math.max(a.latitude, b.latitude),
    }) || landBlocked(a, b);
  }
  return { ...grid, ocean, land, scale, mid, radius, miles, blocked, clearance, route, legs, bbox,
    routeNm: legs.reduce((total, leg) => total + leg.nm, 0), coverage };
}

// A* always starts in water. Testing every crossing is sufficient for its
// connected edges. The planner independently checks complete polygons again.
function edgeCheck(land: XY[][], view: View, clearance: number, marginScale: number) {
  const pad = clearance / 60;
  // A 2D index keeps fine harbour searches local even on long passages.
  const side = 192;
  const bins: XY[][][] = Array.from({ length: side * side }, () => []);
  const bin = (v: number) => Math.max(0, Math.min(side - 1, Math.floor(side / 2 * (1 + v / view.radius))));
  const col = (lon: number) => bin((lon - view.mid.longitude) * view.scale);
  const row = (lat: number) => bin(lat - view.mid.latitude);
  // Expand queries instead of duplicating every edge across the margin.
  const dx = pad / marginScale;
  for (const ring of land) {
    let p = ring.at(-1)!;
    for (const q of ring) {
      const edge = [p, q];
      const east = col(Math.max(p[0], q[0])), north = row(Math.max(p[1], q[1]));
      for (let x = col(Math.min(p[0], q[0])); x <= east; x++)
        for (let y = row(Math.min(p[1], q[1])); y <= north; y++) bins[y * side + x].push(edge);
      p = q;
    }
  }
  return (a: Point, b: Point) => {
    const start: XY = [a.longitude, a.latitude], end: XY = [b.longitude, b.latitude];
    const east = col(Math.max(a.longitude, b.longitude) + dx), north = row(Math.max(a.latitude, b.latitude) + pad);
    for (let x = col(Math.min(a.longitude, b.longitude) - dx); x <= east; x++)
      for (let y = row(Math.min(a.latitude, b.latitude) - pad); y <= north; y++) {
        const edges = bins[y * side + x];
        if (edges.length && touchesLand(start, end, edges, clearance, marginScale)) return true;
      }
    return false;
  };
}
