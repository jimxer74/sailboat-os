import { planWithAdvisories } from "./voyage-advisory";
import { compareDepartures } from "./voyage-window";
import type { WeatherLoader, WindowGusts } from "./voyage-planner-weather";
import { cacheAge, candidateGustSources, hour, memberCount, type Forecast } from "./ionian-forecast";
import { classify } from "./experiments/mvp-006a/decision";
import type { SnapshotAssessment } from "./experiments/mvp-006a/types";
import { assessRouteGustExposure } from "./voyage-gust-exposure";
import { scenarios, type Context } from "./voyage-gust-replay";
import { validPolar } from "./voyage-polar";
import type { Route } from "./voyage-planner";
import type { PlannerWeather } from "./voyage-planner-weather";
import { reasons, replayRouteWithTrace } from "./voyage-robustness";
import { currentField, forecastField, samplingPoints } from "./voyage-weather";

type Row = SnapshotAssessment["rows"][number] & { limitation?: string };
export type Passage = {
  route?: Route; context?: Context; hasDeadline?: boolean;
  card: { id: string; label: string; leaveUtc: string; arriveUtc: string; miles: number };
  weather: PlannerWeather;
};
export type Revision = Pick<PlannerWeather, "source" | "forecasts" | "diagnostic">;
const day = 24 * hour;

// Change sensitivities from MVP-006A, never vessel limits. The planner enforces
// this passage's wind, wave, deadline and handling constraints during replay.
const thresholds = { sustainedWindKn: 1, gustKn: 1, hsM: .2, arrivalH: .25, coverageIntervals: 1 };
const labels = new Map<string, string>(scenarios.map(s => [s.id, s.label]));
const check = (ok: boolean, message = "Forecast inputs are incomplete or incompatible.") => {
  if (!ok) throw Error(message);
};

function validateMap(values: Forecast["wind"]["values"] | undefined, start: number, direction = false) {
  if (!(values instanceof Map) || values.size > 120) throw Error("Unsupported forecast series.");
  for (const [t, v] of values) {
    check(Number.isSafeInteger(t) && t % hour === 0 && t >= start && t < start + 5 * day);
    check(v === null || (Number.isFinite(v) && v >= 0 && (!direction || v <= 360)));
  }
}

// Only five-day primary model samples from the desktop loader enter this adapter.
// Ignore ensemble members, and never copy or iterate them for deterministic replay.
function validateBatch(batch: Forecast[], ctx: Context, now: number) {
  const grid = ctx.grid!;
  const points = samplingPoints(grid.position);
  check(Array.isArray(batch) && batch.length === points.length && batch.length <= 93);
  const retrieved = batch[0]?.retrieved;
  check(Number.isSafeInteger(now) && Number.isSafeInteger(retrieved) && retrieved > 0 &&
    retrieved <= now && now - retrieved < cacheAge, "Forecast expired or retrieval time invalid.");
  const start = Math.floor(retrieved / day) * day;
  const source = candidateGustSources(points, 5).wind;
  for (const [i, cell] of batch.entries()) {
    check(!!cell && cell.retrieved === retrieved && !("simulated" in cell) && !("simulatedBench" in cell));
    check(cell.members === undefined || (Array.isArray(cell.members) && cell.members.length <= memberCount));
    check(!!cell.current === !!ctx.currents);
    const gust = cell.gust;
    if (!gust || gust.source !== source || gust.retrieved !== retrieved || gust.unit !== "kn" ||
        gust.interval !== "preceding-hour-maximum" || gust.nativeResolution !== "unknown" ||
        gust.modelIssueTime !== "unknown" || gust.latitude !== cell.wind.latitude || gust.longitude !== cell.wind.longitude)
      throw Error("Forecast source or route samples do not match.");
    for (const series of [cell.wind, cell.waves, gust, ...(cell.current ? [cell.current] : [])]) {
      check(!!series && Number.isFinite(series.latitude) && Number.isFinite(series.longitude) && Math.abs(series.latitude) <= 90 && Math.abs(series.longitude) <= 180 &&
        Math.abs(series.latitude - points[i].latitude) < .5 && Math.abs(series.longitude - points[i].longitude) < .5);
      validateMap(series.values, start);
    }
    if (gust.runId !== undefined) check(typeof gust.runId === "string" && gust.runId.length <= 256);
    validateMap(cell.wind.direction, start, true);
    validateMap(cell.waves.direction, start, true);
    validateMap(cell.waves.period, start);
    if (cell.current) validateMap(cell.current.direction, start, true);
  }
  return retrieved;
}

