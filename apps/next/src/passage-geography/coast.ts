import type { Place } from "../angle.js";
import { LAND, cellsIn, decode, encodedOf, landIn, supported } from "./land.js";

/** WGS84 longitude then latitude, degrees. */
export type Position = readonly [longitude: number, latitude: number];
export type Bounds = readonly [west: number, south: number, east: number, north: number];
/** The bundled box, checked against the source ring by ring. The entered studies and the practice scenarios are in it. */
export const area: Bounds = Object.freeze([20.02,39.10,20.34,39.36]) as Bounds;
export const dataset = "osm-ionian-2026-12-13-1500-1e5";
export const credit = "© OpenStreetMap contributors · modified land extract · ODbL 1.0 · https://www.openstreetmap.org/copyright";

/** One flat map in metres for a whole route, and the box that its land is looked at in. */
export type Frame = {
  /** The same for the same box, so that two can be told apart. */
  id: string;
  area: Bounds;
  dataset: string;
  centre: Position;
  /** How much a distance may be off at the edge, as a part of it. */
  stretch: number;
  project: (place: Position) => Place;
  geographic: (place: Place) => Position;
};
/** Straight on this flat map and straight on the map that is seen are apart by no more than this, in metres. */
export const bowM = (a: Position,b: Position) =>
  6378137 * ((a[1]-b[1])*rad)**2 * Math.tan(Math.max(Math.abs(a[1]),Math.abs(b[1]))*rad) / 8;

// Local linear scale from WGS84 ellipsoid radii at the centre.
const rad = Math.PI / 180;
function scaleAt(latDeg: number) {
  const phi = latDeg * rad;
  const e2 = 0.0066943799901413165;
  const d = 1 - e2 * Math.sin(phi) ** 2;
  return { east: rad * 6378137 * Math.cos(phi) / Math.sqrt(d), north: rad * 6378137 * (1 - e2) / d ** 1.5 };
}
function frame(id: string, area: Bounds, dataset: string, centre: Position, stretch: number): Frame {
  const { east, north } = scaleAt(centre[1]);
  return Object.freeze({ id, area, dataset, centre, stretch,
    project: ([lon,lat]: Position): Place => [(lon - centre[0])*east,(lat - centre[1])*north],
    geographic: ([x,y]: Place): Position => [centre[0] + x/east,centre[1] + y/north] });
}
export const ionian = frame("ionian",area,dataset,[20.18,39.23],0.005);

/** As far from the middle as a frame may reach, so that the time of a passage is not off by more. */
export const MAX_STRETCH = 0.02;
const MAX_CELLS = 30;
const frames = new Map<string, Frame>();
/** For any box of water. Null when it is too large, or not supported. */
export function landFrame(box: Bounds): Frame | null {
  const [w,s,e,n] = box;
  if (!box.every(Number.isFinite) || !(w < e && s < n) || !supported([w,s]) || !supported([e,n])) return null;
  const id = box.join(",");
  const known = frames.get(id);
  if (known) return known;
  const centre: Position = [(w+e)/2,(s+n)/2], middle = Math.cos(centre[1]*rad);
  const stretch = Math.max(...[s,n].map(lat => Math.abs(Math.cos(lat*rad)/middle - 1)));
  if (stretch > MAX_STRETCH || cellsIn(box).length > MAX_CELLS) return null;
  const made = frame(id,Object.freeze([...box]) as Bounds,LAND,centre,stretch);
  if (frames.size > 40) frames.clear();
  frames.set(id,made);
  return made;
}
export const within = ([x,y]: Position,[w,s,e,n]: Bounds, padM = 0) => {
  const { east, north } = padM ? scaleAt((s+n)/2) : { east: 1, north: 1 };
  return Number.isFinite(x) && Number.isFinite(y) && x >= w + padM/east && x <= e - padM/east &&
    y >= s + padM/north && y <= n - padM/north;
};
/** How far apart the ways are that are looked at beside a straight leg. Longer legs go round larger islands. */
export const laneM = (lengthM: number) => Math.min(3000,Math.max(1500,lengthM/16));
export const LANES = 8;
/** From here to the edge of the bundled box a route is worked out on the larger coastline, which goes on. */
const INSET_M = 800;
/** Beyond the outermost way, for the margin to land. */
const ROOM_M = 2500;
/** The flat map for a route, with room for every way that is looked at. Null when it cannot be worked out in one piece. */
export function frameFor(points: readonly Position[]): Frame | null {
  if (!points.length || !points.every(supported)) return null;
  if (points.every(place => within(place,area,INSET_M))) return ionian;
  const range = (axis: 0 | 1) => [Math.min(...points.map(p => p[axis])),Math.max(...points.map(p => p[axis]))] as const;
  const [[w,e],[s,n]] = [range(0),range(1)];
  const { east, north } = scaleAt(Math.max(Math.abs(s),Math.abs(n)));
  const longest = Math.max(0,...points.slice(1).map((p,i) => Math.hypot((p[0]-points[i]![0])*east,(p[1]-points[i]![1])*north)));
  const room = LANES*laneM(longest) + ROOM_M;
  const round = (value: number, up: boolean) => (up ? Math.ceil(value*100) : Math.floor(value*100))/100;
  return landFrame([round(w-room/east,false),round(s-room/north,false),round(e+room/east,true),round(n+room/north,true)]);
}
/** The one that a geography was made for. Its own dataset decides, and a box of another is refused later. */
export const frameOf = ({ dataset: of, bounds }: { dataset: string; bounds: Bounds }): Frame | null =>
  of === LAND ? landFrame(bounds) : within([bounds[0],bounds[1]],area) && within([bounds[2],bounds[3]],area) ? ionian : null;

