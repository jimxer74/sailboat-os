import { daylight, daylightLeg, periodConflict, type Restrictions } from "./voyage-restrictions";
import { oceanDeadlineHours, oceanDistance } from "./voyage-ocean";
import type { Corridor } from "./voyage-corridor";
import { touchesLand } from "./voyage-coast";
import { crossing, minutes, position, turnPoints, type Point, type Manoeuvre } from "./voyage-manoeuvres";
export { position };
import { polar, validPolar, type PerformanceModel, type Propulsion } from "./voyage-polar";
import { opposingFlow, progress, type Current, type CurrentField } from "./voyage-current";
import { accumulate, checkComfort, emptyStretch, seaState, type Comfort, type Stretch } from "./voyage-comfort";
/** Synthetic exclusions apply only to the original demo. */
type SearchTrip = Trip & { rules?: Restrictions & { midnight: number; referenceHeight: number } };
export type Trip = { earliest: number; latest: number; speed: number; windLimit: number; waveLimit: number; arriveBy: number };
type Directions = { windFrom: number; waveFrom: number; period: number };
type Conditions = ReturnType<typeof weather> & Directions;
type Opposition = { time: number; weather: Conditions; flow: Current; component: number };
const radians = Math.PI / 180;
export function relativeAngle(from: number, course: number) {
  return Math.abs((from - course + 540) % 360 - 180);
}
export function exposure(v: Conditions, course: number) {
  const forward = (from: number) => Math.max(0, Math.cos(relativeAngle(from, course) * radians));
  // Experimental, bounded preference weights. No speed or motion prediction.
  const short = Math.max(0, 1 - v.period / 6);
  return { dose: v.wave ** 2 * (1 + 0.5 * forward(v.waveFrom) + 0.5 * short),
    headwind: v.wind * forward(v.windFrom) };
}
function courseAt(row: number, lane: number, to: number, endRow: number, locate = position) {
  const a = locate(row, lane), b = locate(endRow, to);
  const east = (b.longitude - a.longitude) * Math.cos((a.latitude + b.latitude) / 2 * radians);
  return (Math.atan2(east, b.latitude - a.latitude) / radians + 360) % 360;
}
export type Route = {
  stretch: Stretch;
  legs: { start: number; end: number; wave: number; wind: number; course: number; midpoint?: Conditions;
    comfort?: { steepness: number; frequency: number; reasons: string[]; outside: number };
    current?: Current; opposition?: Opposition; heading: number; finalHeading: number; waterSpeed: number;
    speed: number; motorHours: number; endPoint: Point; endsUnderSail: boolean; manoeuvre?: Manoeuvre; propulsion: Propulsion }[];
  manoeuvres: number;
  motorHours: number;
  /** All underway exposure for reporting. Only sailing exposure affects decisions. */
  headwind: number;
  sailingHeadwind: number;
  departure: number; arrival: number; miles: number; dose: number; turns: number;
  peakWind: number; peakWave: number; path: number[];
};
export const levels = 12;
export const lanes = 9;
export const excluded = (row: number, lane: number) =>
  (row >= 4 && row <= 6 && lane >= 3 && lane <= 4) ||
  (row >= 8 && row <= 9 && lane >= 6);

export function crossesLand(row: number, from: number, to: number) {
  const a = position(row, from), b = position(row + 1, to);
  return touchesLand([a.longitude, a.latitude], [b.longitude, b.latitude]);
}
function barriers(grid?: Corridor) {
  return Array.from({ length: grid?.levels ?? levels }, (_, row) =>
    Array.from({ length: lanes }, (_, from) =>
      [-1, 0, 1].map(delta => grid ? grid.blocked(grid.position(row, from), grid.position(row + 1, from + delta)) :
        crossesLand(row, from, from + delta))));
}
const demoBarriers = barriers();

function distance(row: number, a: number, b: number, endRow: number, grid?: Corridor) {
  const locate = grid?.position ?? position;
  const p = locate(row, a), q = locate(endRow, b);
  if (grid?.ocean) return oceanDistance(p, q);
  return 60 * Math.hypot(q.latitude - p.latitude, (q.longitude - p.longitude) * Math.cos((grid ? (p.latitude + q.latitude) / 2 : 39.3) * radians));
}
export function passageTimeline(route: Route) {
  return route.legs;
}
export function weather(row: number, lane: number, time: number) {
  // A moving afternoon sea on the western side creates a departure/path trade-off.
  const afternoon = Math.max(0, 1 - Math.abs(time % 24 - 14) / 5);
  const western = (8 - lane) / 8;
  const middle = Math.sin(Math.PI * row / levels);
  return { wind: 11 + 12 * afternoon * western * middle,
    wave: 0.45 + 1.65 * afternoon * western * middle };
}

