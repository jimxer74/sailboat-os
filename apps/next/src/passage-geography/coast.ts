import type { Place } from "../angle.js";

/** WGS84 longitude then latitude, degrees. */
export type Position = readonly [longitude: number, latitude: number];
export type Bounds = readonly [west: number, south: number, east: number, north: number];
/** One box whose coastline has been checked against the source, ring by ring. Nothing is known between two of them. */
export type Region = {
  id: "ionian" | "cyclades";
  name: string;
  area: Bounds;
  dataset: string;
  centre: Position;
  /** Metres east of its own origin that its flat map begins at, so that a place in metres also tells its map. */
  eastingM: number;
  load: () => Promise<{ default: string }>;
  /** Of the whole module text, and the rings that meet the area. */
  length: number;
  digest: string;
  rings: number;
};
export const regions: readonly Region[] = Object.freeze([
  Object.freeze({ id: "ionian", name: "Paxos and Antipaxos", area: Object.freeze([20.02,39.10,20.34,39.36]) as Bounds,
    dataset: "osm-ionian-2026-12-13-1500-1e5", centre: [20.18,39.23], eastingM: 0,
    load: () => import("../../../web/src/voyage-ionian-land.js"),
    length: 1917008, digest: "f3f260a2b7428c3b871dba3cc9dd9a089dcb4e9884fd923614808e12a775144d", rings: 213 } as const),
  Object.freeze({ id: "cyclades", name: "Mykonos, Paros and Naxos", area: Object.freeze([25.04,37.02,25.60,37.58]) as Bounds,
    dataset: "osm-cyclades-2026-12-13-1500-1e5", centre: [25.32,37.30], eastingM: 500_000,
    load: () => import("../../../web/src/voyage-coasts/med-24_36-0.js"),
    length: 845815, digest: "57275b4be64b05f97dbdd8e259d62c6a5d9bd1c9fcdda2f75e943ebe8fa0f32a", rings: 786 } as const),
]);
/** The first region. The entered studies and the practice scenarios are in it. */
export const { area, dataset } = regions[0]!;
export const credit = "© OpenStreetMap contributors · modified land extract · ODbL 1.0 · https://www.openstreetmap.org/copyright";

// Local linear scale from WGS84 ellipsoid radii at the centre of each region.
const rad = Math.PI / 180;
function scaleAt(latDeg: number) {
  const phi = latDeg * rad;
  const e2 = 0.0066943799901413165;
  const d = 1 - e2 * Math.sin(phi) ** 2;
  return { east: rad * 6378137 * Math.cos(phi) / Math.sqrt(d), north: rad * 6378137 * (1 - e2) / d ** 1.5 };
}
const frames = regions.map(region => ({ region, ...scaleAt(region.centre[1]) }));
type Frame = typeof frames[number];
const nearest = (away: (frame: Frame) => number) => frames.reduce((a,b) => away(b) < away(a) ? b : a);
// A place just outside a region keeps that region's map, so lines that leave it stay whole.
const frameOf = (lon: number) => nearest(f => Math.abs(lon - f.region.centre[0]));
/** Metres on the flat map of the nearest region. Distances hold only between places on the same one. */
export function project([lon,lat]: Position): Place {
  const { region: { centre, eastingM }, east, north } = frameOf(lon);
  return [(lon - centre[0])*east + eastingM,(lat - centre[1])*north];
}
export function geographic([x,y]: Place): Position {
  const { region: { centre, eastingM }, east, north } = nearest(f => Math.abs(x - f.region.eastingM));
  return [centre[0] + (x - eastingM)/east,centre[1] + y/north];
}
export function within([x,y]: Position,[w,s,e,n]: Bounds, padM = 0) {
  const { east, north } = frameOf(x);
  return Number.isFinite(x) && Number.isFinite(y) && x >= w + padM/east && x <= e - padM/east &&
    y >= s + padM/north && y <= n - padM/north;
}
/** Null where no checked coastline is known. That is never open water. */
export const regionAt = (place: Position): Region | null => regions.find(({ area }) => within(place,area)) ?? null;
export const nearestRegion = (lon: number): Region => frameOf(lon).region;

type Ring = readonly Place[];

