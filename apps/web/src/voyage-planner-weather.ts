import { pairedWeather } from "./voyage-gust-provider";
import type { downloadBatch, Forecast, Point } from "./ionian-forecast";
import type { Context, ScenarioRow } from "./voyage-gust-replay";
import type { Route } from "./voyage-planner";

export type GustReport =
  | { kind: "unavailable"; reason: "disabled" | "missing" | "incompatible" | "expired" | "outside-window" | "unsupported" | "offline" }
  | { kind: "forecast"; retrieved: number; lastIntervalEnd: number; midnight: number; rows: ScenarioRow[] };
export type PlannerWeather = {
  /** Immutable desktop acquisition, shared by the planner, animation and history. */
  acquisitionId?: string;
  retainRevision?: () => Promise<void>;
  /** Full desktop only. Reuse the exact request on an explicit refresh, without planning. */
  refreshForReview?: (signal: AbortSignal) => Promise<PlannerWeather>;
  windowGusts?: (route: Route, locate: NonNullable<Context["grid"]>["position"], midnight: number, now: number) => WindowGusts;
  expiresAt?: number;
  diagnostic?: string;
  forecasts: Forecast[];
  source: "primary" | "paired" | "retained" | "cached";
  report(route: Route | undefined, context: Context | undefined, midnight: number, now: number): GustReport;
};

export type WeatherDeps = { download: typeof downloadBatch; fetch: typeof fetch; now: () => number };
export type WindowGusts = {
  days?: 2 | 5;
  legs?: ({ kn: number; endUtc: string } | undefined)[];
  peakKn?: number;
  /** Highest sample per preceding-hour interval end (epoch ms), for capability margins. */
  hours?: { end: number; kn: number }[];
  coverage: string;
  lastIntervalEnd?: number;
  retrieved?: number;
};
export type WeatherLoader = (points: Point[], currents: boolean, ensemble: boolean, signal: AbortSignal, departureWindow?: boolean) => Promise<PlannerWeather>;

// #16 and explicit owner authorization are required before changing this gate.
const providerApproved = false;

/** Ordinary MapLibre only. No UI, storage or URL can opt into gust acquisition. */
export function createPlannerWeather(doc: Document, deps: WeatherDeps): WeatherLoader {
  if (providerApproved) return pairedWeather(doc, deps);
  return async (points, currents, ensemble, signal) => {
    signal.throwIfAborted();
    if (doc.defaultView?.navigator.onLine === false)
      return { forecasts: [], source: "primary", report: () => ({ kind: "unavailable", reason: "offline" }) };
    const { forecasts } = await deps.download(points, deps.fetch, deps.now, true, currents, ensemble, 5, true);
    signal.throwIfAborted();
    return { forecasts, source: "primary", report: () => ({ kind: "unavailable", reason: "disabled" }) };
  };
}
