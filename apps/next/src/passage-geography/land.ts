/**
 * Land by cells of one degree, cut from the verified snapshot by the app's own server (server/land). A cell that could
 * not be read is missing, and that is never water. A cell without land is there and says so.
 */
import type { Bounds, Position } from "./coast.js";

/** The split land polygons that every cell and the bundled Ionian text were cut from. */
export const SNAPSHOT = "59d3c0484ce5d5efae805d4b79a50076634e7858f77e351d2cec0c6ee1a63d52";
export const LAND = "osm-land-2026-12-13-1500-1e5";
/** No polar waters and no crossing of the dateline. */
export const MAX_LAT = 66, MAX_LON = 179;
export const supported = ([lon, lat]: Position): boolean => Math.abs(lon) <= MAX_LON && Math.abs(lat) <= MAX_LAT;

/** `line` tells two copies of one outline, in cells beside each other, from two outlines. */
export type Outline = { line: string; box: Bounds; points: readonly Position[] };
export type Cell = { x: number; y: number; outlines: readonly Outline[] };
/** The text of a cell, or null when it cannot be had now. */
export type LandSource = (x: number, y: number, signal: AbortSignal) => Promise<string | null>;
/** Only to look at on the map. The higher the rank, the larger the place. */
export type PlaceName = [lon: number, lat: number, name: string, rank: number];
export type Names = { names: PlaceName[]; roads: [number, number][][] };
export const cellArea = (x: number, y: number): Bounds => [x, y, x + 1, y + 1];
export function cellsIn([west, south, east, north]: Bounds): [number, number][] {
  const cells: [number, number][] = [];
  for (let y = Math.floor(south); y <= Math.floor(north); y++) for (let x = Math.floor(west); x <= Math.floor(east); x++) cells.push([x, y]);
  return cells;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** Adapted from apps/web/src/voyage-corridor.ts. Whole outlines in degrees, with no clipping. */
export function decode(line: string): Position[] {
  let i = 0, x = 0, y = 0;
  function delta() {
    let n = 0, bits = 0, chunk;
    do {
      chunk = ALPHABET.indexOf(line[i++]!);
      if (chunk < 0 || bits > 25) throw Error("Invalid land encoding");
      n |= (chunk & 31) << bits;
      bits += 5;
    } while (chunk >= 32);
    return n & 1 ? -(n + 1) / 2 : n / 2;
  }
  const points: Position[] = [];
  while (i < line.length) points.push([(x += delta()) / 1e5, (y += delta()) / 1e5]);
  if (points.length < 4 || points[0]![0] !== points.at(-1)![0] || points[0]![1] !== points.at(-1)![1]) throw Error("Incomplete ring");
  return points;
}
export const encodedOf = (line: string): { box: Bounds; encoded: string } => {
  const [w, s, e, n, encoded] = line.split(",");
  return { box: [Number(w), Number(s), Number(e), Number(n)], encoded: encoded! };
};

/** A cell says which snapshot and place it is of, and the digest of the rest. Anything else is not read. */
export async function readCell(text: string, x: number, y: number): Promise<Cell | null> {
  const end = text.indexOf("\n");
  const [kind, source, atX, atY, count, digest] = text.slice(0, end).split(" ");
  if (end < 0 || kind !== "sailboat-land-1" || source !== SNAPSHOT || atX !== `${x}` || atY !== `${y}` || !globalThis.crypto?.subtle) return null;
  const body = text.slice(end + 1);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  if (Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("") !== digest) return null;
  const outlines = body ? body.split("\n").map((line) => { const { box, encoded } = encodedOf(line); return { line, box, points: decode(encoded) }; }) : [];
  return outlines.length === Number(count) ? { x, y, outlines } : null;
}

export type NameSource = (x: number, y: number, signal: AbortSignal) => Promise<Names>;
let nameSource: NameSource | null = null;
export const useNames = (next: NameSource | null): void => { nameSource = next; };
export const namesAt = async (x: number, y: number, signal: AbortSignal): Promise<Names> => (await nameSource?.(x, y, signal)) ?? { names: [], roads: [] };

let source: LandSource | null = null;
type Kept = { promise: Promise<Cell | null>; request: AbortController; waiting: number; done: boolean };
const kept = new Map<string, Kept>();
const failed = new Map<string, number>();
/** In memory. What is kept on disk is the server's. */
const MAX_KEPT = 80;
const RETRY_MS = 30_000;
let recovered = 0;
/** Where cells come from. Without one only the bundled coastline is there. */
export function useLand(next: LandSource | null): void {
  source = next;
  kept.clear();
  failed.clear();
}
/** Goes up when a cell that could not be read before has come, so that what was worked out without it is worked out again. */
export const landRevision = (): number => recovered;

/** Shared by everyone who asks for it. The request ends when nobody waits for it any more. */
export function landCell(x: number, y: number, signal?: AbortSignal): Promise<Cell | null> {
  if (!source || signal?.aborted || !supported([x, y]) || !supported([x + 1, y + 1])) return Promise.resolve(null);
  const key = `${x}_${y}`;
  if (Date.now() - (failed.get(key) ?? -Infinity) < RETRY_MS) return Promise.resolve(null);
  let entry = kept.get(key);
  if (!entry) {
    const request = new AbortController();
    const mine: Kept = entry = { request, waiting: 0, done: false, promise: source(x, y, request.signal).then((text) => (text === null ? null : readCell(text, x, y))).catch(() => null).then((cell) => {
      mine.done = true;
      if (cell) { if (failed.delete(key)) recovered++; }
      else {
        if (kept.get(key) === mine) kept.delete(key);
        if (!request.signal.aborted) failed.set(key, Date.now());
      }
      return cell;
    }) };
  }
  // The one that was used last goes last.
  kept.delete(key);
  kept.set(key, entry);
  for (const [old, { done }] of kept) { if (kept.size <= MAX_KEPT) break; if (done) kept.delete(old); }
  const { promise } = entry;
  if (!signal || entry.done) return promise;
  const mine = entry;
  mine.waiting++;
  return new Promise((resolve) => {
    const leave = () => { resolve(null); if (--mine.waiting <= 0 && !mine.done) { mine.request.abort(); if (kept.get(key) === mine) kept.delete(key); } };
    signal.addEventListener("abort", leave, { once: true });
    void promise.then((cell) => { signal.removeEventListener("abort", leave); resolve(cell); });
  });
}

/** Every outline that meets the box, once, and the cells that are not there. */
export async function landIn(area: Bounds, signal?: AbortSignal): Promise<{ outlines: Outline[]; missing: Bounds[] }> {
  const asked = cellsIn(area);
  const cells = await Promise.all(asked.map(([x, y]) => landCell(x, y, signal)));
  const outlines = new Map<string, Outline>();
  for (const cell of cells) for (const outline of cell?.outlines ?? []) {
    const [w, s, e, n] = outline.box;
    if (w <= area[2] && e >= area[0] && s <= area[3] && n >= area[1]) outlines.set(outline.line, outline);
  }
  return { outlines: [...outlines.values()], missing: asked.filter((_, index) => !cells[index]).map(([x, y]) => cellArea(x, y)) };
}
