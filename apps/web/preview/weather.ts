import { cacheAge, downloadBatch, forecastSources, parseBatch } from "../src/ionian-forecast";
import type { WeatherLoader } from "../src/voyage-planner-weather";

// Public offshore example already qualified in #16. Never release arbitrary owner coordinates.
const samples = [
  [38.3294, 18.8162], [38.3, 18.9], [38.2706, 18.9838],
  [38.3877, 18.8495], [38.3583, 18.9333], [38.329, 19.0172],
  [38.446, 18.8828], [38.4167, 18.9667], [38.3873, 19.0505],
  [38.5044, 18.9162], [38.475, 19], [38.4456, 19.0838],
  [38.5627, 18.9495], [38.5333, 19.0333], [38.504, 19.1172],
  [38.621, 18.9828], [38.5917, 19.0667], [38.5623, 19.1505],
  [38.6794, 19.0162], [38.65, 19.1], [38.6206, 19.1838],
];
const budget = "preview-49-refresh";
const cache = "preview-49-forecast";
const maxSize = 4 * 1024 ** 2;

async function bounded(response: Response, limit: number, signal: AbortSignal) {
  if (!response.ok || response.redirected || !response.body ||
      !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel();
    throw Error("Provider response rejected");
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.length > limit) throw Error("Response too large");
      bytes.set(chunk.value, length);
      length += chunk.value.length;
    }
  } finally { await reader.cancel().catch(() => {}); }
  return new Response(bytes.subarray(0, length));
}

export function previewWeather(env: {
  storage: Storage; locks: LockManager; request: typeof fetch; now: () => number;
  consent: () => boolean; note: (text: string, expiresAt?: number) => void;
}): WeatherLoader {
  return async (points, currents, ensemble, signal) => {
    const refresh = env.consent();
    const empty = (message: string) => {
      env.note(message);
      return { forecasts: [], source: "primary" as const,
        report: () => ({ kind: "unavailable" as const, reason: "disabled" as const }) };
    };
    if (points.length !== samples.length || samples.some(([lat, lon], i) =>
      points[i]?.latitude !== lat || points[i]?.longitude !== lon))
      return empty("Weather is restricted to the public example. No coordinates sent.");
    const fixed = samples.map(([latitude, longitude]) => ({ latitude, longitude }));
    const urls = forecastSources(fixed, true, 5);
    const allowed = new Set([urls.wind, urls.waves]);
    if (currents) allowed.add(urls.currents);
    if (ensemble) allowed.add(urls.ensemble);
    let status = "No matching saved forecast. Allow one download in Weather settings.";
    let raw: string | null = null;
    let fresh = false;
    try {
      signal.throwIfAborted();
      if (refresh) {
        const reserved = await env.locks.request(budget, { signal }, () => {
          if (env.storage.getItem(budget) !== null) return false;
          // 21 cells × (wind + waves + optional currents + 8 ensemble units) ≤ 231.
          const units = String(samples.length * (2 + Number(currents) + (ensemble ? 8 : 0)));
          env.storage.setItem(budget, units);
          return env.storage.getItem(budget) === units;
        });
        if (reserved) {
          const fetchOnce: typeof fetch = async (input, init) => {
            if (typeof input !== "string" || !allowed.delete(input)) throw Error("Unexpected request");
            const stop = AbortSignal.any([signal, init?.signal ?? AbortSignal.timeout(12000)]);
            stop.throwIfAborted();
            const r = await env.request(input, { signal: stop, redirect: "error", credentials: "omit",
              referrerPolicy: "no-referrer", cache: "no-store" });
            return bounded(r, input === urls.ensemble ? 3 * 1024 ** 2 : 1024 ** 2, stop);
          };
          const batch = await downloadBatch(fixed, fetchOnce, env.now, true, currents, ensemble, 5);
          raw = batch.serialized;
          fresh = true;
        } else status = "Download already used. Select the original layers to reuse saved weather.";
      }
      signal.throwIfAborted();
      raw ??= env.storage.getItem(cache);
      if (!raw || raw.length > maxSize) return empty(status);
      const data = JSON.parse(raw);
      if (data.simulated !== undefined || data.simulatedBench !== undefined ||
          !!data.currentSource !== currents || !!data.ensembleSource !== ensemble) return empty(status);
      const forecasts = parseBatch(data, fixed, true, 5);
      const age = env.now() - data.retrieved;
      if (!Number.isFinite(age) || age < 0 || age >= cacheAge) return empty("Saved forecast expired or clock invalid.");
      // Also reject unexpected temporal and spatial displacement in cached responses.
      const midnight = Math.floor(data.retrieved / 86400000) * 86400000;
      for (const layer of [data.wind, data.waves, ...(currents ? [data.currents] : []), ...(ensemble ? [data.ensemble] : [])]) {
        for (const cell of layer) {
          const point = fixed[cell.location_id ?? 0];
          if (!point || 60 * Math.hypot(cell.latitude - point.latitude,
              (cell.longitude - point.longitude) * Math.cos(point.latitude * Math.PI / 180)) > 12 ||
              cell.hourly.time.some((time: number) => time * 1000 < midnight || time * 1000 >= midnight + 5 * 86400000))
            return empty("A forecast cell is outside the matching area or forecast window.");
        }
      }
      if (fresh) env.storage.setItem(cache, raw);
      env.note((fresh ? "Downloaded" : "Saved") + " forecast · retrieved " + new Date(data.retrieved).toISOString() +
        " · model issue time unknown. Coverage varies by layer.", data.retrieved + cacheAge);
      return { forecasts, source: "primary", report: () => ({ kind: "unavailable", reason: "disabled" }) };
    } catch {
      signal.throwIfAborted();
      return empty("Weather unavailable. Check connectivity, storage or provider data. No automatic retry.");
    }
  };
}
