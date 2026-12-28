import { daylight } from "./voyage-restrictions";
import { highlights } from "./voyage-options";
import { planWithAdvisories } from "./voyage-advisory";
import { cacheAge, hour } from "./ionian-forecast";
import type { Corridor } from "./voyage-corridor";
import { forecastHorizon, instant, planPassage, ScheduleError, type ScheduleRequest } from "./voyage-schedule";
import { moreRobust, type assessStage } from "./voyage-uncertainty";

type Request = Omit<Extract<ScheduleRequest, { weather: "forecast" }>, "departure" | "window"> & {
  window: NonNullable<ScheduleRequest["window"]>;
  onReplay?: (route: Option["route"], context: import("./voyage-gust-replay").Context) => void;
  stepMinutes?: number;
  onProgress?: (done: number, total: number) => void;
};
type Option = ReturnType<typeof assessStage>[number];
type Candidate = Pick<Option, "route" | "uncertainty"> & {
  departureUtc: string; midnightUtc: string; arrivalUtc: string; durationMinutes: number;
  localPreferred: boolean; coverageGap: boolean; polarSource?: string; marginMinutes?: number;
};
type Slot = { departureUtc: string; status: "available" | "no-passage" | "forecast-gap" | "beyond-forecast" | "deadline";
  reasons?: readonly string[] };
const minute = hour / 60;
const iso = (ms: number) => new Date(ms).toISOString();

// Use one arrival cutoff across all UTC dates, including all scenario replays.
function evidenceAt(option: Candidate, cutoff: number) {
  function count(report: Candidate["uncertainty"]["stress"]) {
    return { ...report, withinAllowance: report.completed.filter(r => Date.parse(r.arrivalUtc) <= cutoff).length };
  }
  const { stress, ensemble } = option.uncertainty;
  return { stress: count(stress), ensemble: ensemble && count(ensemble) };
}

