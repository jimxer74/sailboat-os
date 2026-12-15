import { hour } from "./ionian-forecast";
import { summariseReplays } from "./voyage-ensemble";
import { planTrip, type Route, type WeatherField } from "./voyage-planner";
import { replayRoute, stressMargins, stressTest } from "./voyage-robustness";

type Plan = ReturnType<typeof planTrip>;
type Run = ReturnType<typeof replayRoute>;

// Distinguish forecast exhaustion from an actual skipper deadline.
function report(runs: Run[], plan: Plan, midnight: number, hardDeadline: boolean) {
  const utc = (h: number) => new Date(midnight + Math.round(h * hour)).toISOString();
  const checked = runs.map(run => !hardDeadline && run.reason === "deadline" ? { ...run, status: "unknown" as const } : run);
  const summary = summariseReplays(checked, plan.arrivalCutoff, !!plan.replay.comfort);
  const { failures, arrival, ...counts } = summary;
  const issues = checked.flatMap(run => run.status === "met" ? [] : [{
    label: run.label, status: run.status, reason: !hardDeadline && run.reason === "deadline" ? "horizon" as const : run.reason,
    segment: run.segment, segmentStartUtc: utc(run.start),
  }]);
  const completed = checked.flatMap(run => run.status === "met" ? [{
    label: run.label, arrivalUtc: utc(run.arrival), peakWind: run.peakWind, peakWave: run.peakWave,
    motorHours: run.motorHours, longestOutsideHours: plan.replay.comfort ? run.stretch.longest : undefined,
  }] : []);
  return { ...counts, completed, failures: Object.fromEntries(failures), issues,
    arrivalUtc: arrival && { low: utc(arrival.low), median: utc(arrival.median), high: utc(arrival.high) } };
}

type Report = ReturnType<typeof report>;

// Compare confirmed successes against the best possible result for the
// incumbent, including every unknown. Do not trade one evidence source
// against the other or silently sacrifice timing or crew preferences.
function improvement(candidate: Report, base: Report) {
  const differences = [candidate.met - base.met, candidate.withinAllowance - base.withinAllowance];
  if (base.withinPreferences !== undefined)
    differences.push(candidate.withinPreferences! - base.withinPreferences);
  return Math.min(...differences) < base.unknown ? -1 : Number(Math.max(...differences) > base.unknown);
}

type Evidence = { stress: Report; ensemble?: Report };

export function moreRobust(candidate: Evidence, base: Evidence) {
  if (!candidate.stress.met || candidate.ensemble?.met === 0 || !!candidate.ensemble !== !!base.ensemble) return false;
  const stress = improvement(candidate.stress, base.stress);
  const ensemble = candidate.ensemble && base.ensemble ? improvement(candidate.ensemble, base.ensemble) : 0;
  return stress >= 0 && ensemble >= 0 && stress + ensemble > 0;
}

export function assessStage(plan: Plan, midnight: number, members?: WeatherField[], signal?: AbortSignal, hardDeadline = false) {
  const evaluate = (route: Route) => {
    signal?.throwIfAborted();
    const stress = report(stressTest(route, plan.replay).results, plan, midnight, hardDeadline);
    const ensemble = members?.length ? report(members.map((field, id) =>
      replayRoute(route, { ...plan.replay, field }, { label: String(id) })), plan, midnight, hardDeadline) : undefined;
    return { stress, ensemble };
  };
  const reports = new Map<Route, ReturnType<typeof evaluate>>();
  function check(route: Route) {
    if (!reports.has(route)) reports.set(route, evaluate(route));
    return reports.get(route)!;
  }
  if (!plan.preferred) return [];
  const options = [...plan.options];
  let choice = plan.preferred;
  const candidates = [...plan.ensembleCandidates];
  // A low-exposure route can be pruned before replay. Search once more
  // with headroom for binding stress limits, keeping the real forecast,
  // propulsion, current and crew model unchanged.
  const baseline = check(choice);
  const { trip, forecast, propulsion, manoeuvres, currents, comfort, grid, model } = plan.replay;
  const windLimit = trip.windLimit - (baseline.stress.issues.some(i => i.reason === "wind") ? stressMargins.wind : 0);
  const waveLimit = trip.waveLimit - (baseline.stress.issues.some(i => i.reason === "waves") ? stressMargins.waves : 0);
  if (forecast && windLimit > 0 && waveLimit > 0 &&
      (windLimit < trip.windLimit || waveLimit < trip.waveLimit)) {
    const buffered = planTrip({ ...trip, windLimit, waveLimit }, 0, forecast,
      propulsion, manoeuvres, currents, comfort, grid, model);
    for (const { route } of buffered.options)
      if (route.arrival <= plan.arrivalCutoff + 1e-8) candidates.push(route);
  }
  for (const route of candidates) {
    if (route === choice) continue;
    if (moreRobust(check(route), check(choice))) choice = route;
  }
  const alternative = choice !== plan.preferred ? choice : undefined;
  if (alternative && !options.some(o => o.route === alternative))
    options.push({ label: "More robust within allowance", route: alternative });
  return options.map(option => ({ ...option, robustAlternative: option.route === alternative,
    uncertainty: check(option.route) }));
}
