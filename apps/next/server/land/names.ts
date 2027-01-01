/**
 * Names of places and main roads for the map, from the chart files on this computer. They are only to look at: no route
 * is worked out from them. Where there is no chart file there are no names.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { PMTiles } from "pmtiles";
import type { Names, PlaceName } from "../../src/passage-geography/land.js";

type Chart = { name: string; area: readonly [west: number, south: number, east: number, north: number]; digest: string };
/** Protomaps basemaps that were built for v0.1. Only these very files are read. */
export const CHARTS: readonly Chart[] = [
  { name: "ionian", area: [19.4, 38, 21.3, 39.6], digest: "8e3c8c3b500fcc4c26a159f22f47657458e7509440ad6d6994882e68478f8639" },
  { name: "aegean-cyclades", area: [24, 36, 26.6, 38.2], digest: "9bc76b0ea4e6cd50541c2f1b72706d2673844eafcdb77b58519c0e1397462b9f" },
  { name: "crete", area: [23.3, 34.7, 26.5, 36.2], digest: "8330b370aac975e71f5dfb65b49a9627ff037de27c4ffb16ab1f7b6b7cea37a1" },
  { name: "peloponnese", area: [21, 36.2, 24.2, 38.5], digest: "f21c8835173ea86853d6fff4efe66391082f7dbca4ada5e4cd8e9c8086c91bdd" },
];
/** Towns, villages and islands are all in it, and a degree is some twenty tiles. */
const ZOOM = 10;
const ROADS = ["highway", "major_road"];
const MAX_KEPT = 60;
const lonOf = (x: number) => (x / 2 ** ZOOM) * 360 - 180;
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** ZOOM))) * 180) / Math.PI;
const xOf = (lon: number) => Math.floor(((lon + 180) / 360) * 2 ** ZOOM);
const yOf = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** ZOOM);
const short = (value: number) => Math.round(value * 1e5) / 1e5;

async function openChart(folder: string, { name, digest }: Chart): Promise<PMTiles | null> {
  let file: FileHandle | undefined;
  try {
    const path = join(folder, name, "base.pmtiles"), hash = createHash("sha256");
    file = await open(path, "r");
    for await (const chunk of createReadStream(path, { highWaterMark: 1 << 22 })) hash.update(chunk as Buffer);
    if (hash.digest("hex") !== digest) throw Error("Another chart");
    const opened = file;
    return new PMTiles({ getKey: () => digest, getBytes: async (offset, length) => {
      const { buffer, bytesRead } = await opened.read(Buffer.alloc(length), 0, length, offset);
      return { data: Uint8Array.from(buffer.subarray(0, bytesRead)).buffer };
    } });
  } catch {
    await file?.close().catch(() => {});
    return null;
  }
}

/** What one tile has, in degrees. Places in its margin belong to the next tile. */
export function readTile(data: ArrayBuffer, x: number, y: number): Names {
  const { layers } = new VectorTile(new PbfReader(new Uint8Array(data)));
  const names: PlaceName[] = [], roads: [number, number][][] = [];
  for (const [layer, kind] of [["places", "locality"], ["earth", "island"]] as const) for (let i = 0; i < (layers[layer]?.length ?? 0); i++) {
    const feature = layers[layer]!.feature(i), { properties } = feature;
    const name = properties["name:en"] || properties.name;
    if (feature.type !== 1 || properties.kind !== kind || typeof name !== "string" || !name || name.length > 40) continue;
    const { geometry } = feature.toGeoJSON(x, y, ZOOM);
    if (geometry.type !== "Point") continue;
    const [lon, lat] = geometry.coordinates as [number, number];
    if (lon < lonOf(x) || lon >= lonOf(x + 1) || lat > latOf(y) || lat <= latOf(y + 1)) continue;
    const rank = kind === "island" ? 8 : Number(properties.population_rank) || 0;
    names.push([short(lon), short(lat), name, Math.max(0, Math.min(20, rank))]);
  }
  for (let i = 0; i < (layers.roads?.length ?? 0); i++) {
    const feature = layers.roads!.feature(i);
    if (feature.type !== 2 || !ROADS.includes(String(feature.properties.kind))) continue;
    const { geometry } = feature.toGeoJSON(x, y, ZOOM);
    const lines = geometry.type === "LineString" ? [geometry.coordinates] : geometry.type === "MultiLineString" ? geometry.coordinates : [];
    for (const line of lines) roads.push(line.map(([lon, lat]) => [short(lon!), short(lat!)]));
  }
  return { names, roads };
}

export function nameStore(folder: string, charts = CHARTS) {
  const opened = new Map<string, Promise<PMTiles | null>>();
  const kept = new Map<string, Promise<string>>();
  async function read(x: number, y: number): Promise<string> {
    const names: PlaceName[] = [], roads: [number, number][][] = [], seen = new Set<string>();
    let missing = false;
    for (const chart of charts.filter(({ area: [west, south, east, north] }) => west < x + 1 && east > x && south < y + 1 && north > y)) {
      const archive = await (opened.get(chart.name) ?? opened.set(chart.name, openChart(folder, chart)).get(chart.name)!);
      // It may only have been busy, or come later.
      if (!archive) { opened.delete(chart.name); missing = true; continue; }
      for (let tx = xOf(x); tx <= xOf(x + 1); tx++) for (let ty = yOf(y + 1); ty <= yOf(y); ty++) {
        // Charts overlap, and a tile is the same in both. Its middle decides for which degree it is.
        const [lon, lat] = [(lonOf(tx) + lonOf(tx + 1)) / 2, (latOf(ty) + latOf(ty + 1)) / 2];
        if (seen.has(`${tx}_${ty}`) || Math.floor(lon) !== x || Math.floor(lat) !== y) continue;
        const tile = await archive.getZxy(ZOOM, tx, ty);
        if (!tile) continue;
        seen.add(`${tx}_${ty}`);
        const found = readTile(tile.data, tx, ty);
        names.push(...found.names);
        roads.push(...found.roads);
      }
    }
    if (missing) kept.delete(`${x}_${y}`);
    return JSON.stringify({ names, roads } satisfies Names);
  }
  return (x: number, y: number): Promise<string> => {
    const key = `${x}_${y}`;
    const text = kept.get(key) ?? read(x, y);
    kept.delete(key);
    kept.set(key, text);
    text.catch(() => kept.delete(key));
    for (const old of kept.keys()) { if (kept.size <= MAX_KEPT) break; kept.delete(old); }
    return text;
  };
}
export type NameStore = ReturnType<typeof nameStore>;
