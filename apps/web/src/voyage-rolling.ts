import { cacheAge, hour, parseBatch, type Point } from "./ionian-forecast";
import { corridor, maxWaypoints, type Corridor } from "./voyage-corridor";
import { planPassage, ScheduleError, type ScheduleRequest } from "./voyage-schedule";
import { samplingPoints } from "./voyage-weather";

type Voyage = {
  destination: Point;
  via: Point[];
  clearance: number;
  planningKn: number;
  stageHours: number;
};
type Update = { position: Point; fixMs: number; passed: number };
type Progress = { voyage: Voyage; fixMs: number; passed: number };
type Controls = Pick<Extract<ScheduleRequest, { weather: "forecast" }>,
  "propulsion" | "windLimit" | "waveLimit" | "allowTurns" | "currents" | "signal" | "comfort" | "extraMinutes" | "noNightSailing" | "noNightArrival" | "minWavePeriodS">;

// Cut only on a checked preview segment. Rebuild and recheck the shorter
// corridor so it receives its own forecast stations and approach search.
function split(full: Corridor, budget: number) {
  let left = budget;
  const via: Point[] = [];
  for (const [i, vertex] of full.route.entries()) {
    if (!i) continue;
    // Snap to a nearby preview vertex to avoid a zero-length last leg at
    // an exact waypoint or a tiny artificial leg immediately after one.
    if (left <= vertex.nm + .11) {
      if (left >= vertex.nm - .11) {
        if (vertex.kind === "arrival") return undefined;
        return { target: vertex.position, via, preview: full.route.slice(i).map(v => v.position) };
      }
      const a = full.route[i - 1].position, b = vertex.position;
      const f = left / vertex.nm;
      const target = { latitude: a.latitude + f * (b.latitude - a.latitude),
        longitude: a.longitude + f * (b.longitude - a.longitude) };
      return { target, via, preview: [target, ...full.route.slice(i).map(v => v.position)] };
    }
    left -= vertex.nm;
    if (vertex.kind === "waypoint") via.push(vertex.position);
  }
  return undefined;
}

// Progress is confirmed by the caller. Never infer passed waypoints from a
// predicted ETA, a nearby fix or the previous stage's synthetic endpoint.
export async function prepareStage(input: Voyage | Progress, update: Update) {
  const prior = "voyage" in input ? input : undefined;
  const voyage = structuredClone("voyage" in input ? input.voyage : input);
  const { passed, fixMs } = update;
  if (!Number.isSafeInteger(fixMs) || fixMs <= (prior?.fixMs ?? 0) ||
      !Number.isInteger(passed) || passed < (prior?.passed ?? 0) || passed > voyage.via.length ||
      voyage.via.length > maxWaypoints || !(voyage.planningKn >= 2 && voyage.planningKn <= 10) ||
      !(voyage.stageHours > 0 && voyage.stageHours <= 96))
    throw new RangeError("Check fix order, confirmed waypoint count, planning speed and stage hours.");
  const start = { ...update.position };
  const full = await corridor(start, voyage.destination, voyage.via.slice(passed), voyage.clearance);
  if (!full.coverage.covered) throw new ScheduleError("unknown-coverage", full.coverage.reason!);
  // Limit station spacing within the 93-point budget. Time and speed only
  // size the forecast request. Actual progress is evaluated by planPassage.
  const budget = Math.min(460, voyage.planningKn * voyage.stageHours);
  const cut = split(full, budget);
  const grid = cut ? await corridor(start, cut.target, cut.via, voyage.clearance) : full;
  if (!grid.coverage.covered) throw new ScheduleError("unknown-coverage", grid.coverage.reason!);
  return { progress: { voyage, fixMs, passed }, grid, points: samplingPoints(grid.position),
    remainder: cut ? { weather: "unknown" as const, preview: cut.preview } : undefined };
}

type Stage = Awaited<ReturnType<typeof prepareStage>>;

function track(grid: Corridor, legs: { endPoint: { row: number; lane: number } }[]) {
  return [grid.position(0, 4), ...legs.map(({ endPoint: p }) => grid.position(p.row, p.lane))];
}

// Accept the serialized download, binding its URLs to this exact station grid.
// There is no implicit network call, simulated tail or automatic steering.
export async function routeStage(stage: Stage, serialized: string, controls: Controls, now = Date.now()) {
  controls.signal?.throwIfAborted();
  const { grid, progress, remainder } = stage;
  const batch = parseBatch(JSON.parse(serialized), samplingPoints(grid.position), true, 5);
  const retrieved = batch[0].retrieved;
  if (!Number.isFinite(now) || now < progress.fixMs || now - progress.fixMs >= hour)
    throw new ScheduleError("invalid-time", "Use a current position fix less than an hour old.");
  if (retrieved > now || now - retrieved >= cacheAge)
    throw new ScheduleError("missing-forecast", "Refresh the expired or future-dated forecast.");
  const departure = { utc: new Date(Math.ceil(now / 60000) * 60000).toISOString() };
  const result = await planPassage(grid, { ...controls, noNightArrival: remainder ? false : controls.noNightArrival, weather: "forecast", batch, now, departure });
  if (!result.weatherUsed) throw new Error("Weather evaluation required.");
  const midnight = Date.parse(result.midnightUtc);
  const options = result.assess(controls.signal);
  const review = Math.min(retrieved + cacheAge, Date.parse(result.horizonUtc),
    ...options.map(o => midnight + Math.round(o.route.arrival * hour)));
  return { status: remainder ? "partial" as const : "complete" as const,
    windLimit: controls.windLimit, waveLimit: controls.waveLimit, currents: !!controls.currents,
    comfort: controls.comfort, propulsion: controls.propulsion.kind,
    cutoffUtc: new Date(Math.min(Date.parse(result.horizonUtc), midnight + Math.round(result.plan.arrivalCutoff * hour))).toISOString(),
    reviewByUtc: new Date(review).toISOString(), retrievedUtc: new Date(retrieved).toISOString(),
    stageArrivalUtc: result.arrivalUtc, horizonUtc: result.horizonUtc, departureUtc: result.departureUtc,
    midnightUtc: result.midnightUtc, coverageGap: result.plan.coverageGap,
    options: options.map(({ label, route, robustAlternative, uncertainty }) => ({
      robustAlternative, uncertainty,
      label, route, preferred: route === result.route, positions: track(grid, route.legs),
      stageArrivalUtc: new Date(midnight + Math.round(route.arrival * hour)).toISOString(),
    })), remainder, progress, polarSource: result.polarSource };
}
