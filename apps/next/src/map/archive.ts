import { FileSource, PMTiles, TileType } from "pmtiles";

export const extent: [number, number, number, number] = [19.4, 38, 21.3, 39.6];
export const digest = "8e3c8c3b500fcc4c26a159f22f47657458e7509440ad6d6994882e68478f8639";
const size = 19_923_106;

export async function openIonian(file: File) {
  if (file.size !== size) throw new Error("Choose the Ionian base.pmtiles from 10 Dec 2026.");
  if (!globalThis.crypto?.subtle) throw new Error("File verification requires the loopback viewer.");
  const bytes = await file.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(hash, b => b.toString(16).padStart(2, "0")).join("") !== digest)
    throw new Error("File does not match the verified Ionian archive.");
  // Read only the checked bytes, even if the original file changes on disk.
  const archive = new PMTiles(new FileSource(new File([bytes], "ionian.pmtiles")));
  const h = await archive.getHeader();
  if (h.specVersion !== 3 || h.tileType !== TileType.Mvt || h.maxZoom !== 14 ||
      [h.minLon, h.minLat, h.maxLon, h.maxLat].some((v,i) => v !== extent[i]))
    throw new Error("Unsupported archive extent or format.");
  return archive;
}

// Discard partial edge cells. Neither the rectangular bounds nor an absent
// payload proves empty ocean. Outside verified detail the coarse layer stays.
export function cell(url: string): [number, number, number] | null {
  const match = /^localmap:\/\/ionian\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})$/.exec(url);
  if (!match) return null;
  const z = Number(match[1]), x = Number(match[2]), y = Number(match[3]);
  if (z < 8 || z > 14) return null;
  const n = 2 ** z;
  const lon = (i: number) => i * 360 / n - 180;
  const lat = (i: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * i / n))) * 180 / Math.PI;
  return lon(x) >= extent[0] && lon(x+1) <= extent[2] && lat(y) <= extent[3] && lat(y+1) >= extent[1]
    ? [z,x,y] : null;
}

// A local MVT v2 layer named "coverage", containing one 4096-square polygon.
// Its feature id is the actual payload zoom, including during parent fallback.
// Composing protobuf tile layers lets the same render pass cover coarse land
// exactly where a regional tile was supplied, without a second map or canvas.
export function withCoverage(data: ArrayBuffer | undefined, zoom: number): ArrayBuffer {
  if (!data?.byteLength) return new ArrayBuffer(0);
  const mask = [26,39,120,2,10,8,99,111,118,101,114,97,103,101,40,128,32,18,22,8,
    zoom,18,0,24,3,34,14,9,0,0,26,128,64,0,0,128,64,255,63,0,15];
  const result = new Uint8Array(data.byteLength + mask.length);
  result.set(new Uint8Array(data));
  result.set(mask, data.byteLength);
  return result.buffer;
}
