import { daylight, daylightLeg, periodConflict } from "./voyage-restrictions";
import { cacheAge, hour, type Forecast } from "./ionian-forecast";
import type { Corridor } from "./voyage-corridor";
import { instant, ScheduleError, searchPassage, type ScheduleRequest } from "./voyage-schedule";
import { previewWeather, samplingPoints } from "./voyage-weather";

type Request = Extract<ScheduleRequest, { weather: "forecast" }>;
const minute = 60000;
const iso = (ms: number) => new Date(Math.round(ms)).toISOString();
type Issue = "wind" | "waves" | "wind-gap" | "wave-gap" | "direction-gap" | "current-gap";
type Segment = { fromNm: number; toNm: number; startUtc: string; endUtc: string;
  wind: number | null; wave: number | null; issues: Issue[] };

function breaches(wind: number | null, wave: number | null, request: Request) {
  const issues: Issue[] = [];
  if (wind === null) issues.push("wind-gap");
  else if (wind > request.windLimit) issues.push("wind");
  if (wave === null) issues.push("wave-gap");
  else if (wave > request.waveLimit) issues.push("waves");
  return issues;
}

function peak(values: (number | null)[]) {
  let best: number | null = null;
  for (const value of values) if (value !== null && (best === null || best < value)) best = value;
  return best;
}

function summary(segments: Segment[]) {
  const gaps = segments.filter(s => s.issues.some(i => i.endsWith("-gap")));
  return { segments, wind: peak(segments.map(s => s.wind)), wave: peak(segments.map(s => s.wave)),
    issues: [...new Set(segments.flatMap(s => s.issues))],
    missingNm: gaps.reduce((sum, s) => sum + s.toNm - s.fromNm, 0), firstGapUtc: gaps[0]?.startUtc };
}

// Time the original checked chain. Preserve bends and waypoints. Sample within
// each leg at least hourly and every 5 NM, retaining gaps even between good cells.
function estimate(grid: Corridor, request: Request, speed: number, batch: Forecast[], now: number,
    cause: string) {
  const earliest = request.window ? instant(request.window.earliest) : Math.ceil(now / minute) * minute;
  const deadline = request.arrival && instant(request.arrival);
  const duration = grid.routeNm / speed * hour;
  const departure = request.departure ? instant(request.departure) : deadline === undefined ? earliest :
    Math.max(earliest, Math.min(request.window ? instant(request.window.latest) : Infinity,
      Math.floor((deadline - duration) / minute) * minute));
  const arrival = departure + duration;
  const segments: Segment[] = [];
  const violations = new Set<string>();
  if (request.noNightArrival && !daylight(grid.route.at(-1)!.position, arrival)) violations.add("night-arrival");
  let distance = 0;
  for (const { from, to, nm } of grid.legs) {
    if (request.noNightSailing && !daylightLeg(from, to, departure + distance / speed * hour,
      departure + (distance + nm) / speed * hour)) violations.add("night");
    const count = Math.max(1, Math.ceil(nm / Math.min(5, speed)));
    for (let i = 0; i < count; i++) {
      const fromNm = distance + nm * i / count, toNm = distance + nm * (i + 1) / count;
      const samples = [0, .5, 1].map(offset => {
        const f = (i + offset) / count;
        return previewWeather(batch, {
          latitude: from.latitude + f * (to.latitude - from.latitude),
          longitude: from.longitude + f * (to.longitude - from.longitude),
        }, Math.round(departure + (distance + nm * f) / speed * hour), !!request.currents);
      });
      if (samples.some(s => s.wave !== null && s.period !== null &&
        periodConflict(s.wave, s.period, request.waveLimit, request.minWavePeriodS))) violations.add("period");
      const issues = new Set(samples.flatMap(s => breaches(s.wind, s.wave, request)));
      if (samples.some(s => s.windFrom === null || s.waveFrom === null || s.period === null)) issues.add("direction-gap");
      if (request.currents && samples.some(s => s.current === null || (s.current !== 0 && s.currentToward === null)))
        issues.add("current-gap");
      segments.push({ fromNm, toNm, startUtc: iso(departure + fromNm / speed * hour),
        endUtc: iso(departure + toNm / speed * hour), issues: [...issues],
        wind: peak(samples.map(s => s.wind)), wave: peak(samples.map(s => s.wave)) });
    }
    distance += nm;
  }
  return { advisory: "estimate" as const, violations: [...violations], speed, cause, windLimit: request.windLimit, waveLimit: request.waveLimit,
    departureUtc: iso(departure), arrivalUtc: iso(arrival), miles: grid.routeNm,
    lateMinutes: deadline === undefined ? undefined : Math.max(0, (arrival - deadline) / minute),
    positions: grid.route.map(v => v.position), ...summary(segments) };
}