const length = 1917008, digest = "f3f260a2b7428c3b871dba3cc9dd9a089dcb4e9884fd923614808e12a775144d", expected = 213;
type Ring = readonly Place[];

let cached: Promise<readonly Ring[] | null> | undefined;
export async function loadCoast(assetText?: string | null) {
  try {
    if (assetText !== undefined) return await verify(assetText);
    const asset = await import("../../../web/src/voyage-ionian-land.js");
    return await (cached ??= verify(asset.default));
  } catch { return null; }
}

async function verify(text: string | null) {
  if (text?.length !== length || !globalThis.crypto?.subtle) return null;
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  if (Array.from(new Uint8Array(bytes),b => b.toString(16).padStart(2,"0")).join("") !== digest) return null;
  const rings: Ring[] = [];
  for (const line of text.split("\n")) {
    const { box: [w,s,e,n], encoded } = encodedOf(line);
    // Only complete intersecting rings, with no clipping or world-data fallback.
    if (w <= area[2] && e >= area[0] && s <= area[3] && n >= area[1])
      rings.push(Object.freeze(decode(encoded).map(p => Object.freeze(ionian.project(p)))));
  }
  return rings.length === expected ? Object.freeze(rings) : null;
}

/** In metres of the frame. Nothing is known in the boxes that are missing. */
export type Coast = { rings: readonly Ring[]; missing: readonly Bounds[] };
/** The land of a whole frame. Null when none of it could be read. An asset replaces the bundled text, and null is none. */
export async function loadLand(frame: Frame, signal?: AbortSignal, assetText?: string | null): Promise<Coast | null> {
  if (frame === ionian) {
    const rings = await loadCoast(assetText);
    return rings && { rings, missing: [] };
  }
  if (assetText === null) return null;
  const { outlines, missing } = await landIn(frame.area,signal);
  return missing.length === cellsIn(frame.area).length ? null : { rings: outlines.map(({ points }) => points.map(frame.project)), missing };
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

const boxes = new WeakMap<Ring, Bounds>();
function boxOfRing(ring: Ring): Bounds {
  const known = boxes.get(ring);
  if (known) return known;
  const box: [number,number,number,number] = [Infinity,Infinity,-Infinity,-Infinity];
  for (const [x,y] of ring) {
    if (x < box[0]) box[0] = x;
    if (y < box[1]) box[1] = y;
    if (x > box[2]) box[2] = x;
    if (y > box[3]) box[3] = y;
  }
  boxes.set(ring,box);
  return box;
}

export function intersects(a: Place,b: Place,rings: readonly Ring[],pad: number) {
  const left = Math.min(a[0],b[0])-pad, right = Math.max(a[0],b[0])+pad;
  const bottom = Math.min(a[1],b[1])-pad, top = Math.max(a[1],b[1])+pad;
  const limit = pad*pad;
  for (const ring of rings) {
    const [w,s,e,n] = boxOfRing(ring);
    if (w > right || e < left || s > top || n < bottom) continue;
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
