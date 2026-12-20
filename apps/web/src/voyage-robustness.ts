import { emptyStretch } from "./voyage-comfort";
import { evaluateLeg, type PassageField, type planTrip, type Route } from "./voyage-planner";

type Context = ReturnType<typeof planTrip>["replay"];
type Scenario = { label: string; wind?: number; waves?: number; shift?: number; earlier?: number };
export type CompletedLegTrace = {
  start: number;
  inputStart: number;
  end: number;
  from: { row: number; lane: number };
  endPoint: { row: number; lane: number };
  propulsion: Route["legs"][number]["propulsion"];
  manoeuvreDelay: boolean;
};
export const stressMargins = { wind: 5, waves: .5 } as const;
const cases: Scenario[] = [
  { label: "Wind +5 kn", wind: stressMargins.wind },
  { label: "Wind −5 kn", wind: -5 },
  { label: "Waves +0.5 m", waves: stressMargins.waves },
  { label: "Weather 2 h earlier", earlier: 2 },
  { label: "Wind direction +20°", shift: 20 },
  { label: "Wind direction −20°", shift: -20 },
];

export const reasons = {
  night: "Underway after dark", "night-arrival": "Arrival after dark", period: "Wave period below minimum",
  gap: "Missing coverage", deadline: "Arrival deadline", wind: "Wind limit", waves: "Wave limit",
  track: "Track or speed model infeasible", polar: "Outside sailing model",
};

function adjusted(field: PassageField, scenario: Scenario): PassageField {
  return (row, lane, time) => {
    const s = field(row, lane, time + (scenario.earlier ?? 0));
    if (!s) return null;
    if (scenario.shift) {
      if (!("windFrom" in s)) return null;
      return { ...s, windFrom: (s.windFrom + scenario.shift + 360) % 360 };
    }
    return { ...s, wind: Math.max(0, s.wind + (scenario.wind ?? 0)), wave: s.wave + (scenario.waves ?? 0) };
  };
}

// Keep the exact departure and every waypoint, including intermediate sailing turns.
// Each new segment starts at the time reached under this scenario.
export function replayRoute(route: Route, context: Context, scenario: Scenario) {
  const field = adjusted(context.field, scenario);
  let time = route.departure, motorHours = 0, dose = 0, peakWind = 0, peakWave = 0;
  let stretch = emptyStretch;
  let previous: Route["legs"][number] | undefined;
  for (const [index, original] of route.legs.entries()) {
    const result = evaluateLeg(previous?.endPoint ?? { row: 0, lane: 4 }, original.endPoint, time,
      context.trip, field, original.propulsion, stretch, context.comfort, context.currents,
      context.manoeuvres ? previous : undefined, context.grid, context.model);
    if (typeof result === "string") {
      return { label: scenario.label, status: result === "gap" ? "unknown" as const : "failed" as const,
        reason: result, segment: index + 1, start: time } as const;
    }
    previous = result.leg;
    time = previous.end;
    peakWind = Math.max(peakWind, previous.wind);
    peakWave = Math.max(peakWave, previous.wave);
    motorHours += previous.motorHours;
    stretch = result.stretch;
    dose += result.dose;
  }
  return { label: scenario.label, status: "met" as const, arrival: time, motorHours, peakWind, peakWave, stretch, dose };
}

/** Opt-in completed-leg trace. Default replayRoute callers keep the original result shape. */
export function replayRouteWithTrace(route: Route, context: Context, scenario: Scenario, maxLegs = 240) {
  const field = adjusted(context.field, scenario);
  let time = route.departure, motorHours = 0, dose = 0, peakWind = 0, peakWave = 0;
  let stretch = emptyStretch;
  let previous: Route["legs"][number] | undefined;
  const completedLegs: CompletedLegTrace[] = [];
  if (!Array.isArray(route.legs) || route.legs.length > maxLegs) {
    return { label: scenario.label, status: "failed" as const, reason: "track", segment: 0, start: route.departure,
      completedLegs };
  }
  for (const [index, original] of route.legs.entries()) {
    const from = previous?.endPoint ?? { row: 0, lane: 4 };
    const inputStart = time;
    const result = evaluateLeg(from, original.endPoint, time,
      context.trip, field, original.propulsion, stretch, context.comfort, context.currents,
      context.manoeuvres ? previous : undefined, context.grid, context.model);
    if (typeof result === "string") {
      return { label: scenario.label, status: result === "gap" ? "unknown" as const : "failed" as const,
        reason: result, segment: index + 1, start: time, completedLegs };
    }
    previous = result.leg;
    time = previous.end;
    peakWind = Math.max(peakWind, previous.wind);
    peakWave = Math.max(peakWave, previous.wave);
    motorHours += previous.motorHours;
    stretch = result.stretch;
    dose += result.dose;
    completedLegs.push({
      start: previous.start, inputStart, end: previous.end, from, endPoint: previous.endPoint,
      propulsion: previous.propulsion, manoeuvreDelay: Math.abs(previous.start - inputStart) > 1e-9,
    });
  }
  return { label: scenario.label, status: "met" as const, arrival: time, motorHours, peakWind, peakWave, stretch, dose,
    completedLegs };
}

export function stressTest(route: Route, context: Context) {
  const results = cases.filter(s => !s.shift || context.directional).map(s => replayRoute(route, context, s));
  const met = results.filter(r => r.status === "met");
  const unknown = results.filter(r => r.status === "unknown").length;
  return { results, met: met.length, unknown, failed: results.length - met.length - unknown };
}
