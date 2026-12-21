import { cacheAge, downloadBatch, hour } from "./ionian-forecast";
import { maxSections } from "./voyage-detour";
import { pairedWeather } from "./voyage-gust-provider";
import type { WeatherLoader } from "./voyage-planner-weather";

const throttle = "sailboat-dev-weather-retry";
const budget = "sailboat-dev-weather-usage-v2";
const cacheKey = "sailboat-dev-route-pair-v2";
const day = 24 * hour;
const windows = [[60000, 600], [hour, 5000], [day, 10000], [31 * day, 300000]];
type Usage = { at: number; units: number };

function reserve(storage: Storage, now: number, units: number) {
  if (units >= 600) return "Too many samples for one minute. Disable ensemble or shorten this passage.";
  const blockedUntil = Number(storage.getItem(throttle) ?? 0);
  if (!Number.isSafeInteger(blockedUntil)) throw Error("Invalid retry time");
  if (now < blockedUntil) return "Provider rate limit reached. Try after " + new Date(blockedUntil).toISOString() + ".";
  const raw = storage.getItem(budget);
  if (!Number.isSafeInteger(now) || (raw && raw.length > 2000000)) throw Error("Invalid budget");
  const history: Usage[] = JSON.parse(raw ?? "[]");
  if (!Array.isArray(history) || history.some(row => !Number.isSafeInteger(row.at) ||
      row.at > now || !Number.isSafeInteger(row.units) || row.units <= 0))
    throw Error("Budget or system time invalid");
  const active = history.filter(r => now - r.at < 31 * day + 25000).sort((a,b) => a.at - b.at);
  let retry = now;
  for (const [period, limit] of windows) {
    // Primary and gust batches can start up to two 12-second timeouts apart.
    const span = period + 25000;
    let used = units;
    for (let i = active.length - 1; i >= 0 && now - active[i].at < span; i--) {
      used += active[i].units;
      if (used >= limit) {
        retry = Math.max(retry, active[i].at + span);
        break;
      }
    }
  }
  if (retry > now) return "Weather limit reached. Try again after " + new Date(retry).toISOString() + ".";
  // Debit before transport, even on cancellation or failure. No automatic retries.
  active.push({ at: now, units });
  storage.setItem(budget, JSON.stringify(active));
  return "";
}

export function desktopWeather(env: {
  storage: Storage; locks: LockManager; request: typeof fetch; now: () => number;
  consent: () => boolean; note: (text: string, expiresAt?: number) => void;
}): WeatherLoader {
  return async (points, currents, ensemble, signal) => {
    signal.throwIfAborted();
    const refresh = env.consent();
    const empty = (message: string) => {
      env.note(message);
      return { forecasts: [], source: "primary" as const,
        report: () => ({ kind: "unavailable" as const, reason: "missing" as const }) };
    };
    if (points.length < 2 || points.length > 3 * (maxSections + 1) ||
        points.some(p => !Number.isFinite(p.latitude) || Math.abs(p.latitude) > 90 ||
          !Number.isFinite(p.longitude) || Math.abs(p.longitude) > 180))
      return empty("Invalid route samples. No coordinates sent.");
    const samples = points.map(({latitude,longitude}) => ({latitude,longitude}));
    // #16 measured cost per sample: wind + waves, optional currents, 40-member ensemble,
    // and two short-horizon requests only where gust replay is supported.
    const units = samples.length * (2 + Number(currents) + (ensemble ? 8 : 0) + (samples.length <= 21 ? 2 : 0));
    let reason = "";
    if (refresh) {
      try {
        reason = await env.locks.request(budget, { signal }, () => reserve(env.storage, env.now(), units));
      } catch {
        signal.throwIfAborted();
        reason = "Cannot verify weather quota. Check browser storage and clock.";
      }
    }
    const cacheOnly = !refresh || !!reason;
    const request: typeof fetch = async (url, init) => {
      const response = await env.request(url, init);
      if (response.status === 429) {
        const retry = response.headers.get("retry-after");
        const now = env.now();
        const until = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? "");
        const stop = Math.max(now + hour, Number.isFinite(until) ? until : 0, Number(env.storage.getItem(throttle)));
        env.storage.setItem(throttle, String(stop));
      }
      return response;
    };
    const load = pairedWeather(undefined, { download: downloadBatch, fetch: request, now: env.now },
      { storage: env.storage, cacheOnly, cacheKey });
    try {
      const result = await load(samples, currents, ensemble, signal);
      signal.throwIfAborted();
      const retrieved = result.forecasts[0]?.retrieved;
      if (!retrieved) return empty(reason || result.diagnostic ||
        (cacheOnly ? "No fresh saved weather for this route and layer selection. Choose Download weather."
          : "No usable forecast. Check connectivity and provider availability."));
      const source = result.source === "retained" ? "Refresh incomplete. Using saved" :
        result.source === "cached" ? "Saved" : "Downloaded";
      env.note([reason, source + " forecast · retrieved " + new Date(retrieved).toISOString() +
        " · model issue time unknown. Coverage varies by layer.", result.diagnostic].filter(Boolean).join(" "),
        retrieved + cacheAge);
      return result;
    } catch {
      signal.throwIfAborted();
      return empty("Weather unavailable. No automatic retry.");
    }
  };
}
