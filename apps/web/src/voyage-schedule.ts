import { highlights } from "./voyage-options";
import { daylight, daylightLeg, type Restrictions } from "./voyage-restrictions";
import { assessStage } from "./voyage-uncertainty";
import { ensembleFields } from "./voyage-ensemble";
import type { Comfort } from "./voyage-comfort";
import { hasDirections, hour, type Forecast } from "./ionian-forecast";
import type { Corridor } from "./voyage-corridor";
import { planTrip } from "./voyage-planner";
import { currentField, forecastField } from "./voyage-weather";
import { polar, validPolar, type PolarTable } from "./voyage-polar";

type Instant = { utc: string };
type Timing = Restrictions & {
  departure?: Instant;
  arrival?: Instant;
  window?: { earliest: Instant; latest: Instant };
  now?: number;
  signal?: AbortSignal;
};
type Drive = { kind: "fixed"; motorKn: number } | { kind: "sail"; polar?: PolarTable } |
  { kind: "fallback"; motorKn: number; minSailingKn: number; polar?: PolarTable };
export type ScheduleRequest = Timing & (
  { weather: "off"; speed: number } |
  { weather: "forecast"; batch?: Forecast[]; propulsion: Drive; windLimit: number; waveLimit: number;
    currents?: boolean; allowTurns?: boolean; comfort?: Comfort; extraMinutes?: number }
);

export class ScheduleError extends Error {
  constructor(readonly code: "missing-forecast" | "beyond-forecast" | "invalid-time" | "invalid-model" |
    "no-passage" | "unknown-coverage" | "forecast-gap", message: string, readonly horizonUtc?: string, readonly reasons?: readonly string[]) {
    super(message);
  }
}

const minute = hour / 60;
const day = 24 * hour;
const iso = (ms: number) => new Date(Math.round(ms)).toISOString();
export function instant({ utc }: Instant) {
  const ms = Date.parse(utc);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::00(?:\.000)?)?Z$/.test(utc) ||
      !Number.isFinite(ms) || iso(ms).slice(0, 16) !== utc.slice(0, 16))
    throw new ScheduleError("invalid-time", "Use an ISO UTC time at a whole minute.");
  return ms;
}

export function forecastHorizon(batch: Forecast[], currents = false) {
  let last = -Infinity;
  for (const f of batch) for (const [t, value] of f.wind.values) {
    if (value == null || f.waves.values.get(t) == null || !hasDirections(f, t)) continue;
    const flow = f.current?.values.get(t);
    if (currents && (flow == null || (flow !== 0 && f.current?.direction?.get(t) == null))) continue;
    last = Math.max(last, t);
  }
  if (!Number.isFinite(last)) throw new ScheduleError("missing-forecast", "No usable forecast hours for the requested fields.");
  return last;
}

function timing(departure: number, arrival: number, deadline?: number) {
  return { departureUtc: iso(departure), arrivalUtc: iso(arrival),
    marginMinutes: deadline === undefined ? undefined : (deadline - Math.round(arrival)) / minute };
}

const validSpeed = (n: number) => Number.isFinite(n) && n >= 2 && n <= 10;

// Search departure instants independently. Weather feasibility need not be monotonic.
// The original planTrip API remains available for explicitly simulated bench runs.
export async function planPassage(grid: Corridor, request: ScheduleRequest) {
  return searchPassage(grid, request);
}

