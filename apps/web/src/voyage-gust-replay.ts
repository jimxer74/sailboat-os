import { bindExpectedGustBatch, candidateGustSources, hour, type Forecast, type Point } from "./ionian-forecast";
import { assessRouteGustExposure, gustProcessingLimits, type GustExposure } from "./voyage-gust-exposure";
import { position, type Route } from "./voyage-planner";
import { replayRouteWithTrace, type CompletedLegTrace } from "./voyage-robustness";
import { samplingPoints } from "./voyage-weather";
const fixtureDays = 2;
const fixtureSlots = 48;
export const maxGustCopyEntries = 2 * 120 * fixtureSlots;

export function perturbGustBatch(batch: Forecast[], addedKn: number, copyBudget = { entries: 0 }): Forecast[] {
  if (!addedKn) return batch;
  let pending = 0;
  for (const forecast of batch) {
    if (!(forecast.gust?.values instanceof Map)) throw new RangeError("Gust series map is malformed");
    pending += forecast.gust.values.size;
  }
  if (copyBudget.entries + pending > maxGustCopyEntries)
    throw new RangeError("Gust copy budget exceeded");
  return batch.map(forecast => {
    if (!forecast.gust) return forecast;
    const values = new Map<number, number | null>();
    for (const [time, value] of forecast.gust.values) {
      copyBudget.entries++;
      values.set(time, value == null ? null : value + addedKn);
    }
    return { ...forecast, gust: { ...forecast.gust, values } };
  });
}

type Locate = typeof position & { levels?: number };

export type Context = Parameters<typeof replayRouteWithTrace>[1];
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
  maxLocateLevels: 12,
  maxGustCopyEntries,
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
  replayCompleted: boolean;
  coverageBasis: "full-route" | "completed-prefix" | "unavailable";
  reason?: string;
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

const limitation = "Independent sensitivity assumption, not a likelihood or coherent meteorological event. Sampled-cell/time-envelope maximum only. Coverage between samples, exact gust-event timing and complete spatial occupancy are unknown. Two-day candidate support is not a native-hourly guarantee. Five-day gust output remains research/fixture only. replayCompleted means the replay finished, not that gust coverage is complete.";

function validHour(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= mvp003bLimits.maxHorizonHours;
}

function reject(message: string): never {
  throw new RangeError(message);
}

function finitePoint(point: { latitude: number; longitude: number } | undefined) {
  return !!point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180;
}

export function boundedPoints(locate: Locate): Point[] {
  const levels = locate.levels ?? 12;
  if (!Number.isInteger(levels) || levels < 2 || levels > mvp003bLimits.maxLocateLevels || levels % 2)
    reject("Locate levels exceed the bounded sampling budget");
  const points = samplingPoints(locate);
  if (points.length < 2 || points.length > gustProcessingLimits.maxBatch)
    reject("Sampling points exceed the bounded cell budget");
  return points;
}

const gustQualities = new Set(["known", "partial", "unknown", "invalid"]);

function validSeries(series: Forecast["wind"] | undefined, midnight: number) {
  if (!series || !finitePoint(series) || !(series.values instanceof Map) || series.values.size > fixtureSlots)
    return false;
  for (const [time, value] of series.values) {
    if (!Number.isSafeInteger(time) || time % hour || time < midnight || time > midnight + 47 * hour) return false;
    if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) return false;
  }
  return true;
}

function nearby(cell: Point, point: Point) {
  return 60 * Math.hypot(cell.latitude - point.latitude,
    (cell.longitude - point.longitude) * Math.cos(point.latitude * Math.PI / 180)) <= 12;
}

