// Regenerate the offline land database from the local Protomaps pack.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { PMTiles } from "pmtiles";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

const input = readFileSync("data/charts/ionian/base.pmtiles");
const hash = createHash("sha256").update(input).digest("hex");
if (hash !== "8e3c8c3b500fcc4c26a159f22f47657458e7509440ad6d6994882e68478f8639")
  throw Error("Unexpected Ionian archive. Review coverage and provenance before changing the pinned source.");
const source = new PMTiles({
  getKey: () => hash,
  getBytes: async (offset, length) => ({ data: input.buffer.slice(input.byteOffset + offset, input.byteOffset + offset + length) }),
});
const z = 14, n = 2 ** z;
const col = lon => Math.floor((lon + 180) * n / 360);
const row = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * n / 2);
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const lines = [];
let tiles = 0;
for (let x = col(19.4); x <= col(21.3); x++) {
  for (let y = row(39.6); y <= row(38); y++) {
    const tile = await source.getZxy(z, x, y);
    if (!tile) throw Error(`Missing tile ${x}/${y}`);
    const { layers } = new VectorTile(new PbfReader(new Uint8Array(tile.data)));
    let covered = false;
    for (const name of ["earth", "water"]) {
      const layer = layers[name];
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        if (f.type !== 3 || f.properties.kind !== (name === "earth" ? "earth" : "ocean")) continue;
        covered = true;
        if (name !== "earth") continue;
        for (const ring of f.loadGeometry()) {
          let area = 0;
          for (let j = 1; j < ring.length; j++)
            area += ring[j-1].x * ring[j].y - ring[j].x * ring[j-1].y;
          if (area <= 0) throw Error("Unexpected interior ring or degenerate polygon");
          // Retain the tile buffers so neighbouring pieces overlap at seams.
          const coords = ring.map(p => [
            (x + p.x / layer.extent) / n * 360 - 180,
            Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + p.y / layer.extent) / n))) * 180 / Math.PI,
          ]);
          const prev = [0, 0], min = [180, 90], max = [-180, -90];
          let encoded = "";
          for (const point of coords) for (const axis of [0, 1]) {
            const value = Math.round(point[axis] * 100000);
            min[axis] = Math.min(min[axis], value / 100000);
            max[axis] = Math.max(max[axis], value / 100000);
            const delta = value - prev[axis];
            prev[axis] = value;
            let bits = delta < 0 ? -2 * delta - 1 : 2 * delta;
            while (bits >= 32) { encoded += alphabet[32 + (bits & 31)]; bits >>= 5; }
            encoded += alphabet[bits];
          }
          lines.push([...min, ...max, encoded].join(","));
        }
      }
    }
    if (!covered) throw Error(`Unclassified tile ${x}/${y}`);
    tiles++;
  }
}
if (tiles !== 8272 || lines.length !== 3721) throw Error("Unexpected land coverage");
const notice = "// © OpenStreetMap contributors via Protomaps · ODbL 1.0 · https://www.openstreetmap.org/copyright\n" +
  "// Modified land extract. See scripts/voyage-ionian.mjs and docs/voyage-demo.md.\n";
writeFileSync("apps/web/src/voyage-ionian-land.ts", notice + "export default \`" + lines.join("\n") + "\`;\n");
console.log(`${tiles} tiles checked, ${lines.length} land rings`);
