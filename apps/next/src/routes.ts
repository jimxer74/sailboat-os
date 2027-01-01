/**
 * Calculated routes in the form that Compare and Inspect show.
 *
 * It reads what passage-planning worked out and works out nothing again: the engine hours are the calculated ones, the
 * limits are judged as for a passage idea, and a route that could not be followed to the end has no totals.
 */
import { turnDeg } from "./angle.js";
import { pointOfSail, MODELLED, type Trace } from "./distribution.js";
import type { OrderedMap } from "./study.js";
import type { Evidence } from "./evidence.js";
import { judgeTanks, judgeWeather, type Judged } from "./passage.js";
import { projectRoutes, type RouteProjection } from "./passage-planning/projection.js";
import type { ResourceRules } from "./resources.js";
import { storyOf, type SailStory } from "./sail-configurations.js";

/** What Compare and Inspect need from the calculation, on whatever water it was made. */
export type Routes = Omit<RouteProjection, "method" | "coordinates" | "search" | "byDeparture"> & {
  /** A supplied ordered path has no alternative-path search. */
  search?: RouteProjection["search"];
  ordered?: OrderedMap;
  /** For routes whose stretches have no names to read. */
  names?: Record<string, string>;
  /** Why there is no route, when more is known than that none is open. */
  trouble?: string | null;
  /** Options selected directly on the Plan map. */
  interactive?: boolean;
  actual?: { basis: string; chart(id: string, otherId: string | null): import("./study.js").ChartRoute | null };
  /** About these routes, for the information. */
  notes?: string[];
};
type Sample = RouteProjection["samples"][number];

/** What the crew chose to compare. The words are kept, so that a route that is gone can still be named. */
export type RouteChoice = { id: string; route: string; departure: number; /** The option on the map that it was before it was moved to another hour. */ option?: { id: string; departure: number } };
export type RouteOption = RouteChoice & {
  /** Only for a route that was followed to its end. */
  hour: Judged | null;
  problem: string | null;
  /** The crew's limits that are known to be broken, also when the rest is not known. */
  over: string[];
  distanceNm: number | null;
  /** As far as it was worked out. Null when not even the first stretch was. */
  trace: Trace | null;
  /** What is done with the sails on a route that was followed to its end. */
  sails?: SailStory | null;
  /** Known now, whatever can be said about the arrival. */
  low: { water: boolean; fuel: boolean };
};

/** The search is bounded but not free, so it runs again only when something it reads has changed. */
export function rememberRoutes(project: typeof projectRoutes = projectRoutes): (evidence: Evidence, rules: ResourceRules) => RouteProjection | null {
  let last: { key: string; routes: RouteProjection | null } | null = null;
  return (evidence, rules) => {
    if (!evidence.routePlanning) return null;
    const key = JSON.stringify([evidence.now, evidence.routePlanning, evidence.resources.water, evidence.resources.fuel, rules]);
    if (last?.key !== key) last = { key, routes: project(evidence, rules) };
    return last.routes;
  };
}

export const routeName = (routes: Routes, pathId: string): string => routes.names?.[pathId] ?? routes.search?.paths.find(({ id }) => id === pathId)?.edges.join(" → ") ?? pathId;
export const choiceOf = (routes: Routes, { id, pathId, departure }: Sample): RouteChoice => ({ id, route: routeName(routes, pathId), departure });

const PROBLEMS: Record<string, string> = {
  "forecast-missing": "No forecast received yet",
  "forecast-mismatch": "The last forecast is for another route",
  "forecast-expired": "Forecast expired",
  "forecast-gap": "No forecast",
  "forecast-overlap": "Two forecasts",
  "departure-past": "This time has passed",
  "polar-unavailable": "Boat speeds not known",
  "outside-polar": "Boat speed not known for this wind",
  "speed-unknown": "Boat speed not known",
  "current-unknown": "Current not known",
  "wind-unknown": "Wind not known",
  "cannot-sail-direct": "Cannot be sailed straight",
  "track-infeasible": "Cannot hold the course in this current",
  "heading-unresolved": "Heading could not be worked out",
  "encounter-bound": "Too many changes to work out",
  "duration-bound": "Too long to work out",
  "outside-sails": "No speeds for these sails in this wind",
  "no-time-to-change": "No time to reef before the stronger wind",
  "unsupported-change": "This change of sails is not known",
  "waves-unknown": "Waves not known",
  "sails-not-aboard": "These sails are not on board",
};
export const writeProblem = (reason: string): string => PROBLEMS[reason] ?? "The forecast cannot be used";

/** With figures only from the stretches that broke it. A place where the route stopped has none. */
export function breaches({ steps, limits }: Pick<Sample, "steps" | "limits">, criteria: RouteProjection["criteria"]): string[] {
  const at = (limit: string) => steps.filter((step) => step.limits.includes(limit));
  const write = (limit: string, name: string, value: (step: Sample["steps"][number]) => number | null, worst: (...values: number[]) => number, unit: string, allowed: number) => {
    if (!limits.includes(limit)) return [];
    const values = at(limit).flatMap((step) => value(step) ?? []);
    return [values.length ? `${name} ${worst(...values)} ${unit}, limit ${allowed}` : `${name} past your limit, ${allowed} ${unit}`];
  };
  return [
    ...write("Gust above limit", "Gusts", ({ gustKn }) => gustKn, Math.max, "kn", criteria.maxGustKn),
    ...write("Wave height above limit", "Waves", ({ waveM }) => waveM, Math.max, "m", criteria.maxWaveM),
    ...write("Short wave period", "Waves", ({ periodS }) => periodS, Math.min, "s apart", criteria.minPeriodS),
  ];
}

