import { cacheAge, compatibleRuns, downloadBatch, hasDirections, hour, type Point } from "./ionian-forecast";
import { maxSections } from "./voyage-detour";
import { knownCohort, pairedWeather } from "./voyage-gust-provider";
import type { PlannerWeather } from "./voyage-planner-weather";

export const desktopKey = "sailboat-dev-route-gusts-v3";
const MiB = 1024 * 1024;
export const limits = { count: 12, chars: 16 * MiB, entry: 4 * MiB, points: 3 * (maxSections + 1) };
export type Snapshot = { id: string; raw: string; retrieved: number; used: number };
export type Archive = {
  list(): Promise<Snapshot[]>;
  add(record: Snapshot): Promise<void>;
  supplement?(id: string, expected: string, next: string): Promise<void>;
  touch(id: string, now: number): Promise<void>;
};

// Each original pairedWeather envelope includes the canonical source URLs, original
// requested coordinates, location IDs, provider units, hourly data and any run IDs.
export function evictions(records: Snapshot[], incoming: Snapshot) {
  const expired = (r: Snapshot) => Number(incoming.used - r.retrieved >= cacheAge);
  const ordered = [...records].sort((a, b) => expired(b) - expired(a) || a.used - b.used || a.retrieved - b.retrieved);
  let size = incoming.raw.length + ordered.reduce((total, r) => total + r.raw.length, 0);
  const remove: string[] = [];
  for (const r of ordered) {
    if (size <= limits.chars && records.length - remove.length < limits.count) break;
    remove.push(r.id);
    size -= r.raw.length;
  }
  return remove;
}

/** One read/write transaction per mutation, including eviction. A quota abort rolls back both. */
export function weatherArchive(): Archive {
  const table = "acquisitions";
  function access(mode: IDBTransactionMode, update?: (store: IDBObjectStore, rows: Snapshot[]) => void) {
    return new Promise<Snapshot[]>((resolve, reject) => {
      const open = indexedDB.open("sailboat.desktop-playback.icon-global.gusts.v1", 1);
      open.onupgradeneeded = () => open.result.createObjectStore(table, { keyPath: "id" });
      let blocked = false;
      open.onerror = open.onblocked = () => { blocked = true; reject(Error("Weather storage unavailable")); };
      open.onsuccess = () => {
        const db = open.result;
        if (blocked) { db.close(); return; }
        try {
          const tx = db.transaction(table, mode);
          const store = tx.objectStore(table);
          const all = store.getAll(undefined, limits.count + 1);
          tx.onabort = () => reject(Error("Weather storage transaction failed"));
          tx.oncomplete = () => resolve(all.result);
          all.onsuccess = () => {
            try {
              if (all.result.length > limits.count) throw Error();
              update?.(store, all.result);
            } catch { tx.abort(); }
          };
        } catch (error) { reject(error); }
        finally { db.close(); }
      };
    });
  }
  return {
    list: () => access("readonly"),
    async add(record) {
      if (record.raw.length > limits.entry) throw Error("Oversized acquisition");
      await access("readwrite", (store, rows) => {
        for (const key of evictions(rows, record)) store.delete(key);
        store.add(record);
      });
    },
    async supplement(id, expected, next) {
      await access("readwrite", (store, rows) => {
        const row = rows.find(item => item.id === id);
        if (!row || row.raw !== expected || next.length > limits.entry ||
          rows.reduce((size, item) => size + item.raw.length, 0) - expected.length + next.length > limits.chars)
          throw Error("Cannot extend acquisition");
        store.put({ ...row, raw: next });
      });
    },
    async touch(id, now) {
      await access("readwrite", (store, rows) => {
        const row = rows.find(item => item.id === id);
        if (row) store.put({ ...row, used: now });
      });
    },
  };
}

export function acquisition(count: number, currents: boolean, ensemble: boolean, window: boolean, desktop = true) {
  const replay = desktop ? !window && count <= 21 : window || count <= 21;
  const base = count * (2 + Number(currents) + (replay ? 2 : 0));
  const omitted = ensemble && base + count * 8 >= 600;
  return { replay, omitted, ensemble: ensemble && !omitted, units: base + (ensemble && !omitted ? count * 8 : 0) };
}

const key = (point: Point) => JSON.stringify([point.latitude, point.longitude]);
export function validPoints(points: Point[]) {
  if (!Array.isArray(points) || points.length < 2 || points.length > limits.points) return false;
  for (const p of points) if (!p || !Number.isFinite(p.latitude) || Math.abs(p.latitude) > 90 ||
    !Number.isFinite(p.longitude) || Math.abs(p.longitude) > 180) return false;
  return true;
}

// Many route endpoints have repeated coordinates. Match occurrences one-to-one
// rather than aliasing a duplicate to the nearest returned provider cell.
function indices(original: Point[], requested: Point[]) {
  const index = new Map<string, number[]>();
  original.forEach((point, i) => {
    const id = key(point);
    if (!index.has(id)) index.set(id, []);
    index.get(id)!.push(i);
  });
  return requested.map(point => index.get(key(point))?.shift());
}

type Hit = { id: string; retrieved: number; projected: boolean; gaps: number; horizon: number; message: string; pairUntil?: number };
export type Lookup = {
  matches: Hit[];
  hit?: Hit;
  weather?: PlannerWeather;
  pairBase?: string;
  covered: number;
  reason: string;
  unavailable: boolean;
};

