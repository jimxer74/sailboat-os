import { maxSections } from "./voyage-detour";
import {
  bindExpectedGustBatch, compatibleRuns, cacheAge, candidateGustSources, forecastSources, hour, parseBatch, parseDesktopGustBatch, type Forecast, type Point,
} from "./ionian-forecast";
import { matchGustInput } from "./voyage-gust-advisory";
import { assessRouteGustExposure } from "./voyage-gust-exposure";
import { nearestWindForecast, samplingPoints } from "./voyage-weather";
import { boundedPoints, runGustReplay } from "./voyage-gust-replay";
import type { GustReport, PlannerWeather, WeatherDeps, WeatherLoader } from "./voyage-planner-weather";

const cacheKey = "sailboat-maplibre-icon-global-pair-v1";
const day = 24 * hour;
const maxCells = 21;
const MiB = 1024 * 1024;
const maxStoredChars = 4 * MiB;
type Reason = Extract<GustReport, { kind: "unavailable" }>["reason"];
type Input = NonNullable<ReturnType<typeof matchGustInput>>;

function unavailable(reason: Reason, forecasts: Forecast[] = [], source: PlannerWeather["source"] = "primary"): PlannerWeather {
  return { forecasts, source, report: () => ({ kind: "unavailable", reason }) };
}

class WeatherFailure extends Error {}
function diagnostic(error: unknown) {
  if (error instanceof WeatherFailure) return error.message;
  if (error instanceof SyntaxError) return "Malformed forecast JSON.";
  if (error instanceof DOMException && error.name === "TimeoutError") return "Weather request timed out.";
  return "Forecast validation failed.";
}

// Limit decoded bytes even for compressed or chunked responses. The primary
// downloader consumes .json(); return only a bounded, fully read body to it.
async function readBounded(response: Response, maxBytes: number, signal: AbortSignal) {
  const size = response.headers.get("content-length");
  if (!response.ok || response.redirected || !response.body ||
      !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "") ||
      (size !== null && (!/^\d+$/.test(size) || Number(size) > maxBytes))) {
    void response.body?.cancel().catch(() => {});
    if (!response.ok) throw new WeatherFailure("Weather provider HTTP " + response.status + ".");
    if (size !== null && Number(size) > maxBytes) throw new WeatherFailure("Weather response too large.");
    throw new WeatherFailure("Invalid weather response headers or body.");
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      if (chunk.value.length > maxBytes - length) throw new WeatherFailure("Weather response too large.");
      bytes.set(chunk.value, length);
      length += chunk.value.length;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
  signal.throwIfAborted();
  return new Response(bytes.subarray(0, length));
}

function boundedFetch(request: typeof fetch, allowed: Map<string, number>, abort: AbortSignal, failure: (message: string) => void): typeof fetch {
  return async (url, init) => {
    const limit = typeof url === "string" && allowed.get(url);
    if (!limit || typeof url !== "string") throw new Error("Unexpected forecast request");
    allowed.delete(url); // No retries or alternate destinations.
    const signal = AbortSignal.any([abort, init?.signal ?? AbortSignal.timeout(12000)]);
    signal.throwIfAborted();
    try {
      const response = await request(url, {
        method: "GET", signal, redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      });
      if (response.url && response.url !== url) {
        void response.body?.cancel().catch(() => {});
        throw new WeatherFailure("Unexpected forecast source.");
      }
      return await readBounded(response, limit, signal);
    } catch (error) {
      failure(signal.aborted ? "Weather request cancelled or timed out." :
        error instanceof WeatherFailure ? error.message : "Weather connection failed.");
      throw error;
    }
  };
}

function checkCells(raw: unknown, points: Point[], start: number, slots: number, routeCells = false) {
  if (!Array.isArray(raw) || raw.length !== points.length) throw new Error("Wrong location count");
  const seen = new Set<number>();
  for (const cell of raw) {
    const index = cell.location_id === undefined ? 0 : cell.location_id;
    if (!Number.isInteger(index) || !points[index] || seen.has(index)) throw new Error("Ambiguous cell");
    seen.add(index);
    const { latitude, longitude } = points[index];
    if (!Number.isFinite(cell.latitude) || !Number.isFinite(cell.longitude) ||
        Math.abs(cell.latitude) > 90 || Math.abs(cell.longitude) > 180 ||
        (!routeCells && 60 * Math.hypot(cell.latitude - latitude, (cell.longitude - longitude) * Math.cos(latitude * Math.PI / 180)) > 12))
      throw new WeatherFailure("Forecast cell outside the 12 NM matching limit or invalid coordinates.");
    const times = cell.hourly?.time;
    if (!Array.isArray(times) || times.length > slots ||
        times.some(t => !Number.isSafeInteger(t) || t * 1000 < start || t * 1000 >= start + slots * hour))
      throw new Error("Unexpected forecast horizon");
  }
}