export async function compareDepartures(grid: Corridor, request: Request) {
  const { window, stepMinutes, onProgress, onReplay, ...settings } = request;
  const now = request.now ?? Date.now();
  request.signal?.throwIfAborted();
  if (!window?.earliest || !window.latest || ("departure" in request && request.departure !== undefined))
    throw new ScheduleError("invalid-time", "Choose a departure window without an exact departure.");
  if (request.weather !== "forecast") throw new ScheduleError("missing-forecast", "Use a forecast to compare departures.");
  const first = instant(window.earliest), last = instant(window.latest);
  const deadline = request.arrival && instant(request.arrival);
  const span = (last - first) / minute;
  // Limit work on the onboard CPU. Always include both exact endpoints.
  const step = stepMinutes ?? Math.max(1, Math.ceil(span / 12));
  if (!Number.isSafeInteger(step) || step < 1 || span < 0 || span > 5 * 1440 ||
      Math.ceil(span / step) > 48 || (deadline !== undefined && deadline <= first))
    throw new ScheduleError("invalid-time", "Use an ordered window up to five days and a whole-minute step giving at most 49 departures.");
  const batch = request.batch;
  if (!batch?.length || !Number.isFinite(batch[0].retrieved) || batch[0].retrieved > now ||
      now - batch[0].retrieved >= cacheAge || batch.some(f => f.retrieved !== batch[0].retrieved))
    throw new ScheduleError("missing-forecast", "Refresh the forecast before comparing departures.");
  const horizon = forecastHorizon(batch, request.currents);
  if (deadline !== undefined && deadline > horizon)
    throw new ScheduleError("beyond-forecast", "Arrival deadline exceeds forecast coverage.", iso(horizon));
  const slots: Slot[] = [], candidates: Candidate[] = [];
  const times = Array.from({ length: Math.ceil(span / step) + 1 }, (_, i) => Math.min(first + i * step * minute, last));
  // Coarse intervals can skip an entire daylight opportunity. A rough
  // transit time only proposes additional samples. The full search always
  // checks actual progress and solar position along each selected route.
  if ((request.noNightArrival || request.noNightSailing) && step > 5 && times.length < 49) {
    const speed = request.propulsion.kind === "sail" ? 5 : request.propulsion.motorKn;
    const duration = grid.routeNm / speed * hour;
    const start = grid.route[0].position, finish = grid.route.at(-1)!.position;
    let begin: number | undefined;
    for (let t = first; t <= last + 5 * minute && times.length < 49; t += 5 * minute) {
      if (t <= last && (!request.noNightSailing || daylight(start, t)) && daylight(finish, t + duration)) {
        begin ??= t;
      } else if (begin !== undefined) {
        const lo = begin, hi = t - 5 * minute;
        if (!times.some(time => time >= lo && time <= hi))
          times.push(lo + Math.floor((hi - lo) / (2 * minute)) * minute);
        begin = undefined;
      }
    }
    times.sort((a, b) => a - b);
  }
  const total = times.length;
  for (let i = 0; i < total; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, 0));
    request.signal?.throwIfAborted();
    const t = times[i];
    const departureUtc = iso(t);
    if (deadline !== undefined && t >= deadline) {
      slots.push({ departureUtc, status: "deadline" });
    } else {
      try {
        const result = await planPassage(grid, { ...settings, now, departure: { utc: departureUtc } });
        if (!result.weatherUsed) throw Error("Forecast required.");
        const midnight = Date.parse(result.midnightUtc);
        for (const { route, uncertainty } of result.assess(request.signal)) {
          const arrival = midnight + Math.round(route.arrival * hour);
          onReplay?.(route, result.plan.replay);
          candidates.push({ departureUtc, midnightUtc: result.midnightUtc, arrivalUtc: iso(arrival),
            polarSource: result.polarSource, marginMinutes: deadline === undefined ? undefined : (deadline - arrival) / minute,
            durationMinutes: (arrival - t) / minute, localPreferred: route === result.route,
            coverageGap: result.plan.coverageGap, route, uncertainty });
        }
        slots.push({ departureUtc, status: "available" });
      } catch (e) {
        if (!(e instanceof ScheduleError) || (e.code !== "no-passage" && e.code !== "forecast-gap" &&
            e.code !== "beyond-forecast")) throw e;
        slots.push({ departureUtc, status: e.code, reasons: e.reasons });
      }
    }
    onProgress?.(i + 1, total);
  }
  request.signal?.throwIfAborted();
  // Consecutive successful samples are evidence at those instants only.
  const feasibleWindows: { firstUtc: string; lastUtc: string; samples: number }[] = [];
  slots.forEach((slot, i) => {
    if (slot.status !== "available") return;
    if (slots[i - 1]?.status !== "available")
      feasibleWindows.push({ firstUtc: slot.departureUtc, lastUtc: slot.departureUtc, samples: 0 });
    const group = feasibleWindows.at(-1)!;
    group.lastUtc = slot.departureUtc;
    group.samples++;
  });
  const metadata = { slots, feasibleWindows, windLimit: request.windLimit, waveLimit: request.waveLimit,
    currents: !!request.currents, comfort: request.comfort, propulsion: request.propulsion.kind, retrievedUtc: iso(batch[0].retrieved), horizonUtc: iso(horizon), stepMinutes: step, expiresUtc: iso(batch[0].retrieved + cacheAge) };
  if (!candidates.length) {
    // Preserve a separate review track without entering relaxed results in
    // the within-limit recommendations or claiming the whole window failed.
    const preview = await planWithAdvisories(grid, { ...settings, now, departure: window.earliest });
    return { ...metadata, status: "unavailable" as const, options: [],
      preview: "advisory" in preview ? preview : undefined };
  }
  const arrival = (c: Candidate) => Date.parse(c.arrivalUtc);
  const departure = (c: Candidate) => Date.parse(c.departureUtc);
  const baseline = candidates.find(c => c.localPreferred)!;
  const earliest = candidates.reduce((a, b) => arrival(a) <= arrival(b) ? a : b);
  const cutoff = Math.min(deadline ?? horizon, arrival(earliest) + (request.extraMinutes ?? 0) * minute);
  const options = candidates.map(c => ({
    ...c, positions: [grid.position(0, 4), ...c.route.legs.map(l => grid.position(l.endPoint.row, l.endPoint.lane))],
    uncertainty: evidenceAt(c, cutoff), withinAllowance: arrival(c) <= cutoff,
    waitMinutes: (departure(c) - first) / minute,
    delta: { arrivalMinutes: (arrival(c) - arrival(baseline)) / minute,
      underwayMinutes: c.durationMinutes - baseline.durationMinutes,
      motorHours: c.route.motorHours - baseline.route.motorHours,
      exposure: c.route.dose - baseline.route.dose,
      longestOutsideHours: request.comfort ? c.route.stretch.longest - baseline.route.stretch.longest : undefined },
  }));
  type Row = typeof options[number];
  const comfort = (a: Row, b: Row) => a.route.stretch.longest - b.route.stretch.longest ||
    a.route.stretch.total - b.route.stretch.total || a.route.dose - b.route.dose || arrival(a) - arrival(b);
  const eligible = options.filter(o => o.withinAllowance).sort(comfort);
  const preferred = eligible[0];
  const robust = eligible.reduce((best, o) => moreRobust(o.uncertainty, best.uncertainty) ? o : best);
  const fastest = options.reduce((a, b) => a.durationMinutes <= b.durationMinutes ? a : b);
  const robustAlternative = robust === preferred ? undefined : robust;
  return { ...metadata, highlights: highlights(options, preferred, robustAlternative, request.propulsion.kind === "fallback", iso(cutoff)),
    status: "compared" as const, options, cutoffUtc: iso(cutoff),
    baseline: options[candidates.indexOf(baseline)], earliest: options[candidates.indexOf(earliest)],
    fastest, gentlest: [...options].sort(comfort)[0], preferred,
    robustAlternative };
}