export async function lookup(archive: Archive, storage: Pick<Storage, "getItem">, points: Point[],
    currents: boolean, ensemble: boolean, window: boolean, now: number, signal: AbortSignal, selected?: string) {
  const result: Lookup = { matches: [], covered: 0, reason: "No saved route", unavailable: false };
  if (!validPoints(points) || !Number.isSafeInteger(now)) throw Error("Invalid route or clock");
  const entries: Snapshot[] = [];
  try {
    const rows = await archive.list();
    if (rows.length > limits.count) throw Error();
    entries.push(...rows.filter(r => r && typeof r.id === "string" && r.id.length <= 80 && Number.isSafeInteger(r.retrieved)));
  } catch { result.unavailable = true; }
  // Existing playback installations can still read their last single-route cache.
  try {
    const raw = storage.getItem(desktopKey);
    if (raw && raw.length <= limits.entry) entries.push({ id: "legacy", raw, retrieved: 0, used: 0 });
  } catch { result.unavailable = true; }
  entries.sort((a, b) => b.retrieved - a.retrieved);
  for (const entry of entries) {
    signal.throwIfAborted();
    try {
      if (typeof entry.raw !== "string" || entry.raw.length > limits.entry) throw Error();
      const saved = JSON.parse(entry.raw);
      if (typeof saved.key !== "string" || saved.key.length > 16384) throw Error();
      const [original, flow, members] = JSON.parse(saved.key);
      if (!validPoints(original) || typeof flow !== "boolean" || typeof members !== "boolean") throw Error();
      const mapping = indices(original, points);
      const count = mapping.filter(i => i !== undefined).length;
      const decoded = JSON.parse(saved.primary);
      const retrieved = decoded.retrieved;
      if (!Number.isSafeInteger(retrieved) || retrieved > now || (entry.id !== "legacy" && retrieved !== entry.retrieved))
        throw Error();
      if (now - retrieved >= cacheAge) {
        if (count) result.reason = "Saved forecast expired (six-hour maximum)";
        continue;
      }
      if (!count) { result.reason = "Different route points"; continue; }
      // Validate against the original request before using even one location.
      const weather = await pairedWeather(undefined, { download: downloadBatch, now: () => now,
        fetch: async () => { throw Error("Cache reads cannot acquire weather"); } }, {
        storage: { getItem: () => entry.raw, setItem() {} }, cacheKey: desktopKey,
        cacheOnly: true, departureWindow: window, desktopGusts: true,
      })(original, flow, members, signal);
      if (weather.forecasts.length !== original.length ||
          ![decoded.wind, decoded.waves, ...(flow ? [decoded.currents] : []), ...(members ? [decoded.ensemble] : [])]
            .every(layer => compatibleRuns(original.length, layer))) throw Error();
      if ((currents && !flow) || (ensemble && !members)) {
        result.reason = "Missing requested currents or ensemble";
        continue;
      }
      result.covered = Math.max(result.covered, count);
      if (count < points.length) {
        result.reason = "New points require one coherent forecast. Separate model runs cannot be combined.";
        continue;
      }
      const projected = original.length !== points.length || mapping.some((i, j) => i !== j);
      const forecasts = mapping.map(i => {
        const { current, members: series, ...cell } = weather.forecasts[i!];
        return { ...cell, ...(currents ? { current } : {}), ...(ensemble ? { members: series } : {}) };
      });
      let gaps = 0, horizon = 0, missingEnsemble = false;
      const start = Math.ceil(now / hour) * hour;
      const end = Math.floor(retrieved / (24 * hour)) * 24 * hour + 119 * hour;
      for (const cell of forecasts) {
        let partial = false;
        for (let t = start; t <= end; t += hour) {
          const flow = cell.current?.values.get(t);
          if (cell.wind.values.get(t) == null || cell.waves.values.get(t) == null || !hasDirections(cell, t) ||
              (cell.waves.period?.get(t) ?? -1) <= 0 || (currents && (flow == null || (flow !== 0 && cell.current?.direction?.get(t) == null)))) {
            partial = true;
            continue;
          }
          horizon = Math.max(horizon, t);
          if (ensemble && !cell.members?.every(m => m.values.get(t) != null && m.direction?.get(t) != null))
            missingEnsemble = true;
        }
        if (partial) gaps++;
      }
      if (!horizon) { result.reason = "No matching wind, direction and wave period hours"; continue; }
      // An ordered subset retains its original source. Never qualify it as a new
      // exact-URL gust pair or a new reassessment revision.
      const message = [projected ? "Single-source subset · gust replay and forecast comparison unavailable for changed point order" : "",
        gaps ? gaps + " points have gaps in the 5-day forecast" : "",
        missingEnsemble ? "Ensemble coverage incomplete" : "",
        !window && points.length <= 21 && !weather.expiresAt ? "Separate two-day gust pair unavailable" : ""].filter(Boolean).join(". ");
      const pairUntil = archive.supplement && !projected && !window && !saved.candidate &&
        entry.id !== "legacy" && points.length <= 21 && flow === currents && ensemble === members &&
        now - retrieved <= 12000 && knownCohort(points.length, decoded.wind) && knownCohort(points.length, decoded.waves)
        ? retrieved + 12000 : undefined;
      const hit = { id: entry.id, retrieved, projected, gaps, horizon, message, pairUntil };
      result.matches.push(hit);
      if (selected ? entry.id === selected : (!result.hit || (result.hit.projected && !projected))) {
        result.hit = hit;
        result.pairBase = pairUntil ? entry.raw : undefined;
        result.weather = { ...weather, forecasts, acquisitionId: entry.id,
          ...(projected ? { report: () => ({ kind: "unavailable" as const, reason: "incompatible" as const }) } : {}) };
      }
    } catch { result.reason = "Incompatible or invalid saved source, layers or location IDs"; }
  }
  signal.throwIfAborted();
  if (selected && !result.hit) result.reason = "Selected acquisition unavailable or expired";
  return result;
}
