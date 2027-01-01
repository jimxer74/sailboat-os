import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, relative } from "node:path";
import { weatherSnapshots } from "../../../../scripts/weather-snapshots.mjs";
import { evictions, limits } from "../../../web/src/voyage-weather-cache.js";
import { expectedSources, qualifyArchiveHour, type Snapshot } from "../../src/passage-weather/index.js";
import { inspectWeatherHour } from "../../src/passage-weather/projection.js";
import { archivePath, type ArchiveEntry } from "../../src/weather-archive.js";
import { localRequest } from "../map/service.js";

const batch = expectedSources([20.03, 20.06].map(longitude => ({ latitude: 39.23, longitude })));
const hour = 3_600_000;
type Row = Required<Snapshot>;

/** The forecasts that v0.1 has saved, read only. An empty list when there are none. */
export async function readForecasts(root: string): Promise<Row[]> {
  // As for the charts: a linked checkout uses the files of the main one.
  if (lstatSync(join(root, ".git"), { throwIfNoEntry: false })?.isFile())
    root = dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 2000 }).trim());
  const directory = join(realpathSync(root), "data", "voyage-weather", "playback-v1");
  // The reader would make the folder when it is not there.
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];
  if (relative(directory, realpathSync(directory))) throw Error("Unexpected forecast location");
  const rows = await weatherSnapshots(directory, { limits, evictions }).list() as { id: string; raw: string; retrieved: number }[];
  // The reader has checked the digest that is in the file and then leaves it out, so this is the same one.
  return rows.map(({ id, raw, retrieved }) => ({ id, raw, retrieved, version: 1, sha256: createHash("sha256").update(raw).digest("hex") }));
}

/** What can be looked at in one of them: the whole hours that have a value, and the box its points are in. */
async function summarize(row: Row, current: boolean): Promise<ArchiveEntry | null> {
  const result = await qualifyArchiveHour(row, Math.floor(row.retrieved / hour) * hour);
  if (!("basis" in result) || result.basis !== "archive") return null;
  const now = Date.now();
  if (current && (row.retrieved > now || result.expiresAt <= now ||
    !result.evidence.some(e => e.layer === "wind" && e.source === batch.wind || e.layer === "waves" && e.source === batch.waves))) return null;
  const shown = result.evidence.filter(({ layer, source, problems }) => layer !== "currents" && source && !problems.includes("location-count")).flatMap(({ rows }) => rows);
  const hours = [...new Set(shown.flatMap(({ valid, fields }) => valid.filter((at, i) => (!current || at > now) && fields.some(({ name, values }) => name !== "wind_gusts_10m" && values[i] !== null))))].sort((a, b) => a - b);
  if (!hours.length) return null;
  const [lons, lats] = [shown.map(({ returned }) => returned.longitude), shown.map(({ returned }) => returned.latitude)];
  return { id: row.id, retrieved: row.retrieved, expiresAt: result.expiresAt, hours, bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] };
}

// Both listing and reading use the same winner, even if the cache changes between requests.
async function newestCurrent(rows: Row[]) {
  for (const row of [...rows].sort((a, b) => b.retrieved - a.retrieved || a.id.localeCompare(b.id))) {
    const entry = await summarize(row, true);
    if (entry) return { row, entry };
  }
}

const loopback = (address = "") => /^(::1|(::ffff:)?127(\.\d{1,3}){3})$/.test(address);

/**
 * Two things to ask for, and only on this computer itself: what is saved, and one hour of one of them. The files stay
 * here. Nothing is written, and no provider is asked for anything.
 */
export function archiveService(load: () => Promise<Row[]>) {
  let known = new Map<string, Row>();
  let pending = 0;
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url ?? "";
    if (!path.startsWith(archivePath.slice(0, -1))) return next();
    const reject = (code: number) => { res.statusCode = code; res.end(); };
    const send = (value: unknown) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)); };
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (!loopback(req.socket.remoteAddress) || !localRequest(req)) return reject(403);
    const current = path.startsWith(archivePath + "current/");
    const asked = /^(?:list|([a-f0-9-]{36})\/(\d{13}))$/.exec(path.slice(archivePath.length + (current ? "current/".length : 0)));
    if (!asked || !path.startsWith(archivePath)) return reject(404);
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return reject(405);
    }
    if (pending >= 8) return reject(503);
    pending += 1;
    try {
      const [, id, at] = asked;
      if (id === undefined) {
        const rows = await load();
        known = new Map(rows.map((row) => [row.id, row]));
        if (current) {
          const latest = await newestCurrent(rows);
          return send({ version: 1, entries: latest ? [latest.entry] : [] });
        }
        const entries = (await Promise.all(rows.map(row => summarize(row, false)))).filter((entry) => entry !== null);
        entries.sort((a, b) => b.retrieved - a.retrieved);
        return send({ version: 1, entries });
      }
      const row = known.get(id);
      if (!row) return reject(404);
      if (current) {
        const latest = await newestCurrent(await load());
        if (!latest || latest.row.id !== id || latest.row.sha256 !== row.sha256 ||
            !latest.entry.hours.includes(Number(at))) return reject(404);
        return send(await inspectWeatherHour(latest.row, "current", Number(at)));
      }
      send(await inspectWeatherHour(row, "historical-inspection", Number(at)));
    } catch { reject(503); } finally { pending -= 1; }
  };
}
