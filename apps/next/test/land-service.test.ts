import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { deflateRawSync } from "node:zlib";
import { landService, landStore } from "../server/land/service.js";
import { PbfWriter } from "pbf";
import { nameStore, readTile } from "../server/land/names.js";
import { landPath } from "../src/land-source.js";
import { SNAPSHOT, decode, encodedOf } from "../src/passage-geography/land.js";

type Ring = [number, number][];
const box = (w: number, s: number, e: number, n: number): Ring => [[w, s], [w, n], [e, n], [e, s], [w, s]];
/** A ZIP with one shapefile of polygons, as the snapshot is. */
function zip(polygons: Ring[][]): Buffer {
  const records = polygons.map((rings, index) => {
    const all = rings.flat(), body = Buffer.alloc(44 + rings.length * 4 + all.length * 16);
    body.writeInt32LE(5, 0);
    [Math.min(...all.map(([x]) => x)), Math.min(...all.map(([, y]) => y)), Math.max(...all.map(([x]) => x)), Math.max(...all.map(([, y]) => y))].forEach((value, at) => body.writeDoubleLE(value, 4 + at * 8));
    body.writeInt32LE(rings.length, 36);
    body.writeInt32LE(all.length, 40);
    rings.reduce((first, ring, at) => { body.writeInt32LE(first, 44 + at * 4); return first + ring.length; }, 0);
    all.forEach(([x, y], at) => { body.writeDoubleLE(x, 44 + rings.length * 4 + at * 16); body.writeDoubleLE(y, 52 + rings.length * 4 + at * 16); });
    const head = Buffer.alloc(8);
    head.writeUInt32BE(index + 1, 0);
    head.writeUInt32BE(body.length / 2, 4);
    return Buffer.concat([head, body]);
  });
  const header = Buffer.alloc(100);
  header.writeInt32BE(9994, 0);
  header.writeInt32LE(5, 32);
  const shp = Buffer.concat([header, ...records]);
  shp.writeUInt32BE(shp.length / 2, 24);
  const packed = deflateRawSync(shp), name = Buffer.from("land/land_polygons.shp");
  const local = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt32LE(shp.length, 24);
  entry.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12);
  end.writeUInt32LE(30 + name.length + packed.length, 16);
  return Buffer.concat([local, name, packed, entry, name, end]);
}
const ISLAND = box(5.2, 50.2, 5.4, 50.4), HOLE = box(5.25, 50.25, 5.3, 50.3), SEAM = box(5.9, 50.5, 6.0005, 50.6), FAR = box(40, 10, 40.5, 10.5);
const signal = new AbortController().signal;
async function setUp(t: TestContext, { bytes = zip([[ISLAND, HOLE], [SEAM], [FAR]]), maxBytes = undefined as number | undefined } = {}) {
  const folder = await mkdtemp(join(tmpdir(), "sailboat-land-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const archive = join(folder, "land.zip"), snapshot = createHash("sha256").update(bytes).digest("hex");
  await writeFile(archive, bytes);
  const cells = join(folder, "cells"), place = join(cells, snapshot.slice(0, 16));
  const open = (of = snapshot) => landStore({ archive, folder: cells, snapshot: of, ...(maxBytes === undefined ? {} : { maxBytes }) });
  return { archive, place, open, snapshot };
}
const ringsOf = (cell: Buffer | null) => cell!.toString().split("\n").slice(1).filter(Boolean).map((line) => decode(encodedOf(line).encoded));

test("a cell has every outline that meets it, whole, and one without land is empty and there", async (t) => {
  const { open } = await setUp(t);
  const store = open();
  const [west, east, sea] = await Promise.all([store.cell([5, 50], signal), store.cell([6, 50], signal), store.cell([8, 52], signal)]);
  assert.deepEqual(ringsOf(west), [ISLAND, HOLE, SEAM], "a hole stays an outline of its own, and is land");
  assert.deepEqual(ringsOf(east), [SEAM], "what reaches over the edge is in both");
  assert.deepEqual(ringsOf(sea), []);
  assert.equal(store.passes(), 1, "asked for together, read together");
  await store.cell([7, 51], signal);
  assert.equal(store.passes(), 1, "the cells beside it came with them");
  assert.equal(await store.cell([5, 70], signal), null, "too far north");
});

test("an islet smaller than the rounding is a box around it, and the cell can be read", async (t) => {
  const islet: Ring = [[5.100001, 50.100001], [5.100003, 50.100004], [5.100004, 50.100001], [5.100001, 50.100001]];
  const thin: Ring = [[5.2, 50.2], [5.20005, 50.200001], [5.20005, 50.2], [5.2, 50.2]];
  const { open } = await setUp(t, { bytes: zip([[islet], [thin]]) });
  const rings = ringsOf(await open().cell([5, 50], signal));
  assert.equal(rings.length, 2);
  for (const [index, source] of [islet, thin].entries()) for (const [x, y] of source) {
    const ring = rings[index]!, [xs, ys] = [ring.map((place) => place[0]), ring.map((place) => place[1])];
    assert.ok(Math.min(...xs) <= x && Math.max(...xs) >= x && Math.min(...ys) <= y && Math.max(...ys) >= y, "no smaller than it is");
  }
});

test("after a restart the cells are there without the archive, and a new area is not", async (t) => {
  const { open, archive } = await setUp(t);
  const first = await open().cell([5, 50], signal);
  await rm(archive);
  const store = open();
  assert.deepEqual(await store.cell([5, 50], signal), first);
  assert.equal(await store.cell([40, 10], signal), null);
  assert.deepEqual(await store.cell([5, 50], signal), first, "a failure takes nothing away");
});

test("a damaged cell is cut again and never used", async (t) => {
  const { open, place, archive } = await setUp(t);
  const first = (await open().cell([5, 50], signal))!;
  const file = join(place, "5_50.txt");
  await writeFile(file, Buffer.concat([first.subarray(0, -1), Buffer.from("!")]));
  assert.deepEqual(await open().cell([5, 50], signal), first);
  await writeFile(file, first.subarray(0, 200));
  await rm(archive);
  assert.equal(await open().cell([5, 50], signal), null);
});

test("nothing is kept of another archive, or of one that is cut short", async (t) => {
  const { open, place, archive, snapshot } = await setUp(t);
  assert.equal(await open("0".repeat(64)).cell([5, 50], signal), null);
  await writeFile(archive, (await readFile(archive)).subarray(0, -40));
  assert.equal(await open().cell([5, 50], signal), null);
  assert.deepEqual(await readdir(place).catch(() => []), []);
  assert.equal(snapshot.length, 64);
});

test("an archive that is exchanged while the server runs is checked again", async (t) => {
  const { open, archive } = await setUp(t);
  const store = open();
  assert.ok(await store.cell([5, 50], signal));
  await writeFile(archive, zip([[box(40, 10, 40.2, 10.2)]]));
  assert.equal(await store.cell([40, 10], signal), null);
});

test("without the chart files there are no names, and another file is not read", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "sailboat-names-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const none = JSON.stringify({ names: [], roads: [] });
  assert.equal(await nameStore(folder)(20, 39), none);
  await mkdir(join(folder, "ionian"));
  await writeFile(join(folder, "ionian", "base.pmtiles"), "another");
  assert.equal(await nameStore(folder)(20, 39), none);
  const late = nameStore(folder);
  assert.notEqual(late(20, 39), await late(20, 39).then(() => late(20, 39)), "a file that could not be read is tried again");
});

test("old cells make room, and those in use stay", async (t) => {
  const { open, place } = await setUp(t, { maxBytes: 900 });
  const store = open();
  await store.cell([5, 50], signal);
  await store.cell([40, 10], signal);
  const names = await readdir(place);
  assert.ok(names.includes("5_50.txt") && names.includes("40_10.txt"));
  const total = (await Promise.all(names.map(async (name) => (await stat(join(place, name))).size))).reduce((sum, size) => sum + size, 0);
  assert.ok(total <= 900, `${total}`);
  assert.ok(names.every((name) => name.endsWith(".txt")), "nothing half written is left");
  await utimes(join(place, "5_50.txt"), 0, 0);
});

test("nobody waits, nothing is read", async (t) => {
  const { open } = await setUp(t);
  const store = open(), gone = new AbortController();
  const asked = store.cell([5, 50], gone.signal);
  gone.abort();
  assert.equal(await asked, null);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(store.passes(), 0);
});

test("the server answers only for cells, to this computer's own pages", async (t) => {
  let asked = 0;
  const handle = landService(() => ({ passes: () => 0, cell: async ([x]) => { asked++; return x === 5 ? Buffer.from("cell") : null; } }), () => async (x) => { asked++; if (x === 7) throw Error("no"); return "{}"; });
  const server = createServer((req, res) => void handle(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const ask = async (path: string, init: RequestInit = {}) => { const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, init); return [answer.status, await answer.text()]; };
  const cell = `${landPath}${SNAPSHOT}/`;
  assert.deepEqual(await ask(cell + "5_50"), [200, "cell"]);
  assert.deepEqual(await ask(cell + "6_50"), [503, ""]);
  assert.deepEqual(await ask(`${landPath}names/5_50`), [200, "{}"]);
  assert.deepEqual(await ask(`${landPath}names/7_50`), [503, ""]);
  const before = asked;
  for (const path of [cell + "5_50/../x", cell + "500_50", cell + "5_80", cell + "5_50?x=1", cell + "5.5_50", landPath + "0".repeat(64) + "/5_50", landPath + "names/5_80", landPath + "names/../x", landPath]) assert.equal((await ask(path))[0], 404, path);
  assert.equal((await ask(cell + "5_50", { headers: { Origin: "http://example.invalid" } }))[0], 403);
  assert.equal((await ask(cell + "5_50", { method: "POST" }))[0], 405);
  assert.equal(asked, before);
  assert.equal((await ask("/other"))[0], 418);
});

test("a tile gives its towns, islands and main roads, and not what belongs to its neighbour", () => {
  const key = (pbf: PbfWriter, tag: number, values: [string, string | number][]) => values.forEach(([name]) => pbf.writeStringField(tag, name));
  const layer = (name: string, type: number, properties: [string, string | number][], geometry: number[]) => (_: unknown, pbf: PbfWriter) => {
    pbf.writeVarintField(15, 2);
    pbf.writeStringField(1, name);
    pbf.writeMessage(2, (_feature: unknown, feature: PbfWriter) => { feature.writePackedVarint(2, properties.flatMap((_each, at) => [at, at])); feature.writeVarintField(3, type); feature.writePackedVarint(4, geometry); }, null);
    key(pbf, 3, properties);
    for (const [, value] of properties) pbf.writeMessage(4, (_value: unknown, each: PbfWriter) => { if (typeof value === "string") each.writeStringField(1, value); else each.writeVarintField(4, value); }, null);
    pbf.writeVarintField(5, 4096);
  };
  const zig = (value: number) => (value << 1) ^ (value >> 31), tile = new PbfWriter();
  const point = (x: number, y: number) => [9, zig(x), zig(y)];
  tile.writeMessage(3, layer("places", 1, [["kind", "locality"], ["name", "Γάιος"], ["name:en", "Gaios"], ["population_rank", 2]], point(2048, 2048)), null);
  tile.writeMessage(3, layer("earth", 1, [["kind", "island"], ["name", "Next door"]], point(4200, 10)), null);
  tile.writeMessage(3, layer("roads", 2, [["kind", "major_road"]], [9, zig(0), zig(0), 10, zig(4096), zig(0)]), null);
  const bytes = tile.finish(), { names, roads } = readTile(Uint8Array.from(bytes).buffer, 569, 391);
  assert.deepEqual(names.map(([, , name, rank]) => [name, rank]), [["Gaios", 2]]);
  const [lon, lat] = names[0]!;
  assert.ok(lon > 20.03 && lon < 20.39 && lat > 38 && lat < 40);
  assert.deepEqual([roads.length, roads[0]!.length, roads[0]![0]![0]], [1, 2, Math.round((569 / 1024 * 360 - 180) * 1e5) / 1e5]);
});