// Keep the strict API for ranking and replay. Advisory results deliberately
// have no preferred route or assess() computed against relaxed thresholds.
export async function planWithAdvisories(grid: Corridor, request: ScheduleRequest, referenceKn = 5) {
  if (request.weather === "off") return searchPassage(grid, request);
  request.signal?.throwIfAborted();
  const now = request.now ?? Date.now();
  const batch = request.batch ?? [];
  const usable = batch.length === samplingPoints(grid.position).length &&
    batch.every(f => f.retrieved === batch[0].retrieved && f.retrieved <= now && now - f.retrieved < cacheAge);
  const original = { ...request, now, batch: usable ? batch : undefined };
  const speed = request.propulsion.kind === "fixed" ? request.propulsion.motorKn : referenceKn;
  if (![request.windLimit, request.waveLimit].every(n => Number.isFinite(n) && n > 0) || !(speed >= 2 && speed <= 10))
    throw new ScheduleError("invalid-model", "Check speed and weather limits.");
  try {
    return await searchPassage(grid, original, true);
  } catch (error) {
    if (!(error instanceof ScheduleError) ||
        !["missing-forecast", "beyond-forecast", "forecast-gap", "no-passage"].includes(error.code)) throw error;
    request.signal?.throwIfAborted();
    if (error.code === "no-passage" || error.code === "forecast-gap") {
      try {
        const retry = await searchPassage(grid, { ...original, windLimit: Number.MAX_VALUE,
          waveLimit: Number.MAX_VALUE }, true, request.waveLimit);
        if (retry.weatherUsed) {
          const midnight = Date.parse(retry.midnightUtc);
          const options = retry.plan.options.map(({ route, label }) => {
            let miles = 0;
            const segments = route.legs.map(leg => {
              const fromNm = miles;
              miles += leg.speed * (leg.end - leg.start);
              return { fromNm, toNm: miles, startUtc: iso(midnight + leg.start * hour),
                endUtc: iso(midnight + leg.end * hour), wind: leg.wind, wave: leg.wave,
                issues: breaches(leg.wind, leg.wave, request) };
            });
            return { label, route, arrivalUtc: iso(midnight + route.arrival * hour),
              positions: [grid.position(0, 4), ...route.legs.map(l => grid.position(l.endPoint.row, l.endPoint.lane))],
              ...summary(segments) };
          });
          return { advisory: "exceeded" as const, windLimit: request.windLimit, waveLimit: request.waveLimit,
            departureUtc: retry.departureUtc, horizonUtc: retry.horizonUtc, polarSource: retry.polarSource, options };
        }
      } catch (retry) {
        if (!(retry instanceof ScheduleError) || !["no-passage", "forecast-gap", "beyond-forecast"].includes(retry.code)) throw retry;
      }
    }
    return estimate(grid, original, speed, usable ? batch : [], now, error.code);
  }
}

export type Advisory = Extract<Awaited<ReturnType<typeof planWithAdvisories>>, { advisory: string }>;
