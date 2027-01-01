/** Reads the land snapshot that is on this computer, one record after another. It is never unpacked to disk. */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { createInflateRaw } from "node:zlib";
import { pipeline } from "node:stream";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export async function digestOf(path: string, signal: AbortSignal): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 22, signal })) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Where the packed shapes are in the ZIP. */
async function shapesIn(path: string) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const read = async (at: number, length: number) => {
      const bytes = Buffer.alloc(length);
      const { bytesRead } = await file.read(bytes, 0, length, at);
      if (bytesRead !== length) throw Error("Incomplete archive");
      return bytes;
    };
    const tail = await read(Math.max(0, size - 66_000), Math.min(size, 66_000));
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (end < 0) throw Error("Not a ZIP archive");
    const directory = await read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
    for (let p = 0, left = tail.readUInt16LE(end + 10); left > 0; left--) {
      const [name, extra, comment] = [28, 30, 32].map((at) => directory.readUInt16LE(p + at)) as [number, number, number];
      if (directory.toString("utf8", p + 46, p + 46 + name).endsWith(".shp")) {
        const at = directory.readUInt32LE(p + 42), head = await read(at, 30);
        if (directory.readUInt16LE(p + 10) !== 8) throw Error("Unsupported packing");
        return { start: at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), packed: directory.readUInt32LE(p + 20), raw: directory.readUInt32LE(p + 24) };
      }
      p += 46 + name + extra + comment;
    }
    throw Error("No shapes");
  } finally { await file.close(); }
}

/** An islet too small for the rounding is a box around it, never smaller than it is. */
function boxAround(record: Buffer, from: number, until: number): Buffer {
  const least = [Infinity, Infinity], most = [-Infinity, -Infinity];
  for (let at = from; at < until; at += 16) for (const axis of [0, 1] as const) {
    const value = record.readDoubleLE(at + 8 * axis) * 100000;
    least[axis] = Math.min(least[axis]!, Math.floor(value));
    most[axis] = Math.max(most[axis]!, Math.ceil(value));
  }
  const [[w, s], [e, n]] = [least, least.map((low, axis) => Math.max(low + 1, most[axis]!))] as [[number, number], [number, number]];
  const ring = Buffer.alloc(80);
  [[w, s], [w, n], [e, n], [e, s], [w, s]].forEach(([x, y], at) => { ring.writeDoubleLE(x! / 100000, at * 16); ring.writeDoubleLE(y! / 100000, at * 16 + 8); });
  return ring;
}

/** As in scripts/voyage-ionian.mjs, so that an outline has the same text in every extract of the snapshot. */
function encode(record: Buffer, from: number, until: number): { box: [number, number, number, number]; line: string } {
  const previous = [0, 0], least = [180, 90], most = [-180, -90];
  let encoded = "", points = 0;
  for (let at = from; at < until; at += 16) {
    const rounded = [Math.round(record.readDoubleLE(at) * 100000), Math.round(record.readDoubleLE(at + 8) * 100000)] as const;
    if (rounded[0] === previous[0] && rounded[1] === previous[1]) continue;
    points++;
    for (const axis of [0, 1] as const) {
      const value = rounded[axis];
      least[axis] = Math.min(least[axis]!, value / 100000);
      most[axis] = Math.max(most[axis]!, value / 100000);
      const delta = value - previous[axis]!;
      previous[axis] = value;
      let bits = delta < 0 ? -2 * delta - 1 : 2 * delta;
      while (bits >= 32) { encoded += ALPHABET[32 + (bits & 31)]; bits >>= 5; }
      encoded += ALPHABET[bits];
    }
  }
  if (points < 4) { const ring = boxAround(record, from, until); return encode(ring, 0, ring.length); }
  const box = [least[0]!, least[1]!, most[0]!, most[1]!] as [number, number, number, number];
  return { box, line: [...box, encoded].join(",") };
}

/** The outlines that meet each cell, in the order of the archive. Every ring is taken whole, a hole as well. */
export async function extract(path: string, cells: readonly (readonly [number, number])[], signal: AbortSignal): Promise<Map<string, string[]>> {
  const found = new Map(cells.map(([x, y]) => [`${x}_${y}`, [] as string[]]));
  const [west, south] = [Math.min(...cells.map(([x]) => x)), Math.min(...cells.map(([, y]) => y))];
  const [east, north] = [Math.max(...cells.map(([x]) => x)) + 1, Math.max(...cells.map(([, y]) => y)) + 1];
  const { start, packed, raw } = await shapesIn(path);
  const shapes = createInflateRaw({ chunkSize: 1 << 20 });
  // An error of either one ends the loop below.
  pipeline(createReadStream(path, { start, end: start + packed - 1, highWaterMark: 1 << 20, signal }), shapes, () => {});
  let pending = Buffer.alloc(0), header = true, seen = 0;
  for await (const chunk of shapes) {
    seen += (chunk as Buffer).length;
    pending = pending.length ? Buffer.concat([pending, chunk as Buffer]) : chunk as Buffer;
    let at = 0;
    if (header) {
      if (pending.length < 100) continue;
      if (pending.readInt32BE() !== 9994 || pending.readInt32LE(32) !== 5 || pending.readUInt32BE(24) * 2 !== raw) throw Error("Not polygons");
      header = false;
      at = 100;
    }
    while (pending.length - at >= 8) {
      const length = 8 + pending.readUInt32BE(at + 4) * 2;
      if (at + length > pending.length) break;
      const record = pending.subarray(at + 8, at + length);
      at += length;
      if (record.readInt32LE(0) !== 5) throw Error("Expected a polygon");
      if (record.readDoubleLE(20) < west || record.readDoubleLE(4) > east || record.readDoubleLE(28) < south || record.readDoubleLE(12) > north) continue;
      const parts = record.readInt32LE(36), total = record.readInt32LE(40), points = 44 + parts * 4;
      if (parts < 1 || points + total * 16 !== record.length) throw Error("Invalid polygon");
      for (let part = 0; part < parts; part++) {
        const first = record.readInt32LE(44 + 4 * part), last = part + 1 === parts ? total : record.readInt32LE(48 + 4 * part);
        const { box: [w, s, e, n], line } = encode(record, points + first * 16, points + last * 16);
        for (const [x, y] of cells) if (e >= x && w <= x + 1 && n >= y && s <= y + 1) found.get(`${x}_${y}`)!.push(line);
      }
    }
    pending = pending.subarray(at);
  }
  if (header || seen !== raw || pending.length) throw Error("Incomplete shapes");
  return found;
}