function replay(batch: Forecast[], route: Route, ctx: Context, midnight: number, now: number, hasDeadline = false): Row[] {
  const locate = ctx.grid!.position;
  const weather = forecastField(batch, midnight, now, locate);
  const flow = ctx.currents && currentField(batch, midnight, now, locate);
  let calls = 0;
  return scenarios.map(scenario => {
    const shift = "earlier" in scenario ? scenario.earlier : 0;
    const result = replayRouteWithTrace(route, {
      ...ctx, forecast: weather, currents: flow,
      field(row, lane, time) {
        if (++calls > 4096) throw Error("Replay sampling budget exceeded.");
        return weather(row, lane, time);
      },
    }, scenario, 64);
    const row: Row = { scenario: scenario.id, status: result.status, complete: false,
      coverageBasis: "unavailable", breaches: [], retimedCovered: 0, retimedRequired: 0 };
    if (result.status !== "met") {
      if (result.reason === "deadline" && !hasDeadline) {
        row.limitation = "Replay extends beyond the forecast horizon.";
        return row;
      }
      if (result.status === "failed" && ["wind", "waves", "night", "night-arrival", "deadline", "period"].includes(result.reason))
        row.breaches.push(reasons[result.reason as keyof typeof reasons]);
      return row;
    }
    row.arrival = result.arrival;
    row.peakSustainedKn = result.peakWind;
    row.peakHsM = result.peakWave;
    if (result.completedLegs.some(leg => leg.manoeuvreDelay)) {
      row.limitation = "Tack or gybe delay leaves gust exposure unknown.";
      return row;
    }
    const shifted = { ...route, departure: route.departure + shift, arrival: result.arrival + shift,
      legs: result.completedLegs.map((leg, i) => ({ ...route.legs[i], start: leg.start + shift, end: leg.end + shift })) };
    const gust = assessRouteGustExposure(shifted, batch, midnight, locate);
    row.retimedCovered = gust.covered;
    row.retimedRequired = gust.required;
    if (gust.peakKn !== undefined) {
      // A uniform gust stress shifts the sampled maximum by the same amount.
      row.retimedPeakKn = gust.peakKn + ("gust" in scenario ? scenario.gust : 0);
      row.coverageBasis = "full-route";
      row.complete = !gust.unmapped && gust.required > 0 && gust.covered === gust.required;
    }
    return row;
  });
}

function validatePassage(route: Route, ctx: Context, leave: number, now: number) {
  const midnight = Math.floor(leave / day) * day;
  const levels = ctx.grid?.levels;
  check(Number.isSafeInteger(leave) && leave >= now && midnight + Math.round(route.departure * hour) === leave &&
    ctx.trip.rules?.midnight === midnight && ctx.trip.earliest === route.departure,
    "Departure has passed or the selected plan timing changed.");
  check(!!levels && Number.isInteger(levels) && levels <= 60 && levels > 0 && levels % 2 === 0 &&
    ctx.grid?.position.levels === levels && Array.isArray(route.legs) && route.legs.length > 0 && route.legs.length <= 64,
    "Route exceeds the supported replay size.");
  const { trip, model } = ctx;
  check([trip.windLimit, trip.waveLimit, trip.speed, trip.arriveBy].every(n => Number.isFinite(n) && n > 0) &&
    route.departure >= 0 && route.departure < 24 && route.arrival <= trip.arriveBy &&
    Number.isFinite(trip.rules?.referenceHeight) &&
    (trip.rules?.minWavePeriodS === undefined || Number.isFinite(trip.rules.minWavePeriodS)));
  const polar = model?.polar;
  if (polar) check(Array.isArray(polar.winds) && polar.winds.length <= 64 && Array.isArray(polar.rows) &&
    polar.rows.length <= 64 && validPolar(polar), "Unsupported performance table.");
  let previous = route.departure;
  for (const leg of route.legs) {
    check(!!leg?.endPoint && Number.isFinite(leg.start) && leg.start >= previous - 1e-9 &&
      leg.end > leg.start && leg.end <= 120 && Number.isFinite(leg.endPoint.row) && Number.isFinite(leg.endPoint.lane) &&
      leg.endPoint.row >= 0 && leg.endPoint.row <= levels! &&
      leg.endPoint.lane >= 0 && leg.endPoint.lane <= 8 && ["sail", "fixed", "fallback"].includes(leg.propulsion));
    previous = leg.end;
  }
  check(previous === route.arrival && Math.abs(route.legs[0].start - route.departure) < 1e-9);
  return midnight;
}

export type History = Map<string, Set<string>>;
export function unresolvedReasons(history: History) {
  return Array.from(history, ([id, issues]) => labels.get(id) + " · " + [...issues].join(", "));
}

function remember(history: History, row: Row) {
  if (!row.breaches.length) return;
  const issues = history.get(row.scenario) ?? new Set<string>();
  for (const reason of row.breaches) issues.add(reason);
  history.set(row.scenario, issues);
}

export type Review = {
  status: "not-assessed" | "review" | "no-change";
  reason: string;
  prior?: Row; next?: Row;
  retrieved?: number; updated?: number;
  outstanding: string[];
};

