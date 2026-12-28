import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const name = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.json$/;
const keep = 7 * 86400000;
const hash = raw => createHash("sha256").update(raw).digest("hex");

/**
 * Validated forecasts as one file per acquisition, outside the served tree. A file appears whole or
 * not at all. Damaged files are ignored and removed when the next forecast is saved.
 * `rules` are the cache limits and eviction order shared with the browser code.
 */
export function weatherSnapshots(dir, { limits, evictions }) {
  const rows = new Map();
  const damaged = new Set();
  let failure = "";
  try {
    mkdirSync(dir, { recursive: true });
    for (const file of readdirSync(dir)) {
      const full = path.join(dir, file);
      const id = name.exec(file)?.[1];
      if (!id) {
        if (file.endsWith(".tmp")) damaged.add(full);
        continue;
      }
      try {
        if (statSync(full).size > limits.entry * 3) throw Error();
        const { version, sha256, ...row } = JSON.parse(readFileSync(full, "utf8"));
        if (version !== 1 || row.id !== id || typeof row.raw !== "string" || row.raw.length > limits.entry ||
            !Number.isSafeInteger(row.retrieved) || !Number.isSafeInteger(row.used) ||
            !Array.isArray(row.requests) || hash(row.raw) !== sha256) throw Error();
        rows.set(id, row);
      } catch { damaged.add(full); }
    }
  } catch (error) { failure = error.code || "unreadable"; }
  trim();

  function trim() {
    const order = [...rows.values()].sort((a, b) => a.used - b.used);
    let size = order.reduce((total, r) => total + r.raw.length, 0);
    for (const row of order) {
      if (rows.size <= limits.count && size <= limits.chars) break;
      // More files than this version keeps. They stay on disk until the next save.
      rows.delete(row.id);
      damaged.add(path.join(dir, row.id + ".json"));
      size -= row.raw.length;
    }
  }
  function publish(row) {
    const file = path.join(dir, row.id + ".json");
    writeFileSync(file + ".tmp", JSON.stringify({ version: 1, sha256: hash(row.raw), ...row }), { flush: true, mode: 0o600 });
    renameSync(file + ".tmp", file);
    rows.set(row.id, row);
  }
  function remove(id) {
    rmSync(path.join(dir, id + ".json"), { force: true });
    rows.delete(id);
  }
  return {
    get damaged() { return damaged.size; },
    async list() {
      if (failure) throw Error("Weather storage unavailable");
      return [...rows.values()].map(row => ({ ...row }));
    },
    async add({ id, raw, retrieved, used, request }) {
      if (failure || !name.test(id + ".json") || rows.has(id) || raw.length > limits.entry) throw Error("Cannot save forecast");
      const row = { id, raw, retrieved, used, requests: request ? [request] : [] };
      const old = evictions([...rows.values()], row);
      // Publish first. A full disk then keeps every earlier forecast.
      publish(row);
      for (const key of old) remove(key);
      for (const other of [...rows.values()]) if (used - other.retrieved > keep) remove(other.id);
      for (const file of damaged) { try { rmSync(file, { force: true }); damaged.delete(file); } catch { /* Retry next time. */ } }
    },
    async supplement(id, expected, next, request) {
      const row = rows.get(id);
      const size = [...rows.values()].reduce((total, r) => total + r.raw.length, 0);
      if (!row || row.raw !== expected || next.length > limits.entry || size - expected.length + next.length > limits.chars)
        throw Error("Cannot extend acquisition");
      publish({ ...row, raw: next, requests: request ? [...row.requests, request] : row.requests });
    },
    /** Recent use only orders eviction, so it is kept in memory and not worth rewriting a forecast for. */
    async touch(id, used) {
      const row = rows.get(id);
      if (row) row.used = used;
    },
  };
}
