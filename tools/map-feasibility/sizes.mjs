import { open } from "node:fs/promises";
import { PMTiles, tileIdToZxy } from "pmtiles";

// Inspect only trusted local PMTiles v3 files. No requests or tile decoding.
for (const path of process.argv.slice(2)) {
  const file = await open(path, "r");
  try {
    const source = {
      getKey: () => path,
      async getBytes(offset, length) {
        const bytes = Buffer.alloc(length);
        const { bytesRead } = await file.read(bytes, 0, length, offset);
        return { data: bytes.buffer.slice(0,bytesRead) };
      }
    };
    const archive = new PMTiles(source);
    const h = await archive.getHeader();
    const totals = new Map([10,12,14].map(z => [z, new Map()]));
    async function visit(offset, length, depth = 0) {
      if (depth > 3) throw new Error("Directory nesting too deep");
      const entries = await archive.cache.getDirectory(source,offset,length,h);
      for (const e of entries) {
        if (e.runLength === 0) await visit(h.leafDirectoryOffset + e.offset,e.length,depth+1);
        else {
          const [zoom] = tileIdToZxy(e.tileId);
          for (const [limit,tiles] of totals) if (zoom <= limit) tiles.set(e.offset,e.length);
        }
      }
    }
    await visit(h.rootDirectoryOffset,h.rootDirectoryLength);
    const bytes = [...totals.values()].map(tiles => [...tiles.values()].reduce((a,b)=>a+b,0));
    console.log(path, "file bytes", (await file.stat()).size, "unique payload bytes through z10/12/14", bytes);
    if (h.maxZoom === 14 && bytes[2] !== h.tileDataLength) throw new Error("Payload differs from header");
  } finally { await file.close(); }
}