export function dominates(a: Route, b: Route) {
  const x = [a.arrival, a.arrival - a.departure, a.dose, a.turns, a.sailingHeadwind, a.motorHours, a.manoeuvres, a.stretch.longest, a.stretch.total];
  const y = [b.arrival, b.arrival - b.departure, b.dose, b.turns, b.sailingHeadwind, b.motorHours, b.manoeuvres, b.stretch.longest, b.stretch.total];
  return x.every((v, i) => v <= y[i] + 1e-8) && x.some((v, i) => v < y[i] - 1e-8);
}

export type WeatherField = (row: number, lane: number, time: number) => Conditions | null;
export const simulatedSailing: WeatherField = (row, lane, time) => {
  const { wind, wave } = weather(row, lane, time);
  // A morning lull lets the offline example compare waiting with using the motor.
  return { wind: row <= 1 && time % 24 < 7 ? 3 : wind, wave,
    windFrom: 235 + 25 * Math.sin(time / 3), waveFrom: 260, period: 5 };
};

function directional(s: ReturnType<typeof weather>): s is Conditions { return "windFrom" in s; }

const still = { speed: 0, toward: 0 };
export type PassageField = (row: number, lane: number, time: number) => ReturnType<typeof weather> | Conditions | null;
export function evaluateLeg({ row, lane }: Point, endPoint: Point, start: number, trip: SearchTrip,
    field: PassageField, propulsion: Propulsion, stretch: Stretch, limits?: Comfort,
    currents?: CurrentField, previous?: Route["legs"][number], grid?: Corridor, model?: PerformanceModel) {
  const { rules } = trip;
  const initialTime = start;
  const comfort = limits ? { steepness: 0, frequency: 0, reasons: [] as string[], outside: 0 } : undefined;
  function record(s: Conditions, heading: number, speed: number, flow: Current, time: number, hours: number) {
    if (!comfort || !limits) return;
    const sample = seaState(s, heading, speed, currents ? flow : undefined, limits);
    comfort.steepness = Math.max(comfort.steepness, sample.steepness);
    comfort.frequency = Math.max(comfort.frequency, sample.frequency);
    for (const reason of sample.reasons) if (!comfort.reasons.includes(reason)) comfort.reasons.push(reason);
    if (sample.reasons.length) comfort.outside += hours;
    stretch = accumulate(stretch, time, hours, sample.reasons.length > 0);
  }
  const sailing = propulsion !== "fixed";
  const { row: endRow, lane: to } = endPoint;
  const miles = distance(row, lane, to, endRow, grid);
  const course = courseAt(row, lane, to, endRow, grid?.position);
  const steps = sailing ? 4 : 2;
  const variable = sailing || !!currents;
  let duration = variable ? 0 : miles / trip.speed, motorHours = 0, wind = 0, wave = 0, dose = 0, headwind = 0;
  let heading = course, finalHeading = course, waterMiles = 0, current: Current | undefined;
  let midpoint: Conditions | undefined;
  let opposition: Opposition | undefined;
  let manoeuvre: Manoeuvre | undefined;
  let sailingHeadwind = 0;
  let endsUnderSail = false;
  if (previous?.endsUnderSail) {
    const at = field(row, lane, start);
    if (!at || !directional(at)) return "gap";
    const flow = currents ? currents(row, lane, start) : still;
    if (!flow) return "gap";
    const next = progress(course, flow, propulsion, trip.speed, at.wind, at.windFrom, model);
    if (next && !next.motor) {
      manoeuvre = crossing(previous.finalHeading, next.heading, at.windFrom);
      if (manoeuvre) {
        if (rules && periodConflict(at.wave, at.period, rules.referenceHeight, rules.minWavePeriodS)) return "period";
        const delay = minutes[manoeuvre] / 60;
        record(at, course, 0, flow, start, delay);
        const effect = exposure(at, course);
        dose += delay * effect.dose;
        headwind += delay * effect.headwind;
        sailingHeadwind += delay * effect.headwind;
        start += delay;
      }
    }
  }
  let previousDose = 0, previousWind = 0, elapsed = 0;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    if (start + duration > trip.arriveBy) return "deadline";
    const r = row + f * (endRow - row), l = lane + f * (to - lane);
    const time = start + (variable ? duration : f * duration);
    const s = field(r, l, time);
    if (!s) return "gap";
    wind = Math.max(wind, s.wind);
    wave = Math.max(wave, s.wave);
    if (wind > trip.windLimit) return "wind";
    if (wave > trip.waveLimit) return "waves";
    if (rules?.minWavePeriodS !== undefined && s.wave >= rules.referenceHeight) {
      if (!directional(s) || !Number.isFinite(s.period) || s.period <= 0) return "gap";
      if (periodConflict(s.wave, s.period, rules.referenceHeight, rules.minWavePeriodS)) return "period";
    }
    if (i === steps / 2 && directional(s)) midpoint = s;
    const effect = directional(s) ? exposure(s, course) : { dose: s.wave ** 2, headwind: 0 };
    if (!sailing) {
      dose += effect.dose / (steps + 1);
      headwind += effect.headwind / (steps + 1);
      if (!currents) {
        if (limits && i < steps && directional(s)) record(s, course, trip.speed, still, time, duration / steps);
        continue;
      }
    }
    const flow = currents ? currents(r, l, time) : still;
    if (!flow) return "gap";
    if (currents && directional(s)) {
      const component = opposingFlow(s.wind, s.windFrom, flow);
      if (component > (opposition?.component ?? 0)) opposition = { time, weather: s, flow, component };
    }
    const track = progress(course, flow, propulsion, trip.speed, s.wind, directional(s) ? s.windFrom : undefined, model);
    if (!track) return currents ? "track" : "polar";
    if (i === 0 && manoeuvre && track.motor) return "polar";
    if (i === steps / 2) {
      heading = track.heading;
      if (currents) current = flow;
    }
    finalHeading = track.heading;
    if (sailing) {
      dose += elapsed * (previousDose + effect.dose) / 2;
      // The preceding sample selected propulsion for the interval just completed.
      const intervalWind = elapsed * (previousWind + effect.headwind) / 2;
      headwind += intervalWind;
      if (endsUnderSail) sailingHeadwind += intervalWind;
    }
    previousDose = effect.dose;
    previousWind = effect.headwind;
    if (i === steps) break;
    elapsed = miles / steps / track.ground;
    if (limits && directional(s)) record(s, track.heading, track.through, flow, time, elapsed);
    waterMiles += elapsed * track.through;
    endsUnderSail = sailing && !track.motor;
    if (track.motor) motorHours += elapsed;
    if (rules?.noNightSailing && grid && !daylightLeg(grid.position(r, l),
      grid.position(row + (i + 1) / steps * (endRow - row), lane + (i + 1) / steps * (to - lane)),
      rules.midnight + time * 3600000, rules.midnight + (time + elapsed) * 3600000)) return "night";
    duration += elapsed;
  }
  if (grid && rules) {
    const end = rules.midnight + (start + duration) * 3600000;
    if (rules.noNightArrival && endRow === grid.levels && !daylight(grid.position(endRow, to), end)) return "night-arrival";
    if (rules.noNightSailing && (!variable || start > initialTime)) {
      const a = grid.position(row, lane);
      if (!daylightLeg(a, variable ? a : grid.position(endRow, to), rules.midnight + initialTime * 3600000,
          variable ? rules.midnight + start * 3600000 : end)) return "night";
    }
  }
  if (!sailing) { dose *= duration; headwind *= duration; motorHours = duration; }
  return { miles, dose, headwind, sailingHeadwind, stretch, leg: { propulsion, comfort, start, end: start + duration, wave, wind, course, endPoint, endsUnderSail, manoeuvre,
    current, opposition, heading, finalHeading, waterSpeed: variable ? waterMiles / duration : trip.speed,
    midpoint, speed: miles / duration, motorHours } };
}

