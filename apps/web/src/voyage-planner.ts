import { touchesLand } from "./voyage-coast";
/** Deterministic workflow fixture. Weather and additional exclusion zones are synthetic. */
export type Trip = { earliest: number; latest: number; speed: number; windLimit: number; waveLimit: number; arriveBy: number };
export type Route = {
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
  const speed = route.miles / (route.arrival - route.departure);
  let time = route.departure;
  return route.path.slice(1).map((lane, row) => {
    const from = route.path[row];
    const start = time;
    time += distance(row, from, lane) / speed;
    const samples = [0, 0.5, 1].map(f => weather(row + f, from + f * (lane - from), start + f * (time - start)));
    return { start, end: time, wave: Math.max(...samples.map(s => s.wave)), wind: Math.max(...samples.map(s => s.wind)) };
  });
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
  const x = [a.arrival, a.arrival - a.departure, a.dose, a.turns];
  const y = [b.arrival, b.arrival - b.departure, b.dose, b.turns];
  return x.every((v, i) => v <= y[i] + 1e-8) && x.some((v, i) => v < y[i] - 1e-8);
}

export function planTrip(trip: Trip, extraMinutes = 120) {
  if (!Number.isFinite(extraMinutes) || extraMinutes < 0) throw new Error("Check the crew's arrival flexibility.");
  if (!Object.values(trip).every(Number.isFinite) || trip.earliest < 0 || trip.latest > 23 ||
      trip.latest < trip.earliest || trip.speed < 2 || trip.speed > 10 || trip.arriveBy > 48 ||
      trip.arriveBy <= trip.earliest || trip.windLimit <= 0 || trip.waveLimit <= 0)
    throw new Error("Check the departure window, speed, limits and arrival deadline.");
  const candidates: Route[] = [];
  // Diverse search priorities with eight labels retained per node.
  // This is a bounded candidate search, not an exhaustive optimizer.
  for (let departure = trip.earliest; departure <= trip.latest; departure++) {
    for (const weight of [0, 0.3, 1, 3]) {
      let states: Route[][] = Array.from({ length: lanes }, () => []);
      states[4] = [{ departure, arrival: departure, miles: 0, dose: 0, turns: 0, peakWind: 0, peakWave: 0, path: [4] }];
      for (let row = 0; row < levels; row++) {
        const next: Route[][] = Array.from({ length: lanes }, () => []);
        for (let lane = 0; lane < lanes; lane++) for (const route of states[lane]) {
          for (const to of [lane - 1, lane, lane + 1]) {
            if (to < 0 || to >= lanes || excluded(row + 1, to) || (row + 1 === levels && to !== 4)) continue;
            // Both sides of a diagonal must also be clear, avoiding corner cutting.
            if (excluded(row, to) || excluded(row + 1, lane)) continue;
            if (blocked[row][lane][to - lane + 1]) continue;
            const miles = distance(row, lane, to), duration = miles / trip.speed;
            const arrival = route.arrival + duration;
            if (arrival > trip.arriveBy) continue;
            const samples = [0, 0.5, 1].map(f => weather(row + f, lane + f * (to - lane), route.arrival + f * duration));
            const wind = Math.max(...samples.map(s => s.wind)), wave = Math.max(...samples.map(s => s.wave));
            if (wind > trip.windLimit || wave > trip.waveLimit) continue;
            const direction = to - lane;
            const previous = route.path.length > 1 ? lane - route.path[route.path.length - 2] : direction;
            next[to].push({ departure, arrival, miles: route.miles + miles,
              dose: route.dose + duration * samples.reduce((s, v) => s + v.wave ** 2, 0) / samples.length,
              turns: route.turns + Number(previous !== direction), peakWind: Math.max(route.peakWind, wind),
              peakWave: Math.max(route.peakWave, wave), path: [...route.path, to] });
          }
        }
        const cost = (r: Route) => r.arrival - r.departure + weight * r.dose + 0.04 * r.turns;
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
  ] as const) {
    const route = [...frontier].sort((a, b) => score(a) - score(b) || a.arrival - b.arrival || a.dose - b.dose)[0];
    if (route && !options.some(o => o.route === route)) options.push({ label, route });
  }
  if (preferred && !options.some(o => o.route === preferred)) {
    options.splice(2, 0, { label: "Crew compromise", route: preferred });
  }
  return { options, preferred, evaluated: unique.length, frontier: frontier.length };
}
