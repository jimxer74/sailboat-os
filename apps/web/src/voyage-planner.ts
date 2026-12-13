import { touchesLand } from "./voyage-coast";
import { polarSpeed, type Propulsion } from "./voyage-polar";
/** Fixed bench grid with synthetic exclusions and an optional forecast field. */
export type Trip = { earliest: number; latest: number; speed: number; windLimit: number; waveLimit: number; arriveBy: number };
type Directions = { windFrom: number; waveFrom: number; period: number };
type Conditions = ReturnType<typeof weather> & Directions;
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
function courseAt(row: number, lane: number, to: number) {
  const a = position(row, lane), b = position(row + 1, to);
  const east = (b.longitude - a.longitude) * Math.cos((a.latitude + b.latitude) / 2 * radians);
  return (Math.atan2(east, b.latitude - a.latitude) / radians + 360) % 360;
}
export type Route = {
  legs: { start: number; end: number; wave: number; wind: number; course: number; midpoint?: Conditions;
    speed: number; motorHours: number }[];
  motorHours: number;
  headwind: number;
  departure: number; arrival: number; miles: number; dose: number; turns: number;
  peakWind: number; peakWave: number; path: number[];
};
export const levels = 12;
export const lanes = 9;
export const excluded = (row: number, lane: number) =>
  (row >= 4 && row <= 6 && lane >= 3 && lane <= 4) ||
  (row >= 8 && row <= 9 && lane >= 6);

export function position(row: number, lane: number) {
  const fraction = row / levels;
  return { latitude: 38.93 + 0.69 * fraction, longitude: 20.68 - 0.72 * fraction + (lane - 4) * 0.045 };
}
export function crossesLand(row: number, from: number, to: number) {
  const a = position(row, from), b = position(row + 1, to);
  return touchesLand([a.longitude, a.latitude], [b.longitude, b.latitude]);
}
const blocked = Array.from({ length: levels }, (_, row) =>
  Array.from({ length: lanes }, (_, from) =>
    [-1, 0, 1].map(delta => crossesLand(row, from, from + delta))));

function distance(row: number, a: number, b: number) {
  const p = position(row, a), q = position(row + 1, b);
  return 60 * Math.hypot(q.latitude - p.latitude, (q.longitude - p.longitude) * Math.cos(39.3 * Math.PI / 180));
}
export function passageTimeline(route: Route) {
  return route.legs;
}
export function weather(row: number, lane: number, time: number) {
  // A moving afternoon sea on the western side creates a departure/path trade-off.
  const afternoon = Math.max(0, 1 - Math.abs(time - 14) / 5);
  const western = (8 - lane) / 8;
  const middle = Math.sin(Math.PI * row / levels);
  return { wind: 11 + 12 * afternoon * western * middle,
    wave: 0.45 + 1.65 * afternoon * western * middle };
}

export function dominates(a: Route, b: Route) {
  const x = [a.arrival, a.arrival - a.departure, a.dose, a.turns, a.headwind, a.motorHours];
  const y = [b.arrival, b.arrival - b.departure, b.dose, b.turns, b.headwind, b.motorHours];
  return x.every((v, i) => v <= y[i] + 1e-8) && x.some((v, i) => v < y[i] - 1e-8);
}

export type WeatherField = (row: number, lane: number, time: number) => Conditions | null;
export const simulatedSailing: WeatherField = (row, lane, time) => {
  const { wind, wave } = weather(row, lane, time);
  // A morning lull lets the offline example compare waiting with using the motor.
  return { wind: row <= 1 && time < 7 ? 3 : wind, wave,
    windFrom: 235 + 25 * Math.sin(time / 3), waveFrom: 260, period: 5 };
};

function directional(s: ReturnType<typeof weather>): s is Conditions { return "windFrom" in s; }

function evaluateLeg(row: number, lane: number, to: number, start: number, trip: Trip,
    field: WeatherField | typeof weather, propulsion: Propulsion) {
  const sailing = propulsion !== "fixed";
  const miles = distance(row, lane, to);
  const course = courseAt(row, lane, to);
  const steps = sailing ? 4 : 2;
  let duration = sailing ? 0 : miles / trip.speed, motorHours = 0, wind = 0, wave = 0, dose = 0, headwind = 0;
  let midpoint: Conditions | undefined;
  let previousDose = 0, previousWind = 0, elapsed = 0;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    if (start + duration > trip.arriveBy) return null;
    const s = field(row + f, lane + f * (to - lane), start + (sailing ? duration : f * duration));
    if (!s) return "gap";
    wind = Math.max(wind, s.wind);
    wave = Math.max(wave, s.wave);
    if (wind > trip.windLimit || wave > trip.waveLimit) return null;
    if (i === steps / 2 && directional(s)) midpoint = s;
    const effect = directional(s) ? exposure(s, course) : { dose: s.wave ** 2, headwind: 0 };
    if (!sailing) {
      dose += effect.dose / (steps + 1);
      headwind += effect.headwind / (steps + 1);
      continue;
    }
    if (!directional(s)) return "gap";
    const speed = polarSpeed(s.wind, relativeAngle(s.windFrom, course));
    if (speed === null || (speed === 0 && propulsion === "sail")) {
      return "polar";
    }
    dose += elapsed * (previousDose + effect.dose) / 2;
    headwind += elapsed * (previousWind + effect.headwind) / 2;
    previousDose = effect.dose;
    previousWind = effect.headwind;
    if (i === steps) break;
    elapsed = miles / steps / (speed || trip.speed);
    if (speed === 0) motorHours += elapsed;
    duration += elapsed;
  }
  if (!sailing) { dose *= duration; headwind *= duration; }
  return { miles, dose, headwind, leg: { start, end: start + duration, wave, wind, course,
    midpoint, speed: miles / duration, motorHours } };
}

