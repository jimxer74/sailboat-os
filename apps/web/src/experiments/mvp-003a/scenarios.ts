import { hour } from "../../ionian-forecast";
import type { Route } from "../../voyage-planner";
import { replayRoute } from "../../voyage-robustness";

const horizonHours = 48;
const maxLegs = 64;
const maxIntervalVisits = 80;
const maxWeatherSamples = 4096;

const scenarios = [
  { id: "baseline", label: "Unmodified baseline" },
  { id: "sustained", label: "Sustained wind +10 kn", wind: 10 },
  { id: "gust", label: "Gusts +10 kn", gust: 10 },
  { id: "combined-wind", label: "Sustained wind and gusts +10 kn each", wind: 10, gust: 10 },
  { id: "waves", label: "Significant wave height +1 m", waves: 1 },
  { id: "earlier", label: "Weather deterioration 3 h earlier", earlier: 3 },
] as const satisfies readonly (Parameters<typeof replayRoute>[2] & { id: string; gust?: number })[];

type Context = Parameters<typeof replayRoute>[1];
type GustSidecar = {
  source: "synthetic";
  cellId: string;
  midnightUtcMs: number;
  readings: readonly { endUtcMs: number; gustKn: number | null }[];
};

const validHour = (value: number) => Number.isFinite(value) && value >= 0 && value <= horizonHours;
const nonnegative = (value: number) => Number.isFinite(value) && value >= 0;

function plannedIntervals(route: Route) {
  if (!route.legs.length || route.legs.length > maxLegs ||
      !validHour(route.departure) || !validHour(route.arrival) || route.arrival <= route.departure)
    throw new RangeError("Route exceeds the synthetic fixture bounds");

  let previousEnd = route.departure;
  let visits = 0;
  const ranges = route.legs.map(leg => {
    if (!validHour(leg.start) || !validHour(leg.end) || leg.start !== previousEnd || leg.end <= leg.start ||
        !Number.isFinite(leg.endPoint.row) || !Number.isFinite(leg.endPoint.lane))
      throw new RangeError("Invalid planned leg in synthetic fixture");
    previousEnd = leg.end;
    const first = Math.floor(leg.start);
    const stop = Math.ceil(leg.end);
    visits += stop - first;
    return { first, stop };
  });
  if (previousEnd !== route.arrival || visits > maxIntervalVisits)
    throw new RangeError("Planned gust interval budget exceeded");

  const intervalEnds = new Set<number>();
  for (const { first, stop } of ranges) {
    for (let index = first; index < stop; index++) intervalEnds.add(index + 1);
  }
  return intervalEnds;
}

function readGusts(sidecar: GustSidecar) {
  const { midnightUtcMs, cellId, readings } = sidecar;
  if (sidecar.source !== "synthetic" || typeof cellId !== "string" || !cellId || cellId.length > 64 ||
      !Number.isSafeInteger(midnightUtcMs) || midnightUtcMs % (24 * hour) !== 0 ||
      !Number.isSafeInteger(midnightUtcMs + horizonHours * hour) ||
      !Array.isArray(readings) || readings.length > horizonHours)
    throw new RangeError("Invalid synthetic gust sidecar bounds");

  const gusts = new Map<number, number | null>();
  for (const { endUtcMs, gustKn } of readings) {
    const end = (endUtcMs - midnightUtcMs) / hour;
    if (!Number.isSafeInteger(endUtcMs) || !Number.isInteger(end) || end < 1 || end > horizonHours ||
        gusts.has(end) || (gustKn !== null && !nonnegative(gustKn)))
      throw new RangeError("Invalid or duplicate synthetic gust interval");
    gusts.set(end, gustKn);
  }
  return gusts;
}

function gustEnvelope(ends: ReadonlySet<number>, gusts: ReadonlyMap<number, number | null>,
    addedKn: number, advanceHours: number, cellId: string) {
  let peakKn: number | undefined;
  let covered = 0;
  for (const end of ends) {
    const value = gusts.get(end + advanceHours);
    if (value == null) continue;
    const perturbed = value + addedKn;
    peakKn = peakKn === undefined ? perturbed : Math.max(peakKn, perturbed);
    covered++;
  }
  return {
    basis: "original planned times at one assumed synthetic cell" as const,
    cellId,
    coverage: covered === 0 ? "unknown" : covered === ends.size ? "complete" : "partial",
    covered,
    required: ends.size,
    peakKn,
  };
}

/** Run fixed-route sensitivity replays with a separately labeled fixed-time gust envelope. */
export function runScenarios(route: Route, context: Context, sidecar: GustSidecar) {
  const gusts = readGusts(sidecar);
  const intervalEnds = plannedIntervals(route);
  let samples = 0;
  const boundedContext: Context = { ...context, field(row, lane, time) {
    if (++samples > maxWeatherSamples) throw new RangeError("Synthetic replay sample budget exceeded");
    if (!validHour(time)) return null;
    const weather = context.field(row, lane, time);
    if (weather && (!nonnegative(weather.wind) || !nonnegative(weather.wave)))
      throw new RangeError("Invalid synthetic wind or wave input");
    return weather;
  } };

  return scenarios.map(scenario => {
    const replay = replayRoute(route, boundedContext, scenario);
    const gust = gustEnvelope(intervalEnds, gusts, "gust" in scenario ? scenario.gust : 0,
      "earlier" in scenario ? scenario.earlier : 0, sidecar.cellId);
    const row = { scenario: { ...scenario }, departureHoursUtc: route.departure, gust,
      limitation: "Gust envelope uses the original planned times at one assumed cell. Retimed gust exposure and continuous spatial coverage are unknown." };
    if (replay.status !== "met") {
      return { ...row, status: replay.status, firstFailure: {
        reason: replay.reason, leg: replay.segment, legStartHoursUtc: replay.start,
      } };
    }
    return { ...row, status: "completed" as const, arrivalHoursUtc: replay.arrival,
      arrivalDeltaHours: replay.arrival - route.arrival, peakSustainedKn: replay.peakWind, peakHsM: replay.peakWave };
  });
}