function prevalidateBatch(batch: Forecast[], points: Point[], midnight: number) {
  if (!Array.isArray(batch) || batch.length !== points.length || batch.length > gustProcessingLimits.maxBatch)
    reject("Forecast batch exceeds the bounded cell budget");
  const expected = candidateGustSources(points, fixtureDays).wind;
  const binding = bindExpectedGustBatch(batch, expected);
  if (!binding.ok || binding.days !== 2 || binding.readiness !== "qualified-candidate")
    reject("Supplied gust batch is not bound to the exact expected two-day candidate request");
  const retrieved = batch[0]?.retrieved;
  if (!Number.isSafeInteger(retrieved) || retrieved <= 0 || retrieved > 8640000000000000)
    reject("Invalid retrieval time");
  for (const [index, forecast] of batch.entries()) {
    const point = points[index];
    if (!forecast || forecast.retrieved !== retrieved || !validSeries(forecast.wind, midnight) || !validSeries(forecast.waves, midnight) ||
        !forecast.gust || !validSeries(forecast.gust, midnight) || !gustQualities.has(forecast.gust.quality) ||
        forecast.gust.retrieved !== retrieved || forecast.gust.interval !== "preceding-hour-maximum" ||
        forecast.gust.unit !== "kn" ||
        forecast.gust.modelIssueTime !== "unknown" || forecast.gust.nativeResolution !== "unknown" ||
        !nearby(forecast.wind, point) || !nearby(forecast.waves, point) ||
        forecast.gust.latitude !== forecast.wind.latitude || forecast.gust.longitude !== forecast.wind.longitude)
      reject("Forecast batch cell structure, coordinates, retrieval or series are invalid");
    const gust = forecast.gust;
    let known = 0;
    for (const value of gust.values.values()) if (value !== null) known++;
    const quality = !known ? "unknown" : known === gust.values.size ? "known" : "partial";
    if (gust.quality !== quality) reject("Inconsistent gust quality");
  }
}

function prevalidate(route: Route, batch: Forecast[], midnight: number, scenarioCount: number, points: Point[], windowStart: number) {
  if (!route || !Array.isArray(route.legs) || route.legs.length < 1 || route.legs.length > mvp003bLimits.maxLegs)
    reject("Route exceeds the MVP-003B leg budget");
  if (!Number.isSafeInteger(midnight) || midnight % (24 * hour)) reject("Fixture midnight is invalid");
  if (scenarioCount > mvp003bLimits.maxScenarios) reject("Scenario count exceeds the bounded budget");
  if (!validHour(route.departure) || !validHour(route.arrival) || route.arrival <= route.departure)
    reject("Route exceeds the 48-hour fixture horizon");
  let previous = route.departure;
  for (const [index, leg] of route.legs.entries()) {
    if (!leg || !validHour(leg.start) || !validHour(leg.end) ||
        leg.end < leg.start || !leg.endPoint || !Number.isFinite(leg.endPoint.row) || !Number.isFinite(leg.endPoint.lane))
      reject("Route leg structure or timing is invalid");
    if (!index && Math.abs(leg.start - route.departure) > 1e-9)
      reject("Route leg structure or timing is invalid");
    if (index && leg.start + 1e-9 < previous)
      reject("Route leg structure or timing is invalid");
    if (index && !route.manoeuvres && Math.abs(leg.start - previous) > 1e-9)
      reject("Route leg structure or timing is invalid");
    previous = leg.end;
  }
  if (Math.abs(previous - route.arrival) > 1e-9) reject("Route arrival does not match the final leg");
  prevalidateBatch(batch, points, windowStart);
}

function windowFrom(exposure: GustExposure, basis: GustWindow["basis"], replayCompleted: boolean,
    coverageBasis: GustWindow["coverageBasis"]): GustWindow {
  return {
    basis, status: replayCompleted ? exposure.status : "unknown", peakKn: replayCompleted ? exposure.peakKn : undefined,
    covered: exposure.covered, required: exposure.required, sampledCells: exposure.sampledCells,
    replayCompleted, coverageBasis,
  };
}

function unknownWindow(basis: GustWindow["basis"], coverageBasis: GustWindow["coverageBasis"] = "unavailable"): GustWindow {
  return { basis, status: "unknown", covered: 0, required: 0, sampledCells: [], replayCompleted: false, coverageBasis };
}