// The selected plan remains the comparison baseline across successive refreshes.
// Remember unresolved failures by scenario even through multiple failed downloads.
export function reassessPassage(passage: Passage, update: Revision | undefined, now: number,
    outstanding: History = new Map()): Review {
  const { route, context, card, weather } = passage;
  const report: Review = { status: "not-assessed", reason: "No matching weather route.", outstanding: [] };
  try {
    if (!route || !context) throw Error("This option cannot be compared. No weather was downloaded. Go Back to recalculate.");
    const midnight = validatePassage(route, context, Date.parse(card.leaveUtc), now);
    check(Math.abs(midnight + route.arrival * hour - Date.parse(card.arriveUtc)) <= 1 &&
      card.miles === route.miles, "Selected route no longer matches the plan.");
    report.retrieved = validateBatch(weather.forecasts, context, now);
    const prior = replay(weather.forecasts, route, context, midnight, now, passage.hasDeadline);
    report.prior = prior[0];
    for (const row of prior) remember(outstanding, row);
    if (!update || (update.source !== "primary" && update.source !== "paired") || !update.forecasts.length)
      throw Error(update?.diagnostic || "No new forecast received. Check the connection and download allowance.");
    const retrieved = validateBatch(update.forecasts, context, now);
    check(retrieved > report.retrieved, "No newer forecast received.");
    for (const [i, cell] of update.forecasts.entries()) {
      const original = weather.forecasts[i];
      for (const key of ["wind", "waves", "current"] as const) {
        check(cell[key]?.latitude === original[key]?.latitude && cell[key]?.longitude === original[key]?.longitude,
          "Forecast cells changed. Recalculate before comparing.");
      }
    }
    report.updated = retrieved;
    const current = replay(update.forecasts, route, context, midnight, now, passage.hasDeadline);
    report.next = current[0];
    for (const row of current) {
      if (row.complete) outstanding.delete(row.scenario);
      remember(outstanding, row);
    }
    const decision = classify({ rows: prior }, { rows: current }, thresholds);
    report.status = decision.classification === "unavailable-invalid-coverage" ? "not-assessed" :
      decision.trigger ? "review" : "no-change";
    report.reason = decision.summary;
    if (decision.affected) {
      const id = decision.affected.scenario;
      report.reason = labels.get(id) + " · " + report.reason;
    }
    const limitations = new Set([...prior, ...current].map(row => row.limitation).filter(Boolean));
    for (const limitation of limitations) report.reason += " " + limitation;
  } catch (error) {
    report.reason = error instanceof Error && !(error instanceof TypeError) ? error.message : "Invalid forecast or route.";
  }
  report.outstanding = unresolvedReasons(outstanding);
  return report;
}

// Bind by object identity, never by an option's rank or display label. Each
// desktop card already carries the exact sample returned for its route.
export function desktopReassessment(load: WeatherLoader) {
  const routes = new WeakMap<WindowGusts, { route: Route; weather: PlannerWeather }>();
  const exact = new WeakMap<Forecast[], Context>();
  const windows = new WeakMap<Route, Context>();
  const deadlines = new WeakSet<Context>();
  let active: PlannerWeather | undefined;

  const desktopWeather: WeatherLoader = async (...args) => {
    active = undefined;
    const weather = await load(...args);
    args[3].throwIfAborted();
    const sample = weather.windowGusts;
    if (!weather.refreshForReview || !sample) return weather;
    active = weather;
    args[3].addEventListener("abort", () => { if (active === weather) active = undefined; }, { once: true });
    return { ...weather, windowGusts(...params) {
      const result = sample(...params);
      routes.set(result, { route: params[0], weather });
      return result;
    } };
  };
  const plan: typeof planWithAdvisories = async (grid, request, speed) => {
    const result = await planWithAdvisories(grid, request, speed);
    if (request.weather === "forecast" && request.batch && !("advisory" in result) && result.weatherUsed) {
      exact.set(request.batch, result.plan.replay);
      if (request.arrival) deadlines.add(result.plan.replay);
    }
    return result;
  };
  const compare: typeof compareDepartures = (grid, request) => compareDepartures(grid, {
    ...request, onReplay(route, ctx) {
      windows.set(route, ctx);
      if (request.arrival) deadlines.add(ctx);
    },
  });
  function selected(card?: Passage["card"] & { windowGusts?: WindowGusts }): Passage | undefined {
    if (!card || !active) return;
    const match = card.windowGusts && routes.get(card.windowGusts);
    const route = match?.weather === active ? match.route : undefined;
    const context = route && (windows.get(route) ?? exact.get(active.forecasts));
    return { card, weather: active, route, context, hasDeadline: !!context && deadlines.has(context) };
  }
  return { deps: { desktopWeather, plan, compare }, selected };
}