function primaryBatch(primary: Record<string, unknown>, points: Point[], currents: boolean, ensemble: boolean, now: number, routeCells = false, desktopGusts = false) {
  if (primary.simulated !== undefined || primary.simulatedBench !== undefined || typeof primary.retrieved !== "number" ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(primary.retrieved) ||
      primary.retrieved > now || now - primary.retrieved >= cacheAge ||
      (primary.currentSource !== undefined) !== currents || (primary.ensembleSource !== undefined) !== ensemble)
    throw new Error("Expired or incompatible primary forecast");
  const start = Math.floor(primary.retrieved / day) * day;
  checkCells(primary.wind, points, start, 120, routeCells);
  checkCells(primary.waves, points, start, 120, routeCells);
  if (currents) checkCells(primary.currents, points, start, 120, routeCells);
  if (ensemble) checkCells(primary.ensemble, points, start, 120, routeCells);
  const forecasts = desktopGusts ? parseDesktopGustBatch(primary, points) : parseBatch(primary, points, true, 5, routeCells);
  return { forecasts, wind: primary.wind, start };
}

function bind(candidate: unknown, points: Point[], primary: ReturnType<typeof primaryBatch>, now: number, desktopWindow = false) {
  if (!candidate || typeof candidate !== "object" || !("wind" in candidate) || !("waves" in candidate)) return;
  checkCells(candidate.wind, points, primary.start, 48);
  checkCells(candidate.waves, points, primary.start, 48);
  if ("simulated" in candidate || "simulatedBench" in candidate) return;
  const input = matchGustInput(candidate, points, primary.forecasts, primary.wind, now, desktopWindow);
  if (!input || !input.batch.some(f => f.gust?.quality === "known" || f.gust?.quality === "partial")) return;
  return input;
}

export function sampledGusts(input: Input, days: 2 | 5): NonNullable<PlannerWeather["windowGusts"]> {
  const lastIntervalEnd = input.start + (days * 24 - 1) * hour;
  return (route, locate, midnight, now) => {
    if (!Number.isSafeInteger(now) || now < input.gustTime || now - input.retrieved >= cacheAge)
      return { coverage: "Expired forecast" };
    const meta = { days, retrieved: input.gustTime, lastIntervalEnd };
    if (!Number.isSafeInteger(midnight) || midnight < input.start ||
        (locate.levels ?? 12) > 2 * maxSections ||
        !bindExpectedGustBatch(input.batch, candidateGustSources(samplingPoints(locate), days).wind).ok)
      return { coverage: "Incompatible forecast" };
    if (midnight + route.departure * hour >= lastIntervalEnd)
      return { ...meta, coverage: days === 2 ? "Outside two-day forecast" : "Outside five-day forecast" };
    const sample = assessRouteGustExposure(route, input.batch, midnight, locate);
    if (sample.peakKn === undefined) return { ...meta, coverage: "No usable samples" };
    const incomplete = sample.unmapped || sample.covered < sample.required || midnight + route.arrival * hour > lastIntervalEnd;
    const legs = route.legs.map((leg, i) => {
      if (leg.end <= leg.start) return;
      const from = i ? route.legs[i - 1].endPoint : { row: 0, lane: 4 };
      const at = locate((from.row + leg.endPoint.row) / 2, (from.lane + leg.endPoint.lane) / 2);
      const cell = nearestWindForecast(input.batch, at);
      const gust = cell?.gust;
      if (!cell || !gust || (gust.quality !== "known" && gust.quality !== "partial") ||
          gust.latitude !== cell.wind.latitude || gust.longitude !== cell.wind.longitude) return;
      const end = midnight + Math.ceil((leg.start + leg.end) / 2) * hour;
      const kn = gust.values.get(end);
      if (kn == null || !Number.isFinite(kn) || kn < 0 || end > lastIntervalEnd) return;
      return { kn, endUtc: new Date(end).toISOString().slice(5, 16).replace("T", " ") + " UTC" };
    });
    return { ...meta, legs, peakKn: sample.peakKn, hours: sample.hours?.filter(h => h.end <= lastIntervalEnd),
      coverage: (incomplete ? "Incomplete · " : "Sampled · ") + sample.covered + "/" + sample.required + " cell-hours" };
  };
}

