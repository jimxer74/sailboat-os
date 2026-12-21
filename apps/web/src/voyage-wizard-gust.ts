import { cacheAge, downloadBatch, parseBatch, type Forecast, type Point } from "./ionian-forecast";
import { benchGustInput, gustAdvisory, matchGustInput, type VoyageBench } from "./voyage-gust-advisory";
import type { Context } from "./voyage-gust-replay";
import type { Route } from "./voyage-planner";

export type MapLibreBench = VoyageBench & { offline: () => boolean };
export const benchKey = "sailboat-maplibre-simulated-pair-v1";
export type BenchSnapshot = { forecasts: Forecast[]; input: ReturnType<typeof matchGustInput>; note: string };

// The injected bench is the only caller. Never select this path from storage or a URL.
export function benchWeather(doc: Document, bench: MapLibreBench) {
  let memory: string | undefined;
  return async (points: Point[], currents: boolean, ensemble: boolean, signal: AbortSignal): Promise<BenchSnapshot> => {
    signal.throwIfAborted();
    const key = JSON.stringify([points, currents, ensemble]);
    function restore(note: string): BenchSnapshot | undefined {
      try {
        const raw = memory ?? doc.defaultView?.localStorage.getItem(benchKey);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved.key !== key || saved.simulated !== true) return;
        const { primary, gust } = saved;
        if ((primary.currentSource !== undefined) !== currents || (primary.ensembleSource !== undefined) !== ensemble) return;
        const forecasts = parseBatch(primary, points, true, 5);
        const now = bench.now();
        const age = now - forecasts[0].retrieved;
        if (!Number.isFinite(age) || age < 0 || age >= cacheAge) return;
        const input = matchGustInput(gust, points, forecasts, primary.wind, now);
        return { forecasts, input, note: input ? note : "Saved wind and waves only." };
      } catch { return; }
    }

    if (bench.offline()) {
      const saved = restore("Offline · saved paired forecast.");
      if (saved) return saved;
      throw new Error("No matching fresh bench forecast");
    }

    if (typeof bench.request !== "function" || bench.request === globalThis.fetch)
      throw new Error("An isolated synthetic transport is required");
    const { forecasts, serialized } = await downloadBatch(points, bench.request, bench.now, true, currents, ensemble, 5, true);
    signal.throwIfAborted();
    const primary = serialized ? JSON.parse(serialized) : undefined;
    const gust = primary ? await benchGustInput(points, bench) : undefined;
    signal.throwIfAborted();
    const input = primary ? matchGustInput(gust, points, forecasts, primary.wind, bench.now()) : undefined;
    if (!input) {
      const prior = restore("Refresh incomplete · using previous paired forecast.");
      if (prior?.input) return prior;
      return { forecasts, input: undefined, note: "No matching gust data." };
    }
    memory = JSON.stringify({ key, simulated: true, primary, gust });
    try { doc.defaultView!.localStorage.setItem(benchKey, memory); }
    catch { return { forecasts, input, note: "Available only in this tab." }; }
    return { forecasts, input, note: "" };
  };
}

export function selectedGusts(route: Route | undefined, context: Context | undefined, midnight: number,
    snapshot: BenchSnapshot | undefined, now: number) {
  if (!route || !context?.grid || !Number.isFinite(midnight))
    return '<p class="gust-advisory">Gusts unavailable · No matching route replay context.</p>';
  return gustAdvisory(route, context, midnight, snapshot?.input, now, true);
}