// Adapted from apps/web/src/voyage-corridor.ts decode. Decode only complete
// intersecting rings, with no clipping or world-data fallback.
function decode(line: string): Ring {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let i = 0, x = 0, y = 0;
  function delta() {
    let n = 0, bits = 0, chunk;
    do {
      chunk = alphabet.indexOf(line[i++]!);
      if (chunk < 0 || bits > 25) throw Error("Invalid land encoding");
      n |= (chunk & 31) << bits;
      bits += 5;
    } while (chunk >= 32);
    return n & 1 ? -(n + 1) / 2 : n / 2;
  }
  const points: Place[] = [];
  while (i < line.length) points.push(project([(x += delta()) / 1e5,(y += delta()) / 1e5]));
  if (points.length < 4 || points[0]![0] !== points.at(-1)![0] || points[0]![1] !== points.at(-1)![1])
    throw Error("Incomplete ring");
  return points;
}

const cached = new Map<string, Promise<readonly Ring[] | null>>();
export async function loadCoast(assetText?: string | null, region: Region = regions[0]!) {
  try {
    if (assetText !== undefined) return await verify(assetText,region);
    const asset = await region.load();
    if (!cached.has(region.id)) cached.set(region.id,verify(asset.default,region));
    return await cached.get(region.id)!;
  } catch { return null; }
}

async function verify(text: string | null, { area, length, digest, rings: expected }: Region) {
  if (text?.length !== length || !globalThis.crypto?.subtle) return null;
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  if (Array.from(new Uint8Array(bytes),b => b.toString(16).padStart(2,"0")).join("") !== digest) return null;
  const rings: Ring[] = [];
  for (const line of text.split("\n")) {
    const [w,s,e,n,encoded] = line.split(",");
    if (Number(w) <= area[2] && Number(e) >= area[0] && Number(s) <= area[3] && Number(n) >= area[1])
      rings.push(Object.freeze(decode(encoded!).map(p => Object.freeze(p))));
  }
  return rings.length === expected ? Object.freeze(rings) : null;
}

// Adapted from apps/web/src/voyage-coast.ts in projected metres.
const cross = (a: Place,b: Place,c: Place) =>
  (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);

export function distance2(p: Place,a: Place,b: Place) {
  const x = p[0]-a[0], y = p[1]-a[1], dx = b[0]-a[0], dy = b[1]-a[1];
  const length2 = dx*dx + dy*dy;
  const t = length2 ? Math.min(1,Math.max(0,(x*dx+y*dy)/length2)) : 0;
  return (x-t*dx)**2 + (y-t*dy)**2;
}

export function intersects(a: Place,b: Place,rings: readonly Ring[],pad: number) {
  const left = Math.min(a[0],b[0])-pad, right = Math.max(a[0],b[0])+pad;
  const bottom = Math.min(a[1],b[1])-pad, top = Math.max(a[1],b[1])+pad;
  const limit = pad*pad;
  for (const ring of rings) {
    let inside = false;
    let p = ring.at(-1)!;
    for (const q of ring) {
      if ((p[1] > a[1]) !== (q[1] > a[1]) &&
          a[0] < p[0] + (q[0]-p[0])*(a[1]-p[1])/(q[1]-p[1])) inside = !inside;
      if (Math.max(p[0],q[0]) >= left && Math.min(p[0],q[0]) <= right &&
          Math.max(p[1],q[1]) >= bottom && Math.min(p[1],q[1]) <= top &&
          ((cross(a,b,p)*cross(a,b,q) <= 0 && cross(p,q,a)*cross(p,q,b) <= 0 &&
            Math.max(a[0],b[0]) >= Math.min(p[0],q[0]) && Math.min(a[0],b[0]) <= Math.max(p[0],q[0]) &&
            Math.max(a[1],b[1]) >= Math.min(p[1],q[1]) && Math.min(a[1],b[1]) <= Math.max(p[1],q[1])) ||
           distance2(a,p,q) <= limit || distance2(b,p,q) <= limit ||
           distance2(p,a,b) <= limit || distance2(q,a,b) <= limit)) return true;
      p = q;
    }
    if (inside) return true;
  }
  return false;
}