// Interactive advisory searches can bound expensive reverse scans. Strict
// schedule callers retain the original one-minute search.
export async function searchPassage(grid: Corridor, request: ScheduleRequest, bounded = false, originalHeight?: number) {
  if (request.minWavePeriodS !== undefined && !(Number.isFinite(request.minWavePeriodS) && request.minWavePeriodS > 0))
    throw new ScheduleError("invalid-model", "Minimum wave period must be positive.");
  const now = request.now ?? Date.now();
  const afterNow = Math.ceil(now / minute) * minute;
  const exact = request.departure && instant(request.departure);
  const deadline = request.arrival && instant(request.arrival);
  const reverse = exact === undefined && deadline !== undefined;
  const first = exact ?? (request.window ? instant(request.window.earliest) : afterNow);
  const last = exact ?? (request.window ? instant(request.window.latest) : deadline ?? first);
  if (!Number.isFinite(now) || (!request.departure && !request.arrival && !request.window) ||
      (request.departure && request.window) || first < afterNow || last < first || (request.window && last - first > 5 * day) ||
      (deadline !== undefined && deadline <= first))
    throw new ScheduleError("invalid-time", "Choose a future departure or ordered UTC window of up to five days and a later arrival.");
  if (!grid.coverage.covered) throw new ScheduleError("unknown-coverage", grid.coverage.reason ?? "Unknown coastline coverage.");
  let reasons: readonly string[] | undefined;
  const noPassage = () => new ScheduleError("no-passage", "No evaluated departure met the passage limits and time window.", undefined, reasons);
  request.signal?.throwIfAborted();

  if (request.weather === "off") {
    if (!validSpeed(request.speed)) throw new ScheduleError("invalid-model", "Enter a fixed speed of 2–10 kn.");
    const duration = Math.round(grid.routeNm / request.speed * hour);
    let depart = reverse ? Math.min(last, Math.floor((deadline! - duration) / minute) * minute) : first;
    if (request.noNightArrival || request.noNightSailing) {
      for (; depart >= first && depart <= last; depart += reverse ? -minute : minute) {
        if (deadline !== undefined && depart + duration > deadline) break;
        if (request.noNightArrival && !daylight(grid.route.at(-1)!.position, depart + duration)) {
          reasons = ["night-arrival"];
          continue;
        }
        let at = depart;
        if (request.noNightSailing && grid.legs.some(l => {
          const start = at;
          at += l.nm / request.speed * hour;
          return !daylightLeg(l.from, l.to, start, at);
        })) {
          reasons = ["night"];
          continue;
        }
        break;
      }
    }
    if (depart > last || depart < first || (deadline !== undefined && depart + duration > deadline)) throw noPassage();
    return { weatherUsed: false as const, ...timing(depart, depart + duration, deadline), miles: grid.routeNm,
      legs: grid.legs.map(leg => ({ ...leg, hours: leg.nm / request.speed })) };
  }

  const { batch, propulsion: drive, currents, windLimit, waveLimit } = request;
  if (!batch?.length || (currents && batch.some(f => !f.current))) throw new ScheduleError("missing-forecast", "Download a matching forecast before planning.");
  if (request.extraMinutes !== undefined && (!Number.isFinite(request.extraMinutes) || request.extraMinutes < 0))
    throw new ScheduleError("invalid-model", "Check the crew's arrival flexibility.");
  const horizon = forecastHorizon(batch, currents);
  const beyond = () => new ScheduleError("beyond-forecast", "Requested time exceeds the downloaded forecast.", iso(horizon));
  if (last > horizon || (deadline !== undefined && deadline > horizon)) throw beyond();
  const table = drive.kind === "fixed" ? undefined : drive.polar ?? polar;
  if ((table && !validPolar(table)) || (drive.kind !== "sail" && !validSpeed(drive.motorKn)) ||
      (drive.kind === "fallback" && !(drive.minSailingKn >= .5 && drive.minSailingKn <= 10)) ||
      ![windLimit, waveLimit].every(n => Number.isFinite(n) && n > 0))
    throw new ScheduleError("invalid-model", "Check speed, polar, fallback threshold and weather limits.");

  const model = drive.kind === "fallback" ? drive : { polar: table };
  // The legacy fixed-speed field is unused for sail-only progress.
  const speed = drive.kind === "sail" ? 5 : drive.motorKn;
  let gap = false, exhausted = false;
  let nextYield = performance.now() + 40;
  const fields = new Map<number, { weather: ReturnType<typeof forecastField>; flow?: ReturnType<typeof currentField> }>();
  const end = deadline ?? horizon;
  // Bound the reverse scan by the greatest possible ground speed. The
  // north/south distance is always a lower bound. For ordinary grid legs
  // also include east/west travel using the smallest possible cosine.
  let maxCurrent = 0;
  if (currents) for (const f of batch) for (const value of f.current?.values.values() ?? []) {
    if (value !== null) maxCurrent = Math.max(maxCurrent, value);
  }
  const maxSail = table ? Math.max(...table.rows.map(row => Math.max(...row.speeds))) : 0;
  const maxSpeed = Math.max(maxSail, drive.kind === "sail" ? 0 : drive.motorKn) + maxCurrent;
  if (maxSpeed <= 0) throw noPassage();
  const minimumNm = grid.sections.reduce((sum, section) => {
    const { a, b } = section;
    const extreme = Math.max(Math.abs(a.latitude), Math.abs(b.latitude)) + Math.abs(section.east) / 4;
    const scale = (drive.kind !== "fixed" && request.allowTurns) || extreme >= 90 ? 0 : Math.cos(extreme * Math.PI / 180);
    return sum + 60 * Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * scale);
  }, 0);
  const latestPossible = Math.min(last, Math.floor(end / minute - minimumNm * 60 / maxSpeed + 1e-8) * minute);
  if (latestPossible < first) {
    if (deadline === undefined) throw beyond();
    throw noPassage();
  }
  const steps = Math.round((latestPossible - first) / minute);
  const stride = bounded ? Math.max(1, Math.ceil(steps / 8)) : 1;
  for (let i = 0; i <= Math.ceil(steps / stride); i++) {
    const offset = Math.min(steps, i * stride) * minute;
    const t = reverse ? latestPossible - offset : first + offset;
    if (t >= end) { exhausted ||= t >= horizon; continue; }
    if (performance.now() >= nextYield) {
      await new Promise(resolve => setTimeout(resolve, 0));
      nextYield = performance.now() + 40;
    }
    request.signal?.throwIfAborted();
    const midnight = Math.floor(t / day) * day;
    if (!fields.has(midnight)) fields.set(midnight, {
      weather: forecastField(batch, midnight, now, grid.position),
      flow: currents ? currentField(batch, midnight, now, grid.position) : undefined,
    });
    const { weather, flow } = fields.get(midnight)!;
    const earliest = (t - midnight) / hour;
    const arriveBy = Math.min((end - midnight) / hour, 120 - 1 / 3600);
    const rules = { midnight, referenceHeight: originalHeight ?? waveLimit, minWavePeriodS: request.minWavePeriodS,
      noNightSailing: request.noNightSailing, noNightArrival: request.noNightArrival };
    if (rules.noNightSailing && !daylight(grid.position(0, 4), t)) {
      reasons = ["night"];
      continue;
    }
    const plan = planTrip({ rules, earliest, latest: earliest, speed, arriveBy, windLimit, waveLimit },
      request.extraMinutes ?? 0, weather, drive.kind, request.allowTurns, flow, request.comfort, grid, model);
    const route = plan.preferred;
    if (route) {
      const assess = (signal?: AbortSignal) => {
        signal?.throwIfAborted();
        const members = batch[0].members ? ensembleFields(batch, midnight, now, grid.position) : undefined;
        const hardDeadline = deadline !== undefined && midnight + Math.round(arriveBy * hour) === deadline;
        return assessStage(plan, midnight, members, signal, hardDeadline);
      };
      return { weatherUsed: true as const, ...timing(t, midnight + route.arrival * hour, deadline), assess,
        highlights(signal?: AbortSignal) {
          const rows = assess(signal).map(o => ({ ...o, departureUtc: iso(t), arrivalUtc: iso(midnight + o.route.arrival * hour),
            positions: [grid.position(0, 4), ...o.route.legs.map(l => grid.position(l.endPoint.row, l.endPoint.lane))] }));
          return highlights(rows, rows.find(o => o.route === route)!, rows.find(o => o.robustAlternative),
            drive.kind === "fallback", iso(Math.min(end, midnight + plan.arrivalCutoff * hour)));
        },
        miles: route.miles, route, plan, midnightUtc: iso(midnight), horizonUtc: iso(horizon),
        polarSource: drive.kind === "fixed" ? undefined : drive.polar ? "provided" : "example" };
    }
    reasons = plan.failure && [...plan.failure.reasons, ...plan.failure.restrictions];
    gap ||= !!plan.failure?.reasons.includes("gap");
    exhausted ||= end === horizon && !!plan.failure?.reasons.includes("deadline");
  }
  if (exhausted) throw beyond();
  if (gap) throw new ScheduleError("forecast-gap", "Forecast coverage was incomplete along the passage.");
  throw noPassage();
}
