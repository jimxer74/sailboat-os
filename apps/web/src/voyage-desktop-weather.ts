import { Observation, type Activity } from "./voyage-weather-usage";
import { cacheAge, downloadBatch, hour } from "./ionian-forecast";
import { acquisition, desktopKey, limits, lookup, validPoints, type Archive } from "./voyage-weather-cache";
import { addReplayPair, pairedWeather, sampledGusts } from "./voyage-gust-provider";
import type { WeatherLoader } from "./voyage-planner-weather";

const cacheKey = "sailboat-dev-route-pair-v2";

export async function desktopBudget(units: number, cooldown: number, signal?: AbortSignal, id?: string) {
  const response = await fetch("/weather-budget", {
    method: "POST", mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store",
    headers: { "X-Weather-Units": String(units), "X-Weather-Until": String(cooldown), ...(id ? { "X-Weather-Id": id } : {}) },
    signal: AbortSignal.any([AbortSignal.timeout(3000), ...(signal ? [signal] : [])]),
  });
  if (response.status === 204) return "";
  if (response.status === 429) return (await response.text()) || "Weather limit reached.";
  throw Error("Weather budget unavailable");
}

type DesktopEnv = {
  record?: (event: Activity) => Promise<void>;
  /** Receipt chosen by the caller, so a repeated request finds its own reservation. */
  activityId?: string;
  experimentalGusts?: boolean;
  archive?: Archive;
  selection?: () => string | undefined;
  fresh?: () => boolean;
  supplement?: () => string | undefined;
  comparison?: boolean;
  storage: Pick<Storage, "getItem" | "setItem">; budget: typeof desktopBudget; request: typeof fetch; now: () => number;
  waitForQuota?: (until: number, signal: AbortSignal) => Promise<boolean>;
  consent: () => boolean; note: (text: string, expiresAt?: number) => void;
};

export function desktopWeather(env: DesktopEnv): WeatherLoader {
  return async (...args) => {
    const observation = env.record ? new Observation(env.activityId) : undefined;
    try {
      return await loadDesktop(env, observation)(...args);
    } finally {
      if (observation && env.record) observation.finish(env.record, args[3].aborted);
    }
  };
}

