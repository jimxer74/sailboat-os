import { memberCount, type Forecast } from "./ionian-forecast";
import type { Route, WeatherField, planTrip } from "./voyage-planner";
import { replayRoute, reasons } from "./voyage-robustness";
import { forecastField } from "./voyage-weather";

export function ensembleFields(batch: Forecast[], midnight: number, now: number, locate?: Parameters<typeof forecastField>[3]): WeatherField[] {
  if (!batch.length || !batch.every(f => f.members?.length === memberCount))
    throw new Error("Refresh with the wind ensemble enabled to compare members.");
  return Array.from({ length: memberCount }, (_, id) =>
    forecastField(batch.map(f => ({ ...f, wind: f.members![id] })), midnight, now, locate));
}

function range(values: number[]) {
  if (!values.length) return undefined;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { low: values[0], median, high: values[values.length - 1] };
}

export function compareMembers(route: Route, replay: ReturnType<typeof planTrip>["replay"], members: WeatherField[], cutoff = replay.trip.arriveBy) {
  const runs = members.map((field, id) => replayRoute(route, { ...replay, field }, { label: String(id) }));
  return summariseReplays(runs, cutoff, !!replay.comfort);
}

export function summariseReplays(runs: ReturnType<typeof replayRoute>[], cutoff: number, comfort: boolean) {
  const complete = runs.filter(r => r.status === "met");
  const unknown = runs.filter(r => r.status === "unknown").length;
  const failures = new Map<string, number>();
  for (const run of runs) {
    if (run.status !== "failed") continue;
    const reason = reasons[run.reason];
    failures.set(reason, (failures.get(reason) ?? 0) + 1);
  }
  return {
    total: runs.length, met: complete.length, unknown, failed: runs.length - complete.length - unknown, failures,
    arrival: range(complete.map(r => r.arrival)),
    withinAllowance: complete.filter(r => r.arrival <= cutoff + 1e-8).length,
    wind: range(complete.map(r => r.peakWind)),
    motor: range(complete.map(r => r.motorHours)),
    longest: comfort ? range(complete.map(r => r.stretch.longest)) : undefined,
    withinPreferences: comfort ? complete.filter(r => !r.stretch.total).length : undefined,
  };
}

export function rankEnsemble(plan: ReturnType<typeof planTrip>, members: WeatherField[], prioritise: boolean) {
  const options = [...plan.options];
  const cache = new Map<Route, ReturnType<typeof compareMembers>>();
  function check(route: Route) {
    const saved = cache.get(route);
    if (saved) return saved;
    const result = compareMembers(route, plan.replay, members, plan.arrivalCutoff);
    cache.set(route, result);
    return result;
  }
  let choice: Route | undefined;
  if (prioritise && plan.preferred) {
    // Keep the primary choice on ties, then use the planner's comfort/exposure order.
    let best = plan.preferred;
    for (const route of plan.ensembleCandidates) {
      const a = check(route), b = check(best);
      const gain = a.met - b.met || (a.withinPreferences ?? 0) - (b.withinPreferences ?? 0) ||
        a.withinAllowance - b.withinAllowance;
      if (gain > 0) best = route;
    }
    if (check(best).met) {
      choice = best;
      const index = options.findIndex(o => o.route === best);
      options.unshift(index < 0 ? { label: "Wind ensemble choice", route: best } : options.splice(index, 1)[0]);
    }
  }
  return { options, choice, comparisons: options.map(o => check(o.route)) };
}