export function hasSailing(route: Route) {
  return route.arrival - route.departure - route.motorHours > 1e-8;
}

export function planTrip(trip: SearchTrip, extraMinutes = 120, forecast?: WeatherField, propulsion: Propulsion = "fixed", allowTurns = false, currents?: CurrentField, comfort?: Comfort, grid?: Corridor, model?: PerformanceModel) {
  const table = model?.polar ?? polar;
  if (model && (!validPolar(table) || (propulsion === "fallback" &&
      !(model.motorKn! >= 2 && model.motorKn! <= 10 && model.minSailingKn! >= .5 && model.minSailingKn! <= 10))))
    throw Error("Check the polar, motoring speed and minimum sailing speed.");
  const blocked = grid ? barriers(grid) : demoBarriers;
  const rowCount = grid?.levels ?? levels;
  // Explain the furthest grid step reached by any departure. Earlier rejected
  // branches may have viable alternatives and should not dominate the message.
  type Reason = Extract<ReturnType<typeof evaluateLeg>, string> | "land" | "exclusion";
  const reasons = new Set<Reason>();
  let furthest = -1;
  function rejected(row: number, reason: Reason) {
    if (row < furthest) return;
    if (row > furthest) reasons.clear();
    furthest = row;
    reasons.add(reason);
  }
  let trackBlocked = false;
  let coverageGap = false;
  let polarBlocked = false;
  const sailing = propulsion !== "fixed";
  const manoeuvres = sailing && allowTurns;
  const bends = new Map<string, ReturnType<typeof turnPoints>>();
  if (comfort) checkComfort(comfort);
  const fixedExample: WeatherField = (r, l, t) => ({ ...simulatedSailing(r, l, t)!, ...weather(r, l, t) });
  const simulated = sailing ? simulatedSailing : comfort ? fixedExample : weather;
  const field: PassageField = forecast ?? ((r, l, t) => simulated(r * levels / rowCount, l, t));
  if (!Number.isFinite(extraMinutes) || extraMinutes < 0) throw new Error("Check the crew's arrival flexibility.");
  if (![trip.earliest, trip.latest, trip.speed, trip.arriveBy, trip.windLimit, trip.waveLimit].every(Number.isFinite) || trip.earliest < 0 || trip.latest >= 24 ||
      trip.latest < trip.earliest || trip.speed < 2 || trip.speed > 10 || trip.arriveBy >= (grid?.ocean ? oceanDeadlineHours : 120) ||
      trip.arriveBy <= trip.earliest || trip.windLimit <= 0 || trip.waveLimit <= 0)
    throw new Error("Check the departure window, speed, limits and arrival deadline.");
  const candidates: Route[] = [];
  // Diverse search priorities with eight labels retained per node.
  // This is a bounded candidate search, not an exhaustive optimizer.
  const priorities: (number | "wind" | "motor" | "turns" | "comfort")[] = [0, 0.3, 1, 3];
  if (comfort) priorities.push("comfort");
  if (manoeuvres) priorities.push("turns");
  if (sailing) priorities.push("wind");
  if (propulsion === "fallback") priorities.push("motor");
  for (let departure = trip.earliest; departure <= trip.latest; departure++) {
    for (const weight of priorities) {
      let states: Route[][] = Array.from({ length: lanes }, () => []);
      states[4] = [{ stretch: emptyStretch, departure, arrival: departure, miles: 0, dose: 0, headwind: 0, sailingHeadwind: 0, motorHours: 0, manoeuvres: 0, turns: 0, peakWind: 0, peakWave: 0, path: [4], legs: [] }];
      for (let row = 0; row < rowCount; row++) {
        const next: Route[][] = Array.from({ length: lanes }, () => []);
        for (let lane = 0; lane < lanes; lane++) for (const route of states[lane]) {
          for (const to of [lane - 1, lane, lane + 1]) {
            if (to < 0 || to >= lanes || ((row + 1 === rowCount || grid?.gates.includes(row + 1)) && to !== 4)) continue;
            // Both sides of a diagonal must also be clear, avoiding corner cutting.
            if (!grid && (excluded(row + 1, to) || excluded(row, to) || excluded(row + 1, lane))) {
              rejected(row, "exclusion");
              continue;
            }
            if (blocked[row][lane][to - lane + 1]) { rejected(row, "land"); continue; }
            const a = { row, lane }, b = { row: row + 1, lane: to };
            const direction = to - lane;
            const previous = route.path.length > 1 ? lane - route.path[route.path.length - 2] : direction;
            function advance(base: Route, from: Point, end: Point, detour: boolean) {
              const result = evaluateLeg(from, end, base.arrival, trip, field, detour ? "sail" : propulsion, base.stretch, comfort, currents,
                manoeuvres ? base.legs.at(-1) : undefined, grid, model);
              if (typeof result === "string") rejected(row, result);
              if (result === "track") { trackBlocked = true; return; }
              if (result === "gap") { coverageGap = true; return; }
              if (result === "polar") { polarBlocked = true; return; }
              if (typeof result === "string") return;
              const { leg, miles, dose, headwind } = result;
              return { ...base, stretch: result.stretch, arrival: leg.end, miles: base.miles + miles, legs: [...base.legs, leg],
                manoeuvres: base.manoeuvres + Number(!!leg.manoeuvre),
                motorHours: base.motorHours + leg.motorHours, dose: base.dose + dose,
                sailingHeadwind: base.sailingHeadwind + result.sailingHeadwind,
                headwind: base.headwind + headwind, peakWind: Math.max(base.peakWind, leg.wind),
                peakWave: Math.max(base.peakWave, leg.wave) };
            }
            function add(candidate: Route) {
              candidate.turns += Number(grid?.gates.includes(row) && route.legs.length
                ? relativeAngle(route.legs.at(-1)!.course, candidate.legs[route.legs.length].course) > 0.1 : previous !== direction);
              candidate.path = [...route.path, to];
              next[to].push(candidate);
            }
            const direct = advance(route, a, b, false);
            if (direct) add(direct);
            if (!manoeuvres) continue;
            const at = field(row, lane, route.arrival);
            if (!at || !directional(at) || at.wind < table.winds[0] || at.wind > table.winds.at(-1)!) continue;
            const from = Math.round(at.windFrom / 5) * 5 % 360;
            const key = [row, lane, to, from].join("/");
            if (!bends.has(key)) bends.set(key, turnPoints(a, b, from, grid));
            for (const via of bends.get(key)!) {
              const first = advance(route, a, via, true);
              if (!first) continue;
              const final = advance(first, via, b, true);
              if (final?.legs.at(-1)?.manoeuvre === via.kind) add(final);
            }
          }
        }
        const cost = (r: Route) => weight === "comfort" ? r.stretch.longest : weight === "turns" ? r.manoeuvres : weight === "motor" ? r.motorHours : weight === "wind" ? r.sailingHeadwind :
          r.arrival - r.departure + weight * r.dose + 0.04 * r.turns;
        states = next.map(list => list.sort(weight === "comfort" ? byComfort : (a, b) => cost(a) - cost(b)).slice(0, 8));
      }
      candidates.push(...states[4]);
    }
  }
  const unique = [...new Map(candidates.map(r => [r.departure + "/" + r.legs.map(l => l.endPoint.row + ":" + l.endPoint.lane).join(","), r])).values()];
  const frontier = unique.filter(r => !unique.some(other => dominates(other, r)));
  const first = Math.min(...frontier.map(r => r.arrival));
  const lowestExposure = (a: Route, b: Route) => a.dose - b.dose || a.arrival - b.arrival;
  function byComfort(a: Route, b: Route) {
    return a.stretch.longest - b.stretch.longest || a.stretch.total - b.stretch.total ||
      a.dose - b.dose || a.arrival - b.arrival;
  }
  const arrivalCutoff = first + extraMinutes / 60;
  const withinAllowance = (r: Route) => r.arrival <= arrivalCutoff + 1e-8;
  const eligible = frontier.filter(withinAllowance);
  const baseline = eligible.sort(lowestExposure)[0];
  const preferred = comfort ? eligible.sort(byComfort)[0] : baseline;
  const options: { label: string; route: Route }[] = [];
  for (const [label, score] of [
    ["Earlier arrival", (r: Route) => r.arrival],
    ["Lower wave exposure", (r: Route) => r.dose],
    ["Shorter passage", (r: Route) => r.arrival - r.departure],
    ["Fewer course changes", (r: Route) => r.turns],
    ["Less headwind", (r: Route) => r.sailingHeadwind],
    ["Less motoring", (r: Route) => r.motorHours],
    ["Fewer manoeuvres", (r: Route) => r.manoeuvres],
  ] as const) {
    if (label === "Less headwind" && !frontier.some(r => r.sailingHeadwind > 0)) continue;
    if (propulsion !== "fallback" && label === "Less motoring") continue;
    if (!manoeuvres && label === "Fewer manoeuvres") continue;
    const pool = label === "Less headwind" ? frontier.filter(hasSailing) : [...frontier];
    const route = pool.sort((a, b) => score(a) - score(b) || a.arrival - b.arrival || a.dose - b.dose)[0];
    if (route && !options.some(o => o.route === route)) options.push({ label, route });
  }
  if (comfort && baseline && !options.some(o => o.route === baseline)) options.push({ label: "Wave exposure within allowance", route: baseline });
  if (preferred && !options.some(o => o.route === preferred)) {
    options.splice(2, 0, { label: "Crew compromise", route: preferred });
  }
  const replay = { grid, model, trip, field, forecast, propulsion, manoeuvres, currents, comfort, directional: !!forecast || sailing || !!comfort };
  const restriction = (r: Reason) => r === "night" || r === "night-arrival" || r === "period";
  const failure = options.length ? undefined : { step: furthest + 1, rowCount,
    reasons: [...reasons].filter(r => r !== "night" && r !== "night-arrival" && r !== "period"),
    restrictions: [...reasons].filter(restriction),
    waypoint: grid?.stops.findIndex(stop => stop > furthest) ?? -1 };
  return { options, preferred, baseline, failure, evaluated: unique.length, frontier: frontier.length, coverageGap, polarBlocked, trackBlocked, replay,
    arrivalCutoff, ensembleCandidates: unique.filter(withinAllowance).sort(comfort ? byComfort : lowestExposure) };
}
