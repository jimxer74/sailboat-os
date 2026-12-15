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
  arriveBy?: number;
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
  { id: "ibiza-mallorca", region: "Mediterranean", points: [[38.92, 1.52], [39.51, 2.63]], expected: ["route", "route"] },
  { id: "barcelona-ibiza", region: "Mediterranean", points: [[41.32, 2.22], [39.13, 1.55]], expected: ["route", "route"] },
  { id: "sardinia-sicily", region: "Mediterranean", points: [[39.1, 9.2], [38.22, 13.4]], arriveBy: 72, expected: ["route", "route"] },
  { id: "split-hvar", region: "Mediterranean", points: [[43.48, 16.42], [43.15, 16.43]], expected: ["route", "route"] },
  { id: "croatia-offshore", region: "Mediterranean", points: [[42.5, 16], [42.7, 16.2]], expected: ["route", "route"] },
  { id: "mykonos-naxos", region: "Mediterranean", points: [[37.43, 25.3], [37.11, 25.35]], expected: ["route", "route"] },
  { id: "gibraltar", region: "Mediterranean", points: [[36, -6.15], [36, -4.85]], expected: ["route", "route"] },
  { id: "cyprus-levant", region: "Mediterranean", points: [[34.6, 33.1], [33.9, 35.42]], expected: ["route", "route"] },
  { id: "alexandria-west", region: "Mediterranean", points: [[31.3, 29.88], [31.5, 28]], expected: ["route", "route"] },
  { id: "corsica-sardinia", region: "Mediterranean", points: [[41.36, 9.05], [41.18, 9.45]], expected: ["route", "route"] },
  { id: "ibiza-land", region: "Mediterranean", points: [[38.98, 1.4], [39.51, 2.63]], expected: ["Departure", "Arrival"] },
  { id: "cyprus-land", region: "Mediterranean", points: [[34.9, 33.2], [34.6, 33.1]], expected: ["Departure", "Arrival"] },
  { id: "turku-nauvo", region: "Baltic", points: [[60.4, 22.17], [60.2, 21.9]], expected: ["Arrival", "Departure"] },
  { id: "turku-nauvo-offshore", region: "Baltic", points: [[60.4, 22.17], [60.18, 21.92]], expected: ["route", "route"] },
  { id: "turku-aland", region: "Baltic", points: [[60.4, 22.17], [59.92, 19.93]], expected: ["route", "route"] },
  { id: "helsinki-tallinn", region: "Baltic", points: [[59.97, 24.9], [59.55, 24.76]], expected: ["route", "route"] },
  { id: "hanko-west", region: "Baltic", points: [[59.78, 22.92], [59.86, 22.25]], expected: ["route", "route"] },
  { id: "bornholm-crossing", region: "Baltic", points: [[55.1, 14.4], [55.1, 15.4]], expected: ["route", "route"] },
  { id: "stockholm-outer", region: "Baltic", points: [[59.9, 19.4], [59.45, 19.4]], expected: ["route", "route"] },
  { id: "gulf-of-finland", region: "Baltic", points: [[59.75, 23.5], [59.85, 24.5]], expected: ["route", "route"] },
  { id: "algarve-offshore", region: "Atlantic", points: [[36.9, -9], [36.8, -9.5]], expected: ["route", "route"] },
  { id: "lisbon-algarve", region: "Atlantic", points: [[38.65, -9.4], [37.05, -9.26]], expected: ["route", "route"] },
  { id: "madeira-porto-santo", region: "Atlantic", points: [[32.6, -16.88], [33.02, -16.34]], expected: ["route", "route"] },
  { id: "madeira-crossing", region: "Atlantic", points: [[32.75, -17.32], [32.75, -16.6]], expected: ["route", "route"] },
  { id: "madeira-land", region: "Atlantic", points: [[32.75, -17], [32.6, -16.8]], expected: ["Departure", "Arrival"] },
  { id: "madeira-canaries", region: "Atlantic", points: [[32.6, -16.88], [28.6, -16.15]], arriveBy: 72, expected: ["route", "route"] },
  { id: "tenerife-crossing", region: "Atlantic", points: [[28.3, -16.95], [28.3, -16.2]], expected: ["route", "route"] },
  { id: "tenerife-gran-canaria", region: "Atlantic", points: [[28.05, -16.4], [28.2, -15.58]], expected: ["route", "route"] },
  { id: "cape-verde-islands", region: "Atlantic", points: [[16.88, -25.1], [16.75, -24.86]], expected: ["route", "route"] },
  { id: "portugal-madeira", region: "Atlantic", points: [[37, -9], [32.7, -16.5]], arriveBy: 216, expected: ["route", "route"] },
  { id: "canaries-cape-verde", region: "Atlantic", points: [[27.7, -16.7], [17, -25]], arriveBy: 216, expected: ["route", "route"] },
  { id: "portugal-cape-verde", region: "Atlantic", points: [[37, -9], [17, -25]], expected: ["too-long", "too-long"] },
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
    const trip = { ...TRIP, arriveBy: item.control === "deadline" ? 7 : item.arriveBy ?? TRIP.arriveBy };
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
