import { hour, type Forecast } from "../../ionian-forecast";
import { assessRouteGustExposure, gustProcessingLimits, type GustExposure } from "../../voyage-gust-exposure";
import { position, type Route } from "../../voyage-planner";
import { replayRouteWithTrace, type CompletedLegTrace } from "../../voyage-robustness";
import { samplingPoints } from "../../voyage-weather";
import { buildTwoDayFixture, fixtureDays, fixtureSlots, perturbGustBatch } from "./fixture";

type Locate = typeof position & { levels?: number };

type Context = Parameters<typeof replayRouteWithTrace>[1];
type Scenario = {
  id: string;
  label: string;
  wind?: number;
  waves?: number;
  earlier?: number;
  gust?: number;
};

export const mvp003bLimits = {
  maxScenarios: 6,
  maxHorizonHours: 48,
  maxLegs: 64,
  maxReplayFieldCalls: 4096,
  maxGustAssessments: 12,
  parent: gustProcessingLimits,
} as const;

export const scenarios = [
  { id: "baseline", label: "Baseline" },
  { id: "sustained", label: "Sustained wind +10 kn", wind: 10 },
  { id: "gust", label: "Gust +10 kn", gust: 10 },
  { id: "combined", label: "Sustained +10 kn and gust +10 kn", wind: 10, gust: 10 },
  { id: "waves", label: "Wave height Hs +1 m", waves: 1 },
  { id: "earlier", label: "Weather 3 h earlier", earlier: 3 },
] as const satisfies readonly Scenario[];

export type GustWindow = {
  basis: "original-schedule" | "retimed";
  status: GustExposure["status"] | "failed" | "unknown";
  peakKn?: number;
  covered: number;
  required: number;
  sampledCells: number[];
  complete: boolean;
};

export type ScenarioRow = {
  scenario: Scenario;
  status: "met" | "unknown" | "failed";
  arrival?: number;
  peakSustainedKn?: number;
  peakHsM?: number;
  originalGust: GustWindow;
  retimedGust: GustWindow;
  completedLegs?: CompletedLegTrace[];
  firstFailure?: { reason: string; leg: number; start: number };
  limitation: string;
};

const limitation = "Independent sensitivity assumption, not a likelihood or coherent meteorological event. Sampled-cell/time-envelope maximum only. Coverage between samples, exact gust-event timing and complete spatial occupancy are unknown. Two-day candidate support is not a native-hourly guarantee. Five-day gust output remains research/fixture only.";

function validHour(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= mvp003bLimits.maxHorizonHours;
}

function reject(message: string): never {
  throw new RangeError(message);
}

function prevalidate(route: Route, batch: Forecast[], midnight: number, scenarioCount: number) {
  if (!route || !Array.isArray(route.legs) || route.legs.length < 1 || route.legs.length > mvp003bLimits.maxLegs)
    reject("Route exceeds the MVP-003B leg budget");
  if (!Array.isArray(batch) || batch.length < 2 || batch.length > gustProcessingLimits.maxBatch)
    reject("Forecast batch exceeds the bounded cell budget");
  if (!Number.isSafeInteger(midnight) || midnight % (24 * hour)) reject("Fixture midnight is invalid");
  if (scenarioCount > mvp003bLimits.maxScenarios) reject("Scenario count exceeds the bounded budget");
  if (!validHour(route.departure) || !validHour(route.arrival) || route.arrival <= route.departure)
    reject("Route exceeds the 48-hour fixture horizon");
  let previous = route.departure;
  for (const leg of route.legs) {
    if (!leg || !validHour(leg.start) || !validHour(leg.end) || Math.abs(leg.start - previous) > 1e-9 ||
        leg.end < leg.start || !leg.endPoint || !Number.isFinite(leg.endPoint.row) || !Number.isFinite(leg.endPoint.lane))
      reject("Route leg structure or timing is invalid");
    previous = leg.end;
  }
  if (Math.abs(previous - route.arrival) > 1e-9) reject("Route arrival does not match the final leg");
  for (const forecast of batch) {
    if (!forecast?.gust || forecast.gust.values.size > fixtureSlots || forecast.wind.values.size > fixtureSlots)
      reject("Fixture series exceeds the two-day slot budget");
  }
}

function windowFrom(exposure: GustExposure, basis: GustWindow["basis"], complete: boolean): GustWindow {
  return {
    basis, status: complete ? exposure.status : "unknown", peakKn: complete ? exposure.peakKn : undefined,
    covered: exposure.covered, required: exposure.required, sampledCells: exposure.sampledCells, complete,
  };
}

function unknownWindow(basis: GustWindow["basis"]): GustWindow {
  return { basis, status: "unknown", covered: 0, required: 0, sampledCells: [], complete: false };
}

function shiftRoute(route: Route, hours: number): Route {
  if (!hours) return route;
  return {
    ...route, departure: route.departure + hours, arrival: route.arrival + hours,
    legs: route.legs.map(leg => ({ ...leg, start: leg.start + hours, end: leg.end + hours })),
  };
}

