import { cacheAge, downloadBatch, hour } from "./ionian-forecast";
import { maxSections } from "./voyage-detour";
import { pairedWeather, sampledGusts } from "./voyage-gust-provider";
import type { WeatherLoader } from "./voyage-planner-weather";

const cacheKey = "sailboat-dev-route-pair-v2";

export async function desktopBudget(units: number, cooldown: number, signal?: AbortSignal) {
  const response = await fetch("/weather-budget", {
    method: "POST", mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store",
    headers: { "X-Weather-Units": String(units), "X-Weather-Until": String(cooldown) },
    signal: AbortSignal.any([AbortSignal.timeout(3000), ...(signal ? [signal] : [])]),
  });
  if (response.status === 204) return "";
  if (response.status === 429) return (await response.text()) || "Weather limit reached.";
  throw Error("Weather budget unavailable");
}

export function desktopWeather(env: {
  experimentalGusts?: boolean;
  storage: Pick<Storage, "getItem" | "setItem">; budget: typeof desktopBudget; request: typeof fetch; now: () => number;
  waitForQuota?: (until: number, signal: AbortSignal) => Promise<boolean>;
  consent: () => boolean; note: (text: string, expiresAt?: number) => void;
}): WeatherLoader {
  return async (points, currents, ensemble, signal, departureWindow = false) => {
    signal.throwIfAborted();
    const refresh = env.consent();
    const empty = (message: string) => {
      env.note(message);
      return { forecasts: [], diagnostic: message, source: "primary" as const,
        report: () => ({ kind: "unavailable" as const, reason: "missing" as const }) };
    };
    if (points.length < 2 || points.length > 3 * (maxSections + 1) ||
        points.some(p => !Number.isFinite(p.latitude) || Math.abs(p.latitude) > 90 ||
          !Number.isFinite(p.longitude) || Math.abs(p.longitude) > 180))
      return empty("Invalid route samples. No coordinates sent.");
    const samples = points.map(({latitude,longitude}) => ({latitude,longitude}));
    // #16 measured cost per sample: wind + waves, optional currents, 40-member ensemble,
    // Five-day gusts ride in the existing wind request. Reserve two additional
    // calls only for separate short-horizon replay or the legacy gust pair.
    const desktopGusts = env.experimentalGusts === true;
    const replayPair = desktopGusts ? !departureWindow && samples.length <= 21 : departureWindow || samples.length <= 21;
    const baseUnits = samples.length * (2 + Number(currents) + (replayPair ? 2 : 0));
    // Fit a single passage without splitting the provider request.
    const omitEnsemble = ensemble && baseUnits + samples.length * 8 >= 600;
    const includeEnsemble = ensemble && !omitEnsemble;
    const units = baseUnits + (includeEnsemble ? samples.length * 8 : 0);
    let reason = "";
    async function reserve() {
      try {
        return await env.budget(units, 0, signal);
      } catch {
        signal.throwIfAborted();
        return "Cannot verify weather quota. Check the local service and clock.";
      }
    }
    if (refresh) reason = await reserve();
    signal.throwIfAborted();
    const request: typeof fetch = async (url, init) => {
      const response = await env.request(url, init);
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
      { storage: env.storage, cacheOnly, cacheKey: desktopGusts ? "sailboat-dev-route-gusts-v3" : cacheKey,
        departureWindow, desktopGusts })(samples, currents, includeEnsemble, signal);
    try {
      let result = await load(!refresh || !!reason);
      signal.throwIfAborted();
      // Only a short local reservation delay can queue the first download.
      // Prefer a fresh match immediately. Never retry a provider response.
      const localLimit = /^Weather limit reached\. Try again after (\S+)\.$/.exec(reason);
      const until = localLimit ? Date.parse(localLimit[1]) : NaN;
      const delay = until - env.now();
      if (!result.forecasts.length && env.waitForQuota && delay > 0 && delay <= 86000) {
        const ready = await env.waitForQuota(until, signal);
        signal.throwIfAborted();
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
      const source = result.source === "retained" ? "Refresh incomplete. Using saved" :
        result.source === "cached" ? "Saved" : "Downloaded";
      env.note([reason, omitEnsemble ? "Wind ensemble skipped to fit the provider limit." : "", source + " forecast · retrieved " + new Date(retrieved).toISOString() +
        " · model issue time unknown. Coverage varies by layer.", result.diagnostic].filter(Boolean).join(" "),
        retrieved + cacheAge);
      if (desktopGusts) {
        const start = Math.floor(retrieved / (24 * hour)) * 24 * hour;
        return { ...result,
          // Comparison-only download. No saved-plan reads/writes, ensemble or separate two-day replay pair.
          refreshForReview: nextSignal => desktopWeather({
            ...env, storage: { getItem: () => null, setItem() {} }, note() {}, waitForQuota: undefined,
          })(samples, currents, false, AbortSignal.any([signal, nextSignal]), true),
          windowGusts: sampledGusts({ batch: result.forecasts, start, retrieved, gustTime: retrieved }, 5),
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