function paired(forecasts: Forecast[], input: Input, source: PlannerWeather["source"], desktopWindow = false): PlannerWeather {
  const lastIntervalEnd = input.start + 47 * hour;
  return {
    forecasts, source, expiresAt: input.retrieved + cacheAge,
    windowGusts: desktopWindow ? sampledGusts(input, 2) : undefined,
    report(route, context, midnight, now) {
      if (!Number.isSafeInteger(now) || now < input.gustTime || now - input.retrieved >= cacheAge)
        return { kind: "unavailable", reason: "expired" };
      if (!route || !context?.grid || context.trip.rules?.midnight !== midnight)
        return { kind: "unavailable", reason: "unsupported" };
      if (midnight < input.start || midnight + route.arrival * hour > lastIntervalEnd)
        return { kind: "unavailable", reason: "outside-window" };
      try {
        const points = boundedPoints(context.grid.position);
        if (input.batch[0].gust?.source !== candidateGustSources(points, 2).wind)
          return { kind: "unavailable", reason: "incompatible" };
        const { rows } = runGustReplay(route, context, input.batch, midnight, context.grid.position, undefined, input.start);
        return { kind: "forecast", retrieved: input.gustTime, lastIntervalEnd, midnight, rows };
      } catch {
        return { kind: "unavailable", reason: "unsupported" };
      }
    },
  };
}

// Independently acquired replay layers require explicit per-model run IDs on
// every cell, in addition to the existing 12 second and value-by-value checks.
export function knownCohort(count: number, ...layers: unknown[]) {
  return compatibleRuns(count, ...layers) && layers.every(layer => Array.isArray(layer) &&
    layer.every(cell => typeof (cell.model_run ?? cell.run_id ?? cell.runId) === "string"));
}

export async function addReplayPair(raw: string, points: Point[], currents: boolean, ensemble: boolean,
    now: () => number, fetcher: typeof fetch, signal: AbortSignal) {
  const saved = JSON.parse(raw);
  if (saved.key !== JSON.stringify([points, currents, ensemble]) || saved.candidate ||
      saved.origin !== "open-meteo/icon_global/v1" || points.length > maxCells) throw Error("Ineligible acquisition");
  const original = JSON.parse(saved.primary);
  const primary = primaryBatch(original, points, currents, ensemble, now(), true, true);
  if (now() - original.retrieved > 12000 || !knownCohort(points.length, original.wind) ||
      !knownCohort(points.length, original.waves)) throw Error("Replay pairing window or run unavailable");
  const urls = candidateGustSources(points, 2);
  const request = boundedFetch(fetcher, new Map([[urls.wind, MiB], [urls.waves, MiB]]), signal, () => {});
  const timeout = AbortSignal.timeout(12000);
  const get = async (url: string) => (await request(url, { signal: timeout })).json();
  const [wind, waves] = await Promise.all([get(urls.wind), get(urls.waves)]);
  signal.throwIfAborted();
  const sidecar = { windSource: urls.wind, waveSource: urls.waves, retrieved: now(), wind, waves };
  const input = bind(sidecar, points, primary, now(), true);
  if (!input || !knownCohort(points.length, original.wind, wind) || !knownCohort(points.length, original.waves, waves))
    throw Error("Incompatible replay acquisition");
  return { raw: JSON.stringify({ ...saved, candidate: sidecar }),
    weather: paired(primary.forecasts, input, "cached", true) };
}