function shiftRoute(route: Route, hours: number): Route {
  if (!hours) return route;
  const shifted = {
    ...route, departure: route.departure + hours, arrival: route.arrival + hours,
    legs: route.legs.map(leg => ({ ...leg, start: leg.start + hours, end: leg.end + hours })),
  };
  if (!validHour(shifted.departure) || !validHour(shifted.arrival) ||
      shifted.legs.some(leg => !validHour(leg.start) || !validHour(leg.end)))
    reject("Shifted forecast lookup exceeds the 48-hour fixture horizon");
  return shifted;
}

function routeFromTrace(original: Route, legs: CompletedLegTrace[], arrival: number): Route {
  if (!validHour(arrival) || legs.some(leg => !validHour(leg.inputStart) || !validHour(leg.start) || !validHour(leg.end)))
    reject("Retimed trace exceeds the 48-hour fixture horizon");
  return {
    ...original, arrival, departure: original.departure,
    legs: legs.map((leg, index) => ({
      ...(original.legs[index] ?? original.legs[original.legs.length - 1]),
      start: leg.manoeuvreDelay ? leg.inputStart : leg.start, end: leg.end, endPoint: leg.endPoint, propulsion: leg.propulsion,
    })),
  };
}

function hasManoeuvreGap(legs: CompletedLegTrace[], departure: number) {
  let previous = departure;
  for (const leg of legs) {
    if (leg.manoeuvreDelay || Math.abs(leg.start - previous) > 1e-9) return true;
    previous = leg.end;
  }
  return false;
}

function assess(route: Route, batch: Forecast[], midnight: number, earlier: number, replayCompleted: boolean,
    basis: GustWindow["basis"], locate: Locate, coverageBasis: GustWindow["coverageBasis"]): GustWindow {
  const exposure = assessRouteGustExposure(shiftRoute(route, earlier), batch, midnight, locate);
  if (exposure.status === "invalid") return { ...unknownWindow(basis), status: "failed" };
  return windowFrom(exposure, basis, replayCompleted, coverageBasis);
}

function sampleWeather(weather: ReturnType<Context["field"]>) {
  if (!weather) return null;
  if (!Number.isFinite(weather.wind) || weather.wind < 0 || !Number.isFinite(weather.wave) || weather.wave < 0)
    reject("Invalid replay wind or wave input");
  return weather;
}

