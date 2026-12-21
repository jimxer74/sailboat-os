import { trialWeather } from "./voyage-weather-trial";
import { pairedWeather } from "./voyage-gust-provider";
import type { downloadBatch, Forecast, Point } from "./ionian-forecast";
import type { Context, ScenarioRow } from "./voyage-gust-replay";
import type { Route } from "./voyage-planner";

export type GustReport =
  | { kind: "unavailable"; reason: "disabled" | "missing" | "incompatible" | "expired" | "outside-window" | "unsupported" | "offline" }
  | { kind: "forecast"; retrieved: number; lastIntervalEnd: number; midnight: number; rows: ScenarioRow[] };
export type PlannerWeather = {
  /** Safe diagnostic only. Never include request URLs, coordinates or response text. */
  diagnostic?: string;
  expiresAt?: number;
  forecasts: Forecast[];
  source: "primary" | "paired" | "retained" | "cached";
  report(route: Route | undefined, context: Context | undefined, midnight: number, now: number): GustReport;
};

export type WeatherDeps = { download: typeof downloadBatch; fetch: typeof fetch; now: () => number };
export type WeatherLoader = (points: Point[], currents: boolean, ensemble: boolean, signal: AbortSignal) => Promise<PlannerWeather>;

// #16 and explicit owner authorization are required before changing this gate.
const providerApproved = false;

/** Ordinary MapLibre only. No UI, storage or URL can opt into gust acquisition. */
export function createPlannerWeather(doc: Document, deps: WeatherDeps): WeatherLoader {
  if (providerApproved) return pairedWeather(doc, deps);
  return async (points, currents, ensemble, signal) => {
    signal.throwIfAborted();
    if (doc.defaultView?.navigator.onLine === false)
      return { forecasts: [], source: "primary", report: () => ({ kind: "unavailable", reason: "offline" }) };
    const { forecasts } = await deps.download(points, (url, init) => deps.fetch(url, { ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal }), deps.now, true, currents, ensemble, 5, true);
    signal.throwIfAborted();
    return { forecasts, source: "primary", report: () => ({ kind: "unavailable", reason: "disabled" }) };
  };
}

// The UI must supply a single-use gesture from the dedicated trial screen.
// Neither ordinary planning nor a URL, preference or cache entry can select this build.
export const createTrialWeather = import.meta.env?.MODE === "weather-trial" ? trialWeather : undefined;