export function planTrip(trip: Trip, extraMinutes = 120, forecast?: WeatherField, propulsion: Propulsion = "fixed") {
  let coverageGap = false;
  let polarBlocked = false;
  const sailing = propulsion !== "fixed";
  const field = forecast ?? (sailing ? simulatedSailing : weather);
  if (!Number.isFinite(extraMinutes) || extraMinutes < 0) throw new Error("Check the crew's arrival flexibility.");
  if (!Object.values(trip).every(Number.isFinite) || trip.earliest < 0 || trip.latest > 23 ||
      trip.latest < trip.earliest || trip.speed < 2 || trip.speed > 10 || trip.arriveBy > 48 ||
      trip.arriveBy <= trip.earliest || trip.windLimit <= 0 || trip.waveLimit <= 0)
    throw new Error("Check the departure window, speed, limits and arrival deadline.");
  const candidates: Route[] = [];
  // Diverse search priorities with eight labels retained per node.
  // This is a bounded candidate search, not an exhaustive optimizer.
  const priorities: (number | "wind" | "motor")[] = [0, 0.3, 1, 3];
  if (forecast || sailing) priorities.push("wind");
  if (propulsion === "fallback") priorities.push("motor");
  for (let departure = trip.earliest; departure <= trip.latest; departure++) {
    for (const weight of priorities) {
      let states: Route[][] = Array.from({ length: lanes }, () => []);
      states[4] = [{ departure, arrival: departure, miles: 0, dose: 0, headwind: 0, motorHours: 0, turns: 0, peakWind: 0, peakWave: 0, path: [4], legs: [] }];
      for (let row = 0; row < levels; row++) {
        const next: Route[][] = Array.from({ length: lanes }, () => []);
        for (let lane = 0; lane < lanes; lane++) for (const route of states[lane]) {
          for (const to of [lane - 1, lane, lane + 1]) {
            if (to < 0 || to >= lanes || excluded(row + 1, to) || (row + 1 === levels && to !== 4)) continue;
            // Both sides of a diagonal must also be clear, avoiding corner cutting.
            if (excluded(row, to) || excluded(row + 1, lane)) continue;
            if (blocked[row][lane][to - lane + 1]) continue;
            const result = evaluateLeg(row, lane, to, route.arrival, trip, field, propulsion);
            if (result === "gap") { coverageGap = true; continue; }
            if (result === "polar") { polarBlocked = true; continue; }
            if (!result) continue;
            const { leg, miles, dose, headwind } = result;
            const { end: arrival, motorHours, wind, wave } = leg;
            const direction = to - lane;
            const previous = route.path.length > 1 ? lane - route.path[route.path.length - 2] : direction;
            next[to].push({ departure, arrival, miles: route.miles + miles,
              legs: [...route.legs, leg],
              motorHours: route.motorHours + motorHours,
              dose: route.dose + dose,
              headwind: route.headwind + headwind,
              turns: route.turns + Number(previous !== direction), peakWind: Math.max(route.peakWind, wind),
              peakWave: Math.max(route.peakWave, wave), path: [...route.path, to] });
          }
        }
        const cost = (r: Route) => weight === "motor" ? r.motorHours : weight === "wind" ? r.headwind :
          r.arrival - r.departure + weight * r.dose + 0.04 * r.turns;
        states = next.map(list => list.sort((a, b) => cost(a) - cost(b)).slice(0, 8));
      }
      candidates.push(...states[4]);
    }
  }
  const unique = [...new Map(candidates.map(r => [r.departure + "/" + r.path.join(","), r])).values()];
  const frontier = unique.filter(r => !unique.some(other => dominates(other, r)));
  const first = Math.min(...frontier.map(r => r.arrival));
  const lowestExposure = (a: Route, b: Route) => a.dose - b.dose || a.arrival - b.arrival;
  const preferred = frontier.filter(r => r.arrival <= first + extraMinutes / 60 + 1e-8).sort(lowestExposure)[0];
  const options: { label: string; route: Route }[] = [];
  for (const [label, score] of [
    ["Earlier arrival", (r: Route) => r.arrival],
    ["Lower wave exposure", (r: Route) => r.dose],
    ["Shorter passage", (r: Route) => r.arrival - r.departure],
    ["Fewer course changes", (r: Route) => r.turns],
    ["Less headwind", (r: Route) => r.headwind],
    ["Less motoring", (r: Route) => r.motorHours],
  ] as const) {
    if (!forecast && !sailing && label === "Less headwind") continue;
    if (propulsion !== "fallback" && label === "Less motoring") continue;
    const route = [...frontier].sort((a, b) => score(a) - score(b) || a.arrival - b.arrival || a.dose - b.dose)[0];
    if (route && !options.some(o => o.route === route)) options.push({ label, route });
  }
  if (preferred && !options.some(o => o.route === preferred)) {
    options.splice(2, 0, { label: "Crew compromise", route: preferred });
  }
  return { options, preferred, evaluated: unique.length, frontier: frontier.length, coverageGap, polarBlocked };
}