function routeFromTrace(original: Route, legs: CompletedLegTrace[], arrival: number): Route {
  return {
    ...original, arrival, departure: original.departure,
    legs: legs.map((leg, index) => ({
      ...(original.legs[index] ?? original.legs[original.legs.length - 1]),
      start: leg.start, end: leg.end, endPoint: leg.endPoint, propulsion: leg.propulsion,
    })),
  };
}

function assess(route: Route, batch: Forecast[], midnight: number, earlier: number, complete: boolean,
    basis: GustWindow["basis"], locate: Locate): GustWindow {
  const exposure = assessRouteGustExposure(shiftRoute(route, earlier), batch, midnight, locate);
  if (exposure.status === "invalid") return { ...unknownWindow(basis), status: "failed" };
  return windowFrom(exposure, basis, complete);
}

/** Fixture-only retimed resilience matrix. No UI hookup and no live provider requests. */
export function runRetimedResilience(route: Route, context: Context, batch?: Forecast[], midnight?: number,
    locate: Locate = context.grid?.position ?? position, maxReplayFieldCalls = mvp003bLimits.maxReplayFieldCalls) {
  const points = samplingPoints(locate);
  const fixture = batch && midnight !== undefined ? { forecasts: batch, midnightUtcMs: midnight } : buildTwoDayFixture(points);
  prevalidate(route, fixture.forecasts, fixture.midnightUtcMs, scenarios.length);
  if (!Number.isSafeInteger(maxReplayFieldCalls) || maxReplayFieldCalls < 1 ||
      maxReplayFieldCalls > mvp003bLimits.maxReplayFieldCalls)
    reject("Replay field-evaluation budget is invalid");

  let fieldCalls = 0;
  let gustAssessments = 0;
  const boundedContext: Context = { ...context, field(row, lane, time) {
    if (++fieldCalls > maxReplayFieldCalls) reject("Replay field-evaluation budget exceeded");
    return context.field(row, lane, time);
  } };

  const originalBatch = fixture.forecasts;
  const rows: ScenarioRow[] = scenarios.map(scenario => {
    const replay = replayRouteWithTrace(route, boundedContext, scenario, mvp003bLimits.maxLegs);
    const gustBatch = perturbGustBatch(originalBatch, "gust" in scenario ? scenario.gust ?? 0 : 0);
    const earlier = "earlier" in scenario ? scenario.earlier ?? 0 : 0;
    if (++gustAssessments > mvp003bLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
    const originalGust = assess(route, gustBatch, fixture.midnightUtcMs, earlier, true, "original-schedule", locate);
    const complete = replay.status === "met" && Array.isArray(replay.completedLegs) &&
      replay.completedLegs.length === route.legs.length;
    let retimedGust = unknownWindow("retimed");
    if (complete) {
      if (++gustAssessments > mvp003bLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
      const retimed = routeFromTrace(route, replay.completedLegs, replay.arrival);
      retimedGust = assess(retimed, gustBatch, fixture.midnightUtcMs, earlier, true, "retimed", locate);
    } else if (replay.completedLegs?.length) {
      if (++gustAssessments > mvp003bLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
      const partial = routeFromTrace(route, replay.completedLegs, replay.completedLegs.at(-1)!.end);
      const sampled = assess(partial, gustBatch, fixture.midnightUtcMs, earlier, false, "retimed", locate);
      retimedGust = { ...sampled, status: replay.status === "failed" ? "failed" : "unknown", peakKn: undefined, complete: false };
    } else {
      retimedGust = { ...unknownWindow("retimed"), status: replay.status === "failed" ? "failed" : "unknown" };
    }
    const row: ScenarioRow = {
      scenario: { ...scenario }, status: replay.status, originalGust, retimedGust,
      completedLegs: replay.completedLegs, limitation,
    };
    if (replay.status !== "met") {
      row.firstFailure = { reason: replay.reason, leg: replay.segment, start: replay.start };
      return row;
    }
    row.arrival = replay.arrival;
    row.peakSustainedKn = replay.peakWind;
    row.peakHsM = replay.peakWave;
    return row;
  });

  return { rows, fieldCalls, gustAssessments, fixtureDays, limits: mvp003bLimits };
}

export function comparisonTable(rows: ScenarioRow[]) {
  const format = (value?: number) => value === undefined ? "—" : value.toFixed(2);
  return [
    "scenario | status | arrival | sustained kn | Hs m | original gust | retimed gust | limitation",
    ...rows.map(row => [
      row.scenario.id, row.status, format(row.arrival), format(row.peakSustainedKn), format(row.peakHsM),
      `${row.originalGust.status}/${format(row.originalGust.peakKn)}/${row.originalGust.covered}/${row.originalGust.required}`,
      `${row.retimedGust.status}/${format(row.retimedGust.peakKn)}/${row.retimedGust.covered}/${row.retimedGust.required}/${row.retimedGust.complete ? "complete" : "incomplete"}`,
      row.limitation,
    ].join(" | ")),
  ].join("\n");
}