/** Explicit, bounded input only. The replay clock is relative to the selected departure date. */
export function runGustReplay(route: Route, context: Context, batch: Forecast[], midnight: number,
    locate: Locate = context.grid?.position ?? position, maxReplayFieldCalls: number = mvp003bLimits.maxReplayFieldCalls,
    windowStart = midnight) {
  const offset = (midnight - windowStart) / (24 * hour);
  if (!Number.isSafeInteger(windowStart) || windowStart < 0 || windowStart + 47 * hour > 8640000000000000 ||
      (offset !== 0 && offset !== 1)) reject("Departure date outside gust coverage");
  const last = 47 - 24 * offset;
  const points = boundedPoints(locate);
  prevalidate(route, batch, midnight, scenarios.length, points, windowStart);
  if (route.arrival > last) reject("Route outside gust coverage");
  if (!Number.isSafeInteger(maxReplayFieldCalls) || maxReplayFieldCalls < 1 ||
      maxReplayFieldCalls > mvp003bLimits.maxReplayFieldCalls)
    reject("Replay field-evaluation budget is invalid");

  let fieldCalls = 0;
  let gustAssessments = 0;
  const copyBudget = { entries: 0 };
  const boundedContext: Context = { ...context, field(row, lane, time) {
    if (++fieldCalls > maxReplayFieldCalls) reject("Replay field-evaluation budget exceeded");
    return sampleWeather(context.field(row, lane, time));
  } };

  const originalBatch = batch;
  const rows: ScenarioRow[] = scenarios.map(scenario => {
    const earlier = "earlier" in scenario ? scenario.earlier ?? 0 : 0;
    if (route.arrival + earlier > last) {
      return {
        scenario, status: "unknown", limitation,
        originalGust: { ...unknownWindow("original-schedule"), reason: "outside gust horizon" },
        retimedGust: { ...unknownWindow("retimed"), reason: "outside gust horizon" },
      };
    }
    const scenarioContext: Context = { ...boundedContext, field(row, lane, time) {
      if (time > last && Number.isFinite(time)) return null;
      if (!validHour(time) || !validHour(time - earlier))
        reject("Replay or shifted forecast lookup exceeds the 48-hour fixture horizon");
      return boundedContext.field(row, lane, time);
    } };
    const replay = replayRouteWithTrace(route, scenarioContext, scenario, mvp003bLimits.maxLegs);
    const outside = replay.status === "met" && (!validHour(replay.arrival) || replay.arrival + earlier > last);
    const gustBatch = perturbGustBatch(originalBatch, "gust" in scenario ? scenario.gust ?? 0 : 0, copyBudget);
    if (++gustAssessments > mvp003bLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
    const originalGap = route.legs.some((leg, i) => i > 0 && Math.abs(leg.start - route.legs[i - 1].end) > 1e-9);
    const originalGust = originalGap
      ? { ...unknownWindow("original-schedule"), reason: "unsupported stationary handling window" }
      : assess(route, gustBatch, midnight, earlier, true, "original-schedule", locate, "full-route");
    const complete = !outside && replay.status === "met" && Array.isArray(replay.completedLegs) &&
      replay.completedLegs.length === route.legs.length;
    const manoeuvre = Array.isArray(replay.completedLegs) && hasManoeuvreGap(replay.completedLegs, route.departure);
    let retimedGust = unknownWindow("retimed");
    if (outside) {
      retimedGust.reason = "outside gust horizon";
    } else if (complete && manoeuvre) {
      retimedGust = { ...unknownWindow("retimed"), status: "unknown",
        reason: "unsupported manoeuvre delay / stationary handling window" };
    } else if (complete) {
      if (++gustAssessments > mvp003bLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
      const retimed = routeFromTrace(route, replay.completedLegs, replay.arrival);
      retimedGust = assess(retimed, gustBatch, midnight, earlier, true, "retimed", locate, "full-route");
    } else if (replay.completedLegs?.length && !manoeuvre) {
      if (++gustAssessments > mvp003bLimits.maxGustAssessments) reject("Gust assessment budget exceeded");
      const partial = routeFromTrace(route, replay.completedLegs, replay.completedLegs.at(-1)!.end);
      const sampled = assess(partial, gustBatch, midnight, earlier, false, "retimed", locate, "completed-prefix");
      retimedGust = { ...sampled, status: replay.status === "failed" ? "failed" : "unknown", peakKn: undefined,
        replayCompleted: false, coverageBasis: "completed-prefix" };
    } else {
      retimedGust = { ...unknownWindow("retimed"), status: replay.status === "failed" ? "failed" : "unknown" };
    }
    originalGust.replayCompleted = complete;
    retimedGust.replayCompleted = complete;
    const row: ScenarioRow = {
      scenario: { ...scenario }, status: replay.status, originalGust, retimedGust,
      completedLegs: replay.completedLegs, limitation,
    };
    if (outside) return { ...row, status: "unknown" };
    if (replay.status !== "met") {
      row.firstFailure = { reason: replay.reason, leg: replay.segment, start: replay.start };
      return row;
    }
    row.arrival = replay.arrival;
    row.peakSustainedKn = replay.peakWind;
    row.peakHsM = replay.peakWave;
    return row;
  });

  return { rows, fieldCalls, gustAssessments, copyEntries: copyBudget.entries, fixtureDays, limits: mvp003bLimits };
}
