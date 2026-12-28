import { hour } from "./ionian-forecast";
import { assessRouteGustExposure } from "./voyage-gust-exposure";
import { scenarios, type Context } from "./voyage-gust-replay";
import type { Route } from "./voyage-planner";
import { reassessPassage, type Passage } from "./voyage-reassessment";
import { reasons, replayRouteWithTrace } from "./voyage-robustness";
import { currentField, forecastField } from "./voyage-weather";

/** Software budgets for the desktop grid, separate from the two-day replay. Never vessel limits. */
export const fiveDayLimits = { days: 5, legs: 64, levels: 60, fieldCalls: 4096, gustAssessments: 12 } as const;

const day = 24 * hour;
const tripRules = new Set(["wind", "waves", "period", "night", "night-arrival", "deadline"]);

export type FiveDayGust = {
  /** Set only when every sampled cell-hour has a value. */
  peakKn?: number;
  /** Highest value seen when coverage is incomplete. Never a peak for the passage. */
  seenKn?: number;
  covered: number;
  required: number;
  reason?: string;
};
export type FiveDayRow = {
  id: string;
  label: string;
  status: "completed" | "failed" | "unknown";
  reason?: string;
  /** The failure is one of this trip's own limits or rules. */
  tripRule?: boolean;
  leg?: number;
  arrivalUtc?: number;
  original: FiveDayGust;
  retimed: FiveDayGust;
};
export type FiveDayReport =
  | { status: "unavailable"; reason: string }
  | { status: "ready"; rows: FiveDayRow[]; retrieved: number; horizon: number; currents: boolean };

const beyond = "beyond the forecast horizon";
const stationary = "tack or gybe delay not supported";
const none = (reason: string): FiveDayGust => ({ covered: 0, required: 0, reason });

function hasGap(legs: readonly { start: number; end: number }[], departure: number) {
  let previous = departure;
  return legs.some(leg => {
    const gap = Math.abs(leg.start - previous) > 1e-9;
    previous = leg.end;
    return gap;
  });
}

/**
 * Replays one selected passage under the six sensitivity scenarios, using only the forecast already
 * downloaded for its plan. Display only. Nothing here feeds routing, ranking or alarms.
 */
export function runFiveDayGustReplay(passage: Passage, now: number): FiveDayReport {
  const { route, context, weather, card } = passage;
  const unavailable = (reason: string): FiveDayReport => ({ status: "unavailable", reason });
  if (!route || !context) return unavailable("This option has no matching weather route.");
  if (route.legs?.length > fiveDayLimits.legs || !(context.grid && context.grid.levels <= fiveDayLimits.levels))
    return unavailable("Route exceeds the supported replay size.");
  // The forecast review already checks timing, geometry, source, freshness and series. Without a
  // new revision it validates and replays only the plan's own forecast.
  const checked = reassessPassage(passage, undefined, now);
  if (!checked.prior || checked.retrieved === undefined) return unavailable(checked.reason);
  try {
    return replay(route, context, weather.forecasts, Date.parse(card.leaveUtc), checked.retrieved, now, !!passage.hasDeadline);
  } catch {
    return unavailable("Forecast or route could not be replayed.");
  }
}

function replay(route: Route, context: Context, batch: Passage["weather"]["forecasts"], leave: number,
    retrieved: number, now: number, hasDeadline: boolean): FiveDayReport {
  const locate = context.grid!.position;
  const midnight = Math.floor(leave / day) * day;
  // The last hourly value. Interpolation and gust intervals cannot reach past it.
  const horizon = Math.floor(retrieved / day) * day + fiveDayLimits.days * day - hour;
  const last = (horizon - midnight) / hour + 1e-9;
  const sample = forecastField(batch, midnight, now, locate);
  const currents = context.currents && currentField(batch, midnight, now, locate);
  let fieldCalls = 0, assessments = 0;

  function gusts(legs: Route["legs"], shift: number, added: number): FiveDayGust {
    if (!legs.length) return none("no leg completed");
    if (hasGap(legs, route.departure)) return none(stationary);
    const arrival = legs[legs.length - 1].end;
    if (arrival + shift > last) return none(beyond);
    if (++assessments > fiveDayLimits.gustAssessments) throw new RangeError("Gust assessment budget exceeded");
    const exposure = assessRouteGustExposure({ ...route, departure: route.departure + shift, arrival: arrival + shift,
      legs: legs.map(leg => ({ ...leg, start: leg.start + shift, end: leg.end + shift })) }, batch, midnight, locate);
    if (exposure.status === "invalid") return none("gust data invalid");
    const { covered, required, peakKn } = exposure;
    // A uniform added gust raises the sampled maximum by the same amount.
    const kn = peakKn === undefined ? undefined : peakKn + added;
    if (kn !== undefined && required > 0 && covered === required && !exposure.unmapped) return { peakKn: kn, covered, required };
    return { seenKn: kn, covered, required, reason: exposure.unmapped ? "part of the track has no forecast cell" : "gust data missing" };
  }

  const rows = scenarios.map((scenario): FiveDayRow => {
    const shift = "earlier" in scenario ? scenario.earlier : 0;
    const added = "gust" in scenario ? scenario.gust : 0;
    let pastHorizon = false;
    const result = replayRouteWithTrace(route, { ...context, currents, field(row, lane, time) {
      if (++fieldCalls > fiveDayLimits.fieldCalls) throw new RangeError("Replay sampling budget exceeded");
      if (time > last) { pastHorizon = true; return null; }
      return sample(row, lane, time);
    } }, scenario, fiveDayLimits.legs);
    const legs = result.completedLegs.map((leg, i) => ({ ...route.legs[i], start: leg.start, end: leg.end }));
    const row = { id: scenario.id, label: scenario.label, original: gusts(route.legs, shift, added), retimed: gusts(legs, shift, added) };
    if (result.status === "met") return { ...row, status: "completed", arrivalUtc: midnight + Math.round(result.arrival * hour) };
    // Gusts on the completed legs are evidence, but never the peak for the whole passage.
    const { peakKn, ...partial } = row.retimed;
    const retimed = { ...partial, seenKn: peakKn ?? partial.seenKn, reason: partial.reason ?? "covers completed legs only" };
    // Without a deadline of its own, the trip's time limit is the end of the forecast.
    const ended = pastHorizon || (result.reason === "deadline" && !hasDeadline);
    const failed = result.status === "failed" && !ended && result.reason !== "polar";
    return { ...row, retimed, status: failed ? "failed" : "unknown", leg: result.segment,
      reason: ended ? beyond : reasons[result.reason as keyof typeof reasons] ?? "Unsupported",
      ...(failed && tripRules.has(result.reason) ? { tripRule: true } : {}) };
  });
  return { status: "ready", rows, retrieved, horizon, currents: !!currents };
}
