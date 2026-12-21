import { pairedWeather } from "./voyage-gust-provider";
import type { PlannerWeather, WeatherDeps, WeatherLoader } from "./voyage-planner-weather";

// #16. Only the dedicated acceptance build may wire this into an explicit user action.
// Pin the public corridor, including flank samples, before releasing any coordinates.
const publicSamples = [
  [38.3294, 18.8162], [38.3, 18.9], [38.2706, 18.9838],
  [38.3877, 18.8495], [38.3583, 18.9333], [38.329, 19.0172],
  [38.446, 18.8828], [38.4167, 18.9667], [38.3873, 19.0505],
  [38.5044, 18.9162], [38.475, 19], [38.4456, 19.0838],
  [38.5627, 18.9495], [38.5333, 19.0333], [38.504, 19.1172],
  [38.621, 18.9828], [38.5917, 19.0667], [38.5623, 19.1505],
  [38.6794, 19.0162], [38.65, 19.1], [38.6206, 19.1838],
];
const reservation = "sailboat-16-public-trial-v1";
const cacheKey = reservation + "-pair";

function blocked(diagnostic: string): PlannerWeather {
  return { forecasts: [], source: "primary", diagnostic,
    report: () => ({ kind: "unavailable", reason: "disabled" }) };
}

/** Consume the explicit refresh gesture once. All subsequent calculations use only the trial cache. */
export function trialWeather(doc: Document, deps: WeatherDeps, consumeRefresh: () => boolean): WeatherLoader {
  const cached = pairedWeather(doc, deps, { cacheKey, cacheOnly: true });
  const live = pairedWeather(doc, deps, { cacheKey, cacheOnly: false });
  return async (points, currents, ensemble, signal) => {
    signal.throwIfAborted();
    const refresh = consumeRefresh();
    const samples = Array.from(points, p => ({ latitude: p.latitude, longitude: p.longitude }));
    if (samples.length !== publicSamples.length || samples.some((p, i) =>
      p.latitude !== publicSamples[i][0] || p.longitude !== publicSamples[i][1]))
      return blocked("Trial restricted to the approved public passage.");
    const win = doc.defaultView;
    if (!refresh || !win?.navigator.onLine) return cached(samples, currents, ensemble, signal);
    // Observed per-location costs: four wind/wave calls, one current and eight ensemble units.
    const units = samples.length * (4 + Number(currents) + (ensemble ? 8 : 0));
    if (!Number.isSafeInteger(units) || units > 273 || !win.navigator.locks)
      return blocked("Trial budget or browser locking unavailable.");
    let reserved: boolean;
    try {
      reserved = await win.navigator.locks.request(reservation, { signal }, () => {
        signal.throwIfAborted();
        const storage = win.localStorage;
        if (storage.getItem(reservation) !== null) return false;
        // Reserve before transport, including failures and cancellations. Never auto-reset or retry.
        storage.setItem(reservation, String(units));
        return storage.getItem(reservation) === String(units);
      });
    } catch {
      signal.throwIfAborted();
      return blocked("Cannot reserve the trial request budget.");
    }
    signal.throwIfAborted();
    if (reserved) return live(samples, currents, ensemble, signal);
    const previous = await cached(samples, currents, ensemble, signal);
    return { ...previous, diagnostic: "Trial refresh already used. No new request sent." };
  };
}
