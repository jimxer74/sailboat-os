import type { Place } from "../angle.js";

/** WGS84 longitude then latitude, degrees. */
export type Position = readonly [longitude: number, latitude: number];
export type Bounds = readonly [west: number, south: number, east: number, north: number];
export const area: Bounds = Object.freeze([20.02,39.10,20.34,39.36]);
export const dataset = "osm-ionian-2026-12-13-1500-1e5";
export const credit = "© OpenStreetMap contributors · modified land extract · ODbL 1.0 · https://www.openstreetmap.org/copyright";

// Local linear scale from WGS84 ellipsoid radii at the study centre.
const rad = Math.PI / 180;
const phi = 39.23 * rad;
const e2 = 0.0066943799901413165;
const d = 1 - e2 * Math.sin(phi) ** 2;
const east = rad * 6378137 * Math.cos(phi) / Math.sqrt(d);
const north = rad * 6378137 * (1 - e2) / d ** 1.5;
export const project = ([lon,lat]: Position): Place => [(lon - 20.18)*east,(lat - 39.23)*north];
export const geographic = ([x,y]: Place): Position => [20.18 + x/east,39.23 + y/north];
export const within = ([x,y]: Position,[w,s,e,n]: Bounds, padM = 0) =>
  Number.isFinite(x) && Number.isFinite(y) && x >= w + padM/east && x <= e - padM/east &&
  y >= s + padM/north && y <= n - padM/north;

type Ring = readonly Place[];
const digest = "f3f260a2b7428c3b871dba3cc9dd9a089dcb4e9884fd923614808e12a775144d";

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

let cached: Promise<readonly Ring[] | null> | undefined;
export async function loadCoast(assetText?: string | null) {
  try {
    if (assetText !== undefined) return await verify(assetText);
    const asset = await import("../../../web/src/voyage-ionian-land.js");
    return await (cached ??= verify(asset.default));
  } catch { return null; }
}

async function verify(text: string | null) {
  if (text?.length !== 1917008 || !globalThis.crypto?.subtle) return null;
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  if (Array.from(new Uint8Array(bytes),b => b.toString(16).padStart(2,"0")).join("") !== digest) return null;
  const rings: Ring[] = [];
  for (const line of text.split("\n")) {
    const [w,s,e,n,encoded] = line.split(",");
    if (Number(w) <= area[2] && Number(e) >= area[0] && Number(s) <= area[3] && Number(n) >= area[1])
      rings.push(Object.freeze(decode(encoded!).map(p => Object.freeze(p))));
  }
  return rings.length === 213 ? Object.freeze(rings) : null;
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
