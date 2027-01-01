import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, relative } from "node:path";
import { weatherSnapshots } from "../../../../scripts/weather-snapshots.mjs";
import { evictions, limits } from "../../../web/src/voyage-weather-cache.js";
import { expectedSources, qualifyArchiveHour, type Snapshot } from "../../src/passage-weather/index.js";
import { inspectWeatherHour } from "../../src/passage-weather/projection.js";
import { archivePath, demandFor, type Area, type ArchiveEntry } from "../../src/weather-archive.js";
import { routeWeather } from "./route.js";
import { areaWeather } from "./area.js";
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
async function summarize(row: Row, current: boolean, area?: Area): Promise<ArchiveEntry | null> {
  const result = await qualifyArchiveHour(row, Math.floor(row.retrieved / hour) * hour);
  if (!("basis" in result) || result.basis !== "archive") return null;
  const now = Date.now();
  if (current && (row.retrieved > now || result.expiresAt <= now ||
    (!area && !result.evidence.some(e => e.layer === "wind" && e.source === batch.wind || e.layer === "waves" && e.source === batch.waves)))) return null;
  const points = area && demandFor(area);
  const shown = result.evidence.filter(({ layer, source, problems }) => layer !== "currents" && source && !problems.includes("location-count")).flatMap(({ rows }) => rows)
    .filter(({ requested }) => !points || points.some(p => p.latitude === requested.latitude && p.longitude === requested.longitude));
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

/** Historical reads stay separate from the owner-only area quote and consent action. */
export function archiveService(load: () => Promise<Row[]>, weather = areaWeather(), route = routeWeather(load)) {
  const pinned = new Map<Area, { id: string; digest: string }>();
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
    if (path === archivePath + "route/check" || path === archivePath + "route/obtain") {
      const obtain = path.endsWith("/obtain");
      const token = req.headers["x-area-consent"];
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json" ||
          !/^(localhost|127\.0\.0\.1|\[::1\]):5180$/.test(req.headers.host ?? "") || req.socket.localPort !== 5180 ||
          req.headers.origin !== "http://" + req.headers.host || req.headers["sec-fetch-site"] !== "same-origin" ||
          req.headers.forwarded || req.headers["x-forwarded-host"] ||
          (obtain && (req.headers["x-noncommercial"] !== "yes" || typeof token !== "string" ||
            !/^[a-f0-9-]{36}$/.test(token)))) return reject(403);
      if (pending >= 8) return reject(503);
      pending++;
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      try {
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 8192) return reject(413);
        }
        const result = await route(JSON.parse(body), controller.signal, obtain ? token as string : undefined);
        return result ? send(result) : reject(409);
      } catch { return reject(503); } finally { pending--; }
    }
    const selected = /^\/weather-archive\/area\/(west|east|whole)\/(?:(quote|obtain)|([a-f0-9-]{36})\/(\d{13}))$/.exec(path);
    if (selected) {
      const area = selected[1] as Area;
      const [, , action, id, at] = selected;
      const obtain = action === "obtain";
      if (req.method !== (obtain ? "POST" : "GET")) return reject(405);
      const token = req.headers["x-area-consent"];
      if (!/^(localhost|127\.0\.0\.1|\[::1\]):5180$/.test(req.headers.host ?? "") || req.socket.localPort !== 5180 ||
          req.headers["sec-fetch-site"] !== "same-origin" || req.headers.forwarded || req.headers["x-forwarded-host"] ||
          (obtain && (req.headers.origin !== "http://" + req.headers.host || req.headers["x-noncommercial"] !== "yes" ||
            typeof token !== "string" || !/^[a-f0-9-]{36}$/.test(token)))) return reject(403);
      if (pending >= 8) return reject(503);
      pending++;
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      try {
        if (action) {
          const result = await weather.check(area, controller.signal, async (id, digest) => {
            const row = (await load()).find(r => r.id === id && r.sha256 === digest);
            const entry = row && await summarize(row, true, area);
            if (entry) pinned.set(area, { id, digest });
            return entry ?? null;
          }, obtain ? token as string : undefined);
          return result ? send(result) : reject(409);
        }
        const pin = pinned.get(area);
        if (!pin || pin.id !== id) return reject(404);
        const row = (await load()).find(r => r.id === id && r.sha256 === pin.digest);
        if (!row) return reject(404);
        const view = await inspectWeatherHour(row, "current", Number(at));
        if (view.status === "unavailable") return send(view);
        const points = demandFor(area);
        for (const layer of view.layers) {
          for (const cell of layer.cells) cell.requests = cell.requests.filter(({ requested }) =>
            points.some(p => p.latitude === requested.latitude && p.longitude === requested.longitude));
          layer.cells = layer.cells.filter(cell => cell.requests.length);
        }
        return send(view);
      } catch { return reject(503); } finally { pending--; }
    }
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
