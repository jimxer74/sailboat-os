import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, open, realpath } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";
import { dirname, join, relative } from "node:path";
import { PMTiles } from "pmtiles";
import { bytesPath, checkHeader, coveragePath, digest, etag, extent, maxRange, size, sourceDate } from "../../src/map/archive.js";

export async function readArchive(root: string) {
  // Linked checkouts share the main checkout's ignored charts, never a request path.
  if ((await lstat(join(root, ".git")).catch(() => undefined))?.isFile()) {
    root = dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 2000 }).trim());
  }
  const path = join(await realpath(root), "data", "charts", "ionian", "base.pmtiles");
  if (relative(path, await realpath(path))) throw Error("Unexpected chart location");
  const file = await open(path, "r");
  let bytes: Buffer;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== size) throw Error("Unsupported archive");
    bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(bytes, offset, size - offset, offset);
      if (!bytesRead) throw Error("Incomplete archive");
      offset += bytesRead;
    }
  } finally { await file.close(); }
  if (createHash("sha256").update(bytes).digest("hex") !== digest) throw Error("Wrong digest");
  const archive = await checkHeader(new PMTiles({
    getKey: () => digest,
    getBytes: async (start, length) => ({ data: Uint8Array.from(bytes.subarray(start, start + length)).buffer }),
  }));
  const meta = await archive.getMetadata() as Record<string, unknown>;
  if (meta.name !== "Protomaps Basemap" || meta.version !== "4.15.2" ||
      meta["planetiler:osm:osmosisreplicationtime"] !== sourceDate ||
      !Array.isArray(meta.vector_layers)) throw Error("Unsupported metadata");
  const layers = meta.vector_layers.map(layer => layer.id);
  if (!layers.includes("earth") || !layers.includes("places")) throw Error("Unsupported layers");
  return bytes;
}

export function localRequest(req: IncomingMessage) {
  const { host, origin, "sec-fetch-site": site } = req.headers;
  if (!host || (site && site !== "same-origin" && site !== "none")) return false;
  const name = host.replace(/:\d+$/, "");
  return (name === "localhost" || name === "[::1]" || isIP(name) === 4) &&
    (!origin || origin === "http://" + host);
}

export function mapService(load: () => Promise<Buffer>) {
  let snapshot: Promise<Buffer | null> | undefined;
  let pending = 0;
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url ?? "";
    const reject = (code: number) => { res.statusCode = code; res.end(); };
    if (!path.startsWith("/")) return reject(400);
    if (!path.startsWith("/map-source") && !path.startsWith("//")) return next();
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (path !== coveragePath && path !== bytesPath) return reject(404);
    if (!localRequest(req)) return reject(403);
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return reject(405);
    }
    if (pending >= 32) return reject(503);
    pending++;
    res.once("close", () => { pending--; });
    // One bounded verification per server, including negative results.
    const bytes = await (snapshot ??= load().catch(() => null));
    if (res.destroyed) return;
    if (path === coveragePath) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({
        version: 1, overview: "Natural Earth 1:110m",
        detail: bytes ? { digest, size, extent, sourceDate, minZoom: 8, maxZoom: 14,
          attribution: "Protomaps · © OpenStreetMap contributors · ODbL" } : null,
      }));
      return;
    }
    if (!bytes) return reject(503);
    if (req.headers["if-match"] !== etag) return reject(412);
    const range = /^bytes=(\d{1,8})-(\d{1,8})$/.exec(req.headers.range ?? "");
    const start = Number(range?.[1]), end = Number(range?.[2]);
    res.setHeader("Accept-Ranges", "bytes");
    if (!range || start > end || end >= bytes.length || end - start >= maxRange) {
      res.setHeader("Content-Range", "bytes */" + bytes.length);
      return reject(416);
    }
    res.writeHead(206, { "Content-Type": "application/octet-stream", ETag: etag,
      "Content-Range": "bytes " + start + "-" + end + "/" + bytes.length, "Content-Length": end - start + 1 });
    res.end(bytes.subarray(start, end + 1));
  };
}
