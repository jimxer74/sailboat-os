import { corridor, CorridorError, PointConflict } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { baselineFor, EXTRA_MINUTES, lowerBoundNm, ROUTING_CASES, toLatLon, TRIP, UNIFORM_FIELD, validateRoute } from "./ionian-routing-fixtures.ts";

type Region = "Mediterranean" | "Baltic" | "Atlantic" | "Synthetic";
type Expected = "route" | "Departure" | "Arrival" | "unknown" | "too-long" | "too-close" | "deadline" | "gap" | "waves";
type Scenario = {
  id: string;
  region: Region;
  points: readonly (readonly [number, number])[];
  expected: readonly [Expected, Expected];
  control?: "deadline" | "gap" | "waves";
};

// Unverified offline probes. Unknown coverage is a capability gap even when
// the coarse world map returns geometry. Keep it out of the route count.
const ionian = ROUTING_CASES.map((item): Scenario => {
  function expected(reverse: boolean) {
    const base = baselineFor(item.id, reverse);
    return base.outcome === "route" ? "route" : base.endpoint;
  }
  return { id: item.id, region: "Mediterranean", points: item.points, expected: [expected(false), expected(true)] };
});
const crossing = [[39.2, 20.1], [39.2, 20.22]] as const;
export const scenarios: Scenario[] = [
  ...ionian,
  { id: "turku-nauvo", region: "Baltic", points: [[60.4, 22.17], [60.2, 21.9]], expected: ["unknown", "unknown"] },
  { id: "helsinki-tallinn", region: "Baltic", points: [[59.97, 24.9], [59.55, 24.76]], expected: ["unknown", "unknown"] },
  { id: "algarve-offshore", region: "Atlantic", points: [[36.9, -9], [36.8, -9.5]], expected: ["unknown", "unknown"] },
  { id: "portugal-madeira", region: "Atlantic", points: [[37, -9], [32.7, -16.5]], expected: ["too-long", "too-long"] },
  { id: "canaries-cape-verde", region: "Atlantic", points: [[27.7, -16.7], [17, -25]], expected: ["too-long", "too-long"] },
  { id: "coincident", region: "Synthetic", points: [crossing[0], crossing[0]], expected: ["too-close", "too-close"] },
  ...(["deadline", "waves", "gap"] as const).map((control): Scenario => ({
    id: "control-" + control, region: "Synthetic", points: crossing, control, expected: [control, control],
  })),
];

export async function evaluateScenario(item: Scenario, reverse: boolean) {
  const started = performance.now();
  const points = item.points.map(toLatLon);
  if (reverse) points.reverse();
  const start = points[0], end = points.at(-1)!, via = points.slice(1, -1);
  const requiredNm = lowerBoundNm(points);
  const expected = item.expected[reverse ? 1 : 0];
  const finish = (actual: string, issues: string[] = [], shortestNm?: number, turns?: number) => ({
    region: item.region, id: item.id, reverse, expected, actual, issues,
    status: actual !== expected || issues.length ? "failed" :
      actual === "unknown" || actual === "too-long" ? "unsupported" : actual === "route" ? "routed" : "rejected",
    requiredNm, shortestNm, turns, ratio: shortestNm && requiredNm ? shortestNm / requiredNm : undefined,
    ms: performance.now() - started,
  });
  try {
    const grid = await corridor(start, end, via);
    if (!grid.coverage.covered) return finish("unknown", grid.coverage.reason ? [] : ["missing coverage reason"]);
    const trip = { ...TRIP, arriveBy: item.control === "deadline" ? 7 : TRIP.arriveBy };
    const plan = planTrip(trip, EXTRA_MINUTES, () => item.control === "gap" ? null :
      { ...UNIFORM_FIELD, wave: item.control === "waves" ? 5 : UNIFORM_FIELD.wave }, "fixed", false, undefined, undefined, grid);
    if (!plan.options.length) {
      const reasons = plan.failure?.reasons.filter(r => r !== "land") ?? [];
      return finish(reasons.join("+") || "empty");
    }
    const issues = plan.options.flatMap(({ route }) => {
      const problems = validateRoute(grid, route, { start, end, via }, trip).map(p => p.code);
      if (route.peakWave > trip.waveLimit || route.peakWind > trip.windLimit) problems.push("weather-limit");
      return problems;
    });
    const shortest = Math.min(...plan.options.map(o => o.route.miles));
    return finish("route", issues, shortest, grid.route.filter(v => v.kind === "turn").length);
  } catch (error) {
    if (error instanceof PointConflict) return finish(error.index === 0 ? "Departure" : error.index === points.length - 1 ? "Arrival" : "Waypoint");
    if (error instanceof CorridorError) return finish(error.code);
    return finish("error", [String(error)]);
  }
}

export async function geographyReport() {
  const rows: Awaited<ReturnType<typeof evaluateScenario>>[] = [];
  for (const item of scenarios) for (const reverse of [false, true]) rows.push(await evaluateScenario(item, reverse));
  const summary = [...new Set(scenarios.map(s => s.region))].map(region => {
    const group = rows.filter(r => r.region === region);
    const count = (status: string) => group.filter(r => r.status === status).length;
    return { region, cases: group.length / 2, directions: group.length, routed: count("routed"),
      rejected: count("rejected"), unsupported: count("unsupported"), failed: count("failed") };
  });
  return { summary, rows };
}
