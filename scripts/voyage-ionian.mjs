// node scripts/voyage-ionian.mjs data/land-polygons-split-4326-20261214.zip
import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";

const archive = process.argv[2];
const hash = createHash("sha256");
for await (const chunk of createReadStream(archive)) hash.update(chunk);
const digest = hash.digest("hex");
console.log(digest);
if (digest !== "59d3c0484ce5d5efae805d4b79a50076634e7858f77e351d2cec0c6ee1a63d52") throw Error("Unexpected OSM archive. Check the source date and compare the routing fixtures before updating.");
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
// Keep the existing Ionian pack as one tile. For the expansion, assign each
// complete ring to one 2-degree cell and index the actual extent, including
// overhang into neighbouring cells. Do not cut polygons at tile boundaries.
function tile(w, s, e, n) {
  if (e >= 14 && w <= 24 && n >= 35 && s <= 41.5) return "ionian";
  return Math.floor(w / 2) * 2 + "_" + Math.floor(s / 2) * 2;
}
const areas = [
  { id: "med", name: "Mediterranean", west: -6, south: 29, east: 37, north: 47 },
  { id: "baltic", name: "Baltic", west: 9, south: 53, east: 31, north: 66.5 },
  { id: "atlantic", name: "Eastern Atlantic", west: -27.5, south: 14, east: -5, north: 44 },
].map(area => ({ ...area, lines: [] }));
let vertices = 0;

function encode(points) {
  const prev = [0, 0], min = [180, 90], max = [-180, -90];
  let encoded = "";
  for (const point of points) {
    const rounded = point.map(coord => Math.round(coord * 100000));
    if (rounded[0] === prev[0] && rounded[1] === prev[1]) continue;
    vertices++;
    for (const axis of [0, 1]) {
      const value = rounded[axis];
      min[axis] = Math.min(min[axis], value / 100000);
      max[axis] = Math.max(max[axis], value / 100000);
      const delta = value - prev[axis];
      prev[axis] = value;
      let bits = delta < 0 ? -2 * delta - 1 : 2 * delta;
      while (bits >= 32) { encoded += alphabet[32 + (bits & 31)]; bits >>= 5; }
      encoded += alphabet[bits];
    }
  }
  return { west: min[0], south: min[1], east: max[0], north: max[1], line: [...min, ...max, encoded].join(",") };
}

function record(buf) {
  if (buf.readInt32LE(0) !== 5) throw Error("Expected a polygon record");
  const [w,s,e,n] = [4,12,20,28].map(offset => buf.readDoubleLE(offset));
  const targets = areas.filter(area => e >= area.west && w <= area.east && n >= area.south && s <= area.north);
  if (!targets.length) return;
  const count = buf.readInt32LE(36), total = buf.readInt32LE(40);
  if (count < 1 || 44 + count * 4 + total * 16 !== buf.length) throw Error("Invalid polygon layout");
  for (let part = 0; part < count; part++) {
    const start = buf.readInt32LE(44 + 4 * part);
    const end = part + 1 === count ? total : buf.readInt32LE(48 + 4 * part);
    const points = [];
    for (let i = start; i < end; i++) {
      const offset = 44 + count * 4 + 16 * i;
      points.push([buf.readDoubleLE(offset), buf.readDoubleLE(offset + 8)]);
    }
    // Retain original rings. Clipping a concave coastline into cells can create
    // artificial connecting edges across water at the internal seams.
    const ring = { ...encode(points), tile: tile(w, s, e, n) };
    for (const area of targets) area.lines.push(ring);
  }
}

// Stream the shapefile records without extracting a global database to disk.
const members = execFileSync("tar", ["-tf", archive], { encoding: "utf8" }).split(/\r?\n/).filter(f => f.endsWith(".shp"));
if (!members.length) throw Error("No shapefiles");
for (const member of members) {
  const tar = spawn("tar", ["-xOf", archive, member], { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  const finished = once(tar, "close");
  let pending = Buffer.alloc(0), expected = 0, bytes = 0;
  for await (const chunk of tar.stdout) {
    bytes += chunk.length;
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    if (!expected) {
      if (pending.length < 100) continue;
      if (pending.readInt32BE() !== 9994 || pending.readInt32LE(32) !== 5) throw Error("Invalid SHP header");
      expected = pending.readUInt32BE(24) * 2;
      pending = pending.subarray(100);
    }
    while (pending.length >= 8) {
      const size = 8 + pending.readUInt32BE(4) * 2;
      if (size > pending.length) break;
      record(pending.subarray(8, size));
      pending = pending.subarray(size);
    }
  }
  if ((await finished)[0] !== 0 || !expected || bytes !== expected || pending.length) throw Error("Incomplete shapefile");
}

const notice = "// © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright\n" +
  "// Modified land extract. See scripts/voyage-ionian.mjs and docs/voyage-demo.md.\n";
const root = "apps/web/src";
mkdirSync(root + "/voyage-coasts", { recursive: true });
const manifest = [];
for (const { lines, id, ...area } of areas) {
  if (!lines.length) throw Error("Empty " + id);
  if (id === "med") lines.sort((a,b) => a.tile < b.tile ? -1 : a.tile > b.tile ? 1 : 0);
  else lines.sort((a, b) => Math.floor(a.west) - Math.floor(b.west) || a.south - b.south);
  const chunks = [];
  let size = 0, group = [], part = 0;
  function flush() {
    const path = id !== "med" ? "voyage-coasts/" + id + "-" + chunks.length :
      group[0].tile === "ionian" ? "voyage-ionian-land" : "voyage-coasts/med-" + group[0].tile + "-" + part++;
    const body = group.map(r => r.line).join("\n");
    writeFileSync(root + "/" + path + ".ts", notice + "export default `" + body + "`;\n");
    const box = group.reduce((b, r) => ({ west: Math.min(b.west,r.west), south: Math.min(b.south,r.south),
      east: Math.max(b.east,r.east), north: Math.max(b.north,r.north) }), { west: 180, south: 90, east: -180, north: -90 });
    chunks.push("    { ..."+JSON.stringify(box)+", load: () => import(\"./"+path+"\") }");
    group = [];
    size = 0;
  }
  for (const ring of lines) {
    if (id === "med" && size && ring.tile !== group[0].tile) {
      flush();
      part = 0;
    }
    if (size && size + ring.line.length > 1800000 && !(id === "med" && ring.tile === "ionian")) flush();
    size += ring.line.length + 1;
    group.push(ring);
  }
  if (size) flush();
  manifest.push("  { ..."+JSON.stringify(area)+", chunks: [\n"+chunks.join(",\n")+"\n  ] }");
  console.log(id, lines.length, "rings", chunks.length, "chunks");
}
writeFileSync(root + "/voyage-coast-index.ts", notice + "export const regions = [\n" + manifest.join(",\n") + "\n];\n");
console.log(vertices, "vertices");