function loadDesktop(env: DesktopEnv, observation?: Observation): WeatherLoader {
  return async (points, currents, ensemble, signal, departureWindow = false) => {
    signal.throwIfAborted();
    const refresh = env.consent();
    const empty = (message: string) => {
      env.note(message);
      return { forecasts: [], diagnostic: message, source: "primary" as const,
        report: () => ({ kind: "unavailable" as const, reason: "missing" as const }) };
    };
    if (!validPoints(points))
      return empty("Invalid route samples. No coordinates sent.");
    const samples = points.map(({latitude,longitude}) => ({latitude,longitude}));
    // #16 measured cost per sample: wind + waves, optional currents, 40-member ensemble,
    // Five-day gusts ride in the existing wind request. Reserve two additional
    // calls only for separate short-horizon replay or the legacy gust pair.
    const desktopGusts = env.experimentalGusts === true;
    const { replay, units: fullCost, ensemble: includeEnsemble, omitted: omitEnsemble } =
      acquisition(samples.length, currents, ensemble, departureWindow, desktopGusts);
    const archive = desktopGusts ? env.archive : undefined;
    const pair = !env.comparison && refresh ? env.supplement?.() : undefined;
    const units = pair ? samples.length * 2 : fullCost;
    const fresh = refresh && (pair || env.comparison || env.fresh?.());
    if (observation) {
      observation.plan = { kind: pair ? "pair" : env.comparison ? "refresh" : departureWindow ? "window" : "exact",
        points: samples.length, currents, ensemble: includeEnsemble, replay };
      if (!refresh) observation.outcome = "miss";
    }
    const selected = pair || (!refresh ? env.selection?.() : undefined);
    const cached = archive && !env.comparison
      ? await lookup(archive, env.storage, samples, currents, includeEnsemble, departureWindow, env.now(), signal, selected)
      : undefined;
    signal.throwIfAborted();
    const reuse = cached?.weather && !fresh;
    if (cached && !refresh && !reuse)
      return empty(cached.reason + ". No download requested." + (cached.unavailable ? " Storage unavailable." : ""));
    let staged: string | undefined;
    const storage = archive ? { getItem: () => null, setItem(_key: string, value: string) { staged = value; } } : env.storage;
    let reason = "";
    async function reserve() {
      try {
        const denial = await env.budget(units, 0, signal, observation?.id);
        if (observation) observation.outcome = denial ? "denied" : "failed";
        return denial;
      } catch {
        signal.throwIfAborted();
        return "Cannot verify weather quota. Check the local service and clock.";
      }
    }
    if (pair && (!cached?.pairBase || !cached.hit?.pairUntil || env.now() > cached.hit.pairUntil))
      return empty("Missing pair no longer eligible. No download requested.");
    if (refresh && !reuse) reason = await reserve();
    signal.throwIfAborted();
    const request: typeof fetch = async (url, init) => {
      const response = observation ? await observation.send(env.request, url, init) : await env.request(url, init);
      if (response.status === 429) {
        const retry = response.headers.get("retry-after");
        const now = env.now();
        const until = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? "");
        await env.budget(0, Math.max(now + hour, Number.isSafeInteger(until) ? until : 0));
      }
      return response;
    };
    const load = (cacheOnly: boolean) => pairedWeather(undefined,
      { download: downloadBatch, fetch: request, now: env.now },
      { storage, cacheOnly, cacheKey: desktopGusts ? desktopKey : cacheKey,
        departureWindow, desktopGusts })(samples, currents, includeEnsemble, signal);
    try {
      let result;
      if (pair) {
        if (reason) return empty(reason);
        const base = cached!.pairBase!;
        const added = await addReplayPair(base, samples, currents, includeEnsemble, env.now, request, signal);
        result = added.weather;
        result.acquisitionId = pair;
        try { await archive!.supplement!(pair, base, added.raw); }
        catch { reason = "Additional replay pair not saved. Prior forecast unchanged."; }
        signal.throwIfAborted();
      } else result = reuse ? cached!.weather! : await load(!refresh || !!reason);
      if (reuse && cached?.hit) {
        reason = cached.hit.message;
        if (cached.hit.id !== "legacy") void archive!.touch(cached.hit.id, env.now()).catch(() => {});
      }
      signal.throwIfAborted();
      // Only a short local reservation delay can queue the first download.
      // Prefer a fresh match immediately. Never retry a provider response.
      const localLimit = /^Weather limit reached\. Try again after (\S+)\.$/.exec(reason);
      const until = localLimit ? Date.parse(localLimit[1]) : NaN;
      const delay = until - env.now();
      if (!result.forecasts.length && env.waitForQuota && delay > 0 && delay <= 86000) {
        const ready = await env.waitForQuota(until, signal);
        signal.throwIfAborted();
        if (!ready && observation) observation.outcome = "cancelled";
        if (!ready) return empty("Weather download cancelled. Return to this page and choose Download weather.");
        reason = await reserve();
        signal.throwIfAborted();
        if (!reason) result = await load(false);
      }
      signal.throwIfAborted();
      const retrieved = result.forecasts[0]?.retrieved;
      if (!retrieved) return empty(reason || result.diagnostic ||
        (!refresh ? "No fresh saved forecast matches this route and weather selection. Download weather below or go back and turn off weather routing for a timing estimate."
          : "No usable forecast. Check connectivity and provider availability."));
      if (env.now() < retrieved || env.now() - retrieved >= cacheAge)
        return empty("Forecast expired or clock changed. Calculate again.");
      if (archive && !reuse && !pair) {
        if (staged && staged.length <= limits.entry) {
          const record = { raw: staged, id: crypto.randomUUID(), retrieved, used: env.now() };
          result.acquisitionId = record.id;
          const retain = async () => {
            try { await archive.add(record); }
            catch {
              result.acquisitionId = undefined;
              if (env.comparison) throw Error("Revision storage unavailable");
            }
          };
          if (env.comparison) result.retainRevision = retain;
          else {
            await retain();
            signal.throwIfAborted();
            if (!result.acquisitionId) reason = "Weather not saved. Check browser storage.";
          }
        } else reason = "Weather not saved. Acquisition incomplete or too large.";
      }
      if (observation) observation.outcome = pair ? "download" : result.source === "retained" ? "retained" :
        reuse || result.source === "cached" ? "cache" : "download";
      const source = result.source === "retained" ? "Refresh incomplete. Using saved" :
        result.source === "cached" ? "Saved" : "Downloaded";
      env.note([reason, omitEnsemble ? "Wind ensemble skipped to fit the provider limit." : "", source + " forecast · retrieved " + new Date(retrieved).toISOString() +
        " · model issue time unknown. Coverage varies by layer.", result.diagnostic].filter(Boolean).join(" "),
        retrieved + cacheAge);
      if (desktopGusts) {
        const start = Math.floor(retrieved / (24 * hour)) * 24 * hour;
        return { ...result,
          // Reassessment bypasses lookup. Only history can retain an accepted revision.
          refreshForReview: reuse && cached?.hit?.projected ? undefined : nextSignal => desktopWeather({
            ...env, comparison: true, storage: { getItem: () => null, setItem() {} }, note() {}, waitForQuota: undefined,
          })(samples, currents, false, AbortSignal.any([signal, nextSignal]), true),
          windowGusts: reuse && cached?.hit?.projected ? () => ({ coverage: "Unknown · original gust URL differs" }) : sampledGusts({ batch: result.forecasts, start, retrieved, gustTime: retrieved }, 5),
        };
      }
      if (departureWindow && !result.windowGusts) {
        return { ...result, windowGusts: () => ({ coverage: "No matching gust data" }) };
      }
      return result;
    } catch {
      signal.throwIfAborted();
      return empty("Weather unavailable. No automatic retry.");
    }
  };
}
