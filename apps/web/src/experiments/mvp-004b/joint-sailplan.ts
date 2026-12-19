import { compareSailplans, limits } from "../mvp-004a/sailplan";

type ParentFixture = Parameters<typeof compareSailplans>[0];
type Scheduler = ReturnType<typeof compareSailplans>;
type Completed = NonNullable<Scheduler["completeAlternatives"]>[number];
type Point = { eastNm: number; northNm: number };
type Corridor = { id: string; waypoints: readonly Point[] };
type Fixture = Omit<ParentFixture, "legs"> & {
  corridors: readonly Corridor[];
  periods: ParentFixture["legs"][number]["periods"];
};

export const jointLimits = {
  routes: 3,
  invocations: 6,
  retainedComplete: 6 * limits.candidates,
  candidates: 6 * limits.candidates,
  weatherSamples: 6 * limits.weatherSamples,
  comparisonCandidates: 3 * limits.candidates,
} as const;

const pointValid = (point: Point) => point &&
  Number.isFinite(point.eastNm) && Math.abs(point.eastNm) <= 1000 &&
  Number.isFinite(point.northNm) && Math.abs(point.northNm) <= 1000;
const samePoint = (a: Point, b: Point) => a.eastNm === b.eastNm && a.northNm === b.northNm;

function geometry(corridors: readonly Corridor[]) {
  if (!Array.isArray(corridors) || corridors.length < 2 || corridors.length > jointLimits.routes)
    throw new RangeError("Expected two or three synthetic corridors");
  const ids = new Set<string>();
  const routes = (corridors as readonly Corridor[]).map(route => {
    if (!route || typeof route.id !== "string" || !route.id || route.id.length > 32 || ids.has(route.id) ||
        !Array.isArray(route.waypoints) || route.waypoints.length < 2 || route.waypoints.length > limits.legs + 1 ||
        !route.waypoints.every(pointValid))
      throw new RangeError("Invalid synthetic corridor");
    ids.add(route.id);
    const points = route.waypoints as readonly Point[];
    const start = points[0], end = points[points.length - 1];
    if (samePoint(start, end)) throw new RangeError("Corridor endpoints must differ");
    const legs = points.slice(1).map((point, index) => {
      const east = point.eastNm - points[index].eastNm;
      const north = point.northNm - points[index].northNm;
      const distanceNm = Math.hypot(east, north);
      if (distanceNm < 0.01 || distanceNm > 100) throw new RangeError("Invalid synthetic corridor leg length");
      const courseDeg = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
      return { distanceNm, courseDeg };
    });
    return { id: route.id, start, end, legs, distanceNm: legs.reduce((sum, leg) => sum + leg.distanceNm, 0) };
  });
  const first = routes[0];
  if (routes.some(route => !samePoint(route.start, first.start) || !samePoint(route.end, first.end)))
    throw new RangeError("Synthetic corridors must share endpoints");
  return routes;
}

/** Keep all equal-objective ties in input order. Later arrivals need strictly lower workload. */
export function paretoSchedules<T extends { arrivalMinute: number; workload: number }>(candidates: readonly T[]): T[] {
  if (candidates.length > jointLimits.comparisonCandidates ||
      candidates.some(row => !Number.isFinite(row.arrivalMinute) || !Number.isFinite(row.workload)))
    throw new RangeError("Invalid or oversized Pareto comparison");
  const sorted = [...candidates].sort((a, b) => a.arrivalMinute - b.arrivalMinute || a.workload - b.workload);
  let minWorkload = Infinity;
  let minArrival = Infinity;
  return sorted.filter(row => {
    if (row.workload < minWorkload) {
      minWorkload = row.workload;
      minArrival = row.arrivalMinute;
      return true;
    }
    return row.workload === minWorkload && row.arrivalMinute === minArrival;
  });
}

function summarize(route: { id: string; distanceNm: number }, schedule: Completed, departureMinute: number) {
  return { ...schedule, routeId: route.id, distanceNm: route.distanceNm,
    averageKn: 60 * route.distanceNm / (schedule.arrivalMinute - departureMinute),
    configurations: schedule.legs.map(leg => leg.configuration) };
}

function validateForecast(periods: Fixture["periods"]) {
  if (!Array.isArray(periods) || periods.length > limits.forecastPeriodsPerLeg)
    throw new RangeError("Invalid shared forecast size");
  let previous = 0;
  for (const period of periods as Fixture["periods"]) {
    if (!period || !Number.isInteger(period.untilMinute) || period.untilMinute <= previous ||
        period.untilMinute > limits.minutes ||
        (period.weather !== null && (!period.weather || !Number.isFinite(period.weather.windKn) ||
          period.weather.windKn < 0 || period.weather.windKn > 100 ||
          !Number.isFinite(period.weather.windFromDeg) || period.weather.windFromDeg < 0 ||
          period.weather.windFromDeg >= 360)))
      throw new RangeError("Invalid shared forecast period");
    previous = period.untilMinute;
  }
}

export function compareCorridors(fixture: Fixture) {
  const routes = geometry(fixture.corridors);
  validateForecast(fixture.periods);
  // One uniform wind model. All waypoints and sailing minutes look up the same
  // forecast by clock time. The scheduler derives TWA from each leg's course.
  const evaluate = (equipment: ParentFixture["equipment"]) => {
    const results = routes.map(route => {
      const { completeAlternatives, ...result } = compareSailplans({
        departureMinute: fixture.departureMinute, initial: fixture.initial, clearForedeck: fixture.clearForedeck,
        equipment, legs: route.legs.map(leg => ({ ...leg, periods: fixture.periods })),
      }, { includeComplete: true });
      const { id, distanceNm, legs } = route;
      return { id, distanceNm, legs, result,
        complete: (completeAlternatives ?? []).map(schedule => summarize(route, schedule, fixture.departureMinute)),
        fixed: result.fixed.status === "complete" ? summarize(route, result.fixed, fixture.departureMinute) : result.fixed };
    });
    const candidates = results.flatMap(route => route.complete);
    const frontier = paretoSchedules(candidates);
    return {
      routes: results,
      frontier,
      fastestEvaluated: frontier[0],
      lowestWorkload: frontier.find(row => row.workload === frontier.at(-1)?.workload),
      incomplete: results.some(route => route.result.truncated || route.result.unknownBranches > 0),
    };
  };
  const withInventory = evaluate(fixture.equipment);
  const withoutPole = evaluate(fixture.equipment.filter(item => item !== "pole"));
  const invocations = [...withInventory.routes, ...withoutPole.routes];
  return { withInventory, withoutPole, processing: {
    invocations: invocations.length,
    candidates: invocations.reduce((sum, route) => sum + route.result.candidates, 0),
    weatherSamples: invocations.reduce((sum, route) => sum + route.result.weatherSamples, 0),
    retainedComplete: invocations.reduce((sum, route) => sum + route.complete.length, 0),
  } };
}