/** Internal provider adapter. Only the gated planner entry chooses a transport. */
export function pairedWeather(doc: Document | undefined, deps: WeatherDeps, options?: { cacheKey: string; cacheOnly: boolean; storage: Pick<Storage, "getItem" | "setItem">; departureWindow?: boolean; desktopGusts?: boolean }): WeatherLoader {
  const storageKey = options?.cacheKey ?? cacheKey;
  let memory: string | undefined;
  let generation = 0;
  return async (points, currents, ensemble, signal) => {
    const mine = ++generation;
    function check() {
      signal.throwIfAborted();
      if (mine !== generation) throw new DOMException("Superseded forecast", "AbortError");
    }
    check();
    const offline = options?.cacheOnly || doc?.defaultView?.navigator.onLine === false;
    // Three lanes at each even row, including both ends of a corridor.
    if (!points.length || points.length > 3 * (maxSections + 1)) return unavailable("unsupported");
    for (const p of points) {
      if (!p || !Number.isFinite(p.latitude) || Math.abs(p.latitude) > 90 ||
          !Number.isFinite(p.longitude) || Math.abs(p.longitude) > 180) return unavailable("incompatible");
    }
    points = points.map(({ latitude, longitude }) => ({ latitude, longitude }));
    const desktopGusts = options?.desktopGusts === true;
    const window = options?.departureWindow === true;
    const eligible = points.length >= 2 && (desktopGusts ? !window && points.length <= maxCells : window || points.length <= maxCells);
    const key = JSON.stringify([points, currents, ensemble]);

    function restore(source: "cached" | "retained"): PlannerWeather | undefined {
      try {
        const raw = memory ?? (options?.storage ?? doc?.defaultView?.localStorage)?.getItem(storageKey);
        if (!raw || raw.length > maxStoredChars) return;
        const saved = JSON.parse(raw);
        if (saved.key !== key || saved.origin !== "open-meteo/icon_global/v1" || typeof saved.primary !== "string") return;
        const now = deps.now();
        if (saved.simulated !== undefined || saved.simulatedBench !== undefined) return;
        const decoded = JSON.parse(saved.primary);
        const retrieved = decoded.retrieved;
        if (source === "cached" && Number.isSafeInteger(retrieved) && now - retrieved >= cacheAge)
          return unavailable("expired");
        const primary = primaryBatch(decoded, points, currents, ensemble, now, !!options, desktopGusts);
        if (!eligible || !saved.candidate) return unavailable(eligible ? "missing" : "unsupported", primary.forecasts, source);
        try {
          const input = bind(saved.candidate, points, primary, now, window);
          if (input) return paired(primary.forecasts, input, source, !!options);
        } catch { /* Corrupt gusts must not erase independently valid primary data. */ }
        if (source === "cached") return unavailable("incompatible", primary.forecasts, source);
      } catch { return; }
    }

    if (offline) return ((eligible || options) && restore("cached")) || unavailable("offline");
    const urls = desktopGusts ? candidateGustSources(points, 5) : forecastSources(points, true, 5);
    const candidate = candidateGustSources(points, 2);
    const allowed = new Map([[urls.wind, MiB], [urls.waves, MiB]]);
    if (eligible) {
      allowed.set(candidate.wind, MiB);
      allowed.set(candidate.waves, MiB);
    }
    if (currents) allowed.set(urls.currents, MiB);
    if (ensemble) allowed.set(urls.ensemble, 3 * MiB);
    let problem: string | undefined;
    const request = boundedFetch(deps.fetch, allowed, signal, message => { problem ??= message; });
    let primary: Awaited<ReturnType<typeof deps.download>>;
    try {
      primary = await deps.download(points, request, deps.now, true, currents, ensemble, 5, true, !!options, desktopGusts);
    } catch (error) {
      check();
      const prior = (eligible || options) && restore("retained");
      if (prior) return prior;
      throw error;
    }
    check();
    if (!eligible && !options) return unavailable("unsupported", primary.forecasts);
    let validPrimary = false;
    function fallback(reason: Reason, message: string) {
      const prior = options && validPrimary ? undefined : restore("retained");
      if (options && !prior && validPrimary) {
        try {
          options.storage.setItem(storageKey, JSON.stringify({ key, origin: "open-meteo/icon_global/v1", primary: primary.serialized }));
        } catch { /* Still usable for this calculation. */ }
      }
      const forecasts = options && !validPrimary ? [] : primary.forecasts;
      return { ...(prior ?? unavailable(reason, forecasts)), diagnostic: problem ?? message };
    }
    if (!primary.serialized || primary.serialized.length > maxStoredChars) return fallback("missing", "Incomplete or oversized primary forecast.");
    try {
      const parsed = primaryBatch(JSON.parse(primary.serialized), points, currents, ensemble, deps.now(), !!options, desktopGusts);
      validPrimary = true;
      if (!eligible) return fallback("unsupported", desktopGusts ? "" : "Gust replay supports up to 21 samples. Try a shorter passage.");
      const timeout = AbortSignal.timeout(12000);
      const get = async (url: string) => (await request(url, { signal: timeout })).json();
      const [wind, waves] = await Promise.all([get(candidate.wind), get(candidate.waves)]);
      check();
      const sidecar = { windSource: candidate.wind, waveSource: candidate.waves, retrieved: deps.now(), wind, waves };
      const input = bind(sidecar, points, parsed, deps.now(), window);
      if (!input) return fallback("incompatible", "Wind, wave or gust forecasts do not match.");
      const raw = JSON.stringify({ key, origin: "open-meteo/icon_global/v1", primary: primary.serialized, candidate: sidecar });
      check();
      if (raw.length <= maxStoredChars) {
        memory = raw;
        try { (options?.storage ?? doc?.defaultView?.localStorage)?.setItem(storageKey, raw); } catch { /* Memory remains usable. */ }
      }
      return paired(primary.forecasts, input, "paired", !!options);
    } catch (error) {
      check();
      return fallback("incompatible", diagnostic(error));
    }
  };
}
