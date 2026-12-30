import { PMTiles } from "pmtiles";
import { bytesPath, checkHeader, coveragePath, digest, etag, extent, maxRange, size, sourceDate } from "./archive.js";

const local = { mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store" } as const;

export async function openShared() {
  const response = await fetch(coveragePath, { ...local, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error("Map host unavailable");
  const { version, detail } = await response.json();
  if (version !== 1 || detail?.digest !== digest || detail.size !== size ||
      detail.sourceDate !== sourceDate || JSON.stringify(detail.extent) !== JSON.stringify(extent) ||
      detail.minZoom !== 8 || detail.maxZoom !== 14) throw Error("Verified detail unavailable");
  return checkHeader(new PMTiles({
    getKey: () => digest,
    async getBytes(start, length, signal) {
      const end = start + length - 1;
      if (start < 0 || length < 1 || length > maxRange || end >= size) throw Error("Invalid range");
      const interval = start + "-" + end;
      const timeout = AbortSignal.timeout(8000);
      const result = await fetch(bytesPath, { ...local,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { Range: "bytes=" + interval, "If-Match": etag },
      });
      if (result.status !== 206 || result.headers.get("etag") !== etag ||
          result.headers.get("content-range") !== "bytes " + interval + "/" + size ||
          result.headers.get("content-length") !== String(length)) throw Error("Unexpected map response");
      const data = await result.arrayBuffer();
      if (data.byteLength !== length) throw Error("Incomplete map response");
      return { data, etag };
    },
  }));
}