export function traceOfRoute({ departure, steps }: Pick<Sample, "departure" | "steps">): Trace | null {
  if (!steps.length) return null;
  const stepOf = (from: number) => steps.find((step) => step.from === from)!;
  return {
    departure,
    arrival: steps.at(-1)!.until,
    encounters: steps,
    ...(steps[0]!.sails ? { sailsOf: ({ from }: { from: number }) => stepOf(from).sails ?? null, assistedOf: ({ from }: { from: number }) => stepOf(from).propulsion === "assisted", steadiedOf: ({ from }: { from: number }) => stepOf(from).propulsion === "steadied" } : {}),
    sailOf: ({ from, windAngleDeg }) => (["motor", "steadied"].includes(stepOf(from).propulsion) ? MODELLED : pointOfSail(windAngleDeg)),
    windFromBowOf: ({ from, windAngleDeg }) => {
      const { headingDeg, windFromDeg } = stepOf(from);
      return windAngleDeg === null || windFromDeg === null ? null : turnDeg(headingDeg, windFromDeg);
    },
  };
}

/** One choice as it is worked out now. It is never replaced by another one. */
export function lookAtRoute(routes: Routes, choice: RouteChoice, when: (time: number) => string): RouteOption {
  const { water, fuel } = routes.currentTanks;
  const low = { water: water?.belowNow ?? false, fuel: fuel?.belowNow ?? false };
  const sample = routes.samples.find(({ id }) => id === choice.id);
  if (!sample) return { ...choice, hour: null, problem: "This route is not there any more", over: [], distanceNm: null, trace: null, low };
  const { estimate, failure, steps, limits, unknown, reserves } = sample;
  const over = breaches(sample, routes.criteria);
  const trace = traceOfRoute(sample);
  if (!estimate) {
    const problem = writeProblem(failure?.reason ?? "");
    return { ...choice, hour: null, problem: steps.length && failure?.at !== undefined ? `Not worked out after ${when(failure.at)}: ${problem.toLowerCase()}` : problem, over, distanceNm: null, trace, low };
  }
  const highest = (key: "windKn" | "gustKn" | "waveM") => {
    const values = steps.flatMap((step) => step[key] ?? []);
    return values.length ? Math.max(...values) : null;
  };
  const seen = { encounters: steps, limits, unknown, knownMax: { windKn: highest("windKn"), gustKn: highest("gustKn"), waveM: highest("waveM") } };
  const weather = judgeWeather(seen, routes.criteria);
  const tank = weather.level === "good" || weather.level === "catch" ? judgeTanks(reserves) : { catches: [], missing: [] };
  const [catches, missing] = [[...weather.catches, ...tank.catches], [...weather.missing, ...tank.missing]];
  if (routes.ordered || routes.actual) missing.push("Water and fuel reserves unavailable");
  const level = weather.level === "none" ? "none" : missing.length ? "unknown" : catches.length ? "catch" : "good";
  const hour: Judged = { departure: sample.departure, arrival: estimate.arrival, ...weather, level, catches, missing, change: null, motoringMs: Math.round(estimate.engineH * 60) * 60_000, sample: seen, reserves };
  return { ...choice, hour, problem: null, over, distanceNm: estimate.distanceNm, trace, low, sails: storyOf(steps) };
}

/** The same route at the time before or after, that is not compared already. */
export function stepRoute(routes: Routes, choice: RouteChoice, by: -1 | 1, taken: string | null): RouteChoice | null {
  const now = routes.samples.find(({ id }) => id === choice.id);
  if (!now) return null;
  const others = routes.samples.filter(({ id, pathId, departure, strategy }) => pathId === now.pathId && strategy === now.strategy && id !== taken && (by < 0 ? departure < now.departure : departure > now.departure)).sort((a, b) => a.departure - b.departure);
  const next = by < 0 ? others.at(-1) : others[0];
  return next ? { ...choiceOf(routes, next), ...(choice.option ? { option: choice.option } : {}) } : null;
}

const CUT = { paths: "there are more than 12", extensions: "there are too many ways", depth: "some have more than 12 legs" } as const;
/** What the crew has to know about all of them, or nothing. */
export function writeRoutesState({ search, forecastIssue, trouble }: Routes, withForecast: boolean): string[] {
  return [
    ...(trouble ? [trouble] : search?.status === "no-eligible-path" ? ["No route is open"] : []),
    ...(search?.truncated.length ? [`Not every route was looked at: ${search.truncated.map((reason) => CUT[reason]).join(", ")}`] : []),
    ...(withForecast && forecastIssue ? [writeProblem(forecastIssue)] : []),
  ];
}
