import { hasSailing, type Route } from "./voyage-planner";

type Candidate = { route: Route; departureUtc: string; arrivalUtc: string };
export const meaningful = { minutes: 10, motorMinutes: 15, turns: 2, fraction: .1 };

// Group roles by the actual track and departure. Keep even a small win as
// a label on a visible card. Only separate cards need a material difference.
export function highlights<T extends Candidate>(options: T[], preferred: T, robust: T | undefined,
    fallback: boolean, cutoffUtc: string) {
  const roles = new Map<T, string[]>();
  const visible = new Set<T>();
  const arrival = (o: T) => Date.parse(o.arrivalUtc);
  const duration = (o: T) => (o.route.arrival - o.route.departure) * 60;
  const best = (score: (o: T) => number, pool = options) => [...pool].sort((a, b) =>
    score(a) - score(b) || arrival(a) - arrival(b) || a.route.dose - b.route.dose)[0];
  const add = (o: T, label: string, significant: boolean) => {
    if (significant) visible.add(o);
    roles.set(o, [...(roles.get(o) ?? []), label]);
  };
  const p = preferred.route;
  const reduced = (a: number, b: number) => b > 0 && a <= b * (1 - meaningful.fraction);
  const earliest = best(arrival), fastest = best(duration);
  const gentle = [...options].sort((a, b) => a.route.stretch.longest - b.route.stretch.longest ||
    a.route.stretch.total - b.route.stretch.total || a.route.dose - b.route.dose || arrival(a) - arrival(b))[0];
  const easy = [...options].sort((a, b) => a.route.manoeuvres - b.route.manoeuvres ||
    a.route.turns - b.route.turns || arrival(a) - arrival(b))[0];
  const motor = best(o => o.route.motorHours), wind = best(o => o.route.sailingHeadwind, options.filter(o => hasSailing(o.route)));
  add(preferred, "Recommended", true);
  if (robust) add(robust, "More robust", true);
  add(earliest, "Earliest arrival", arrival(preferred) - arrival(earliest) >= meaningful.minutes * 60000);
  add(fastest, "Fastest underway", duration(preferred) - duration(fastest) >= meaningful.minutes);
  add(gentle, "Gentlest", reduced(gentle.route.dose, p.dose) ||
    (p.stretch.longest - gentle.route.stretch.longest) * 60 >= meaningful.minutes ||
    (p.stretch.total - gentle.route.stretch.total) * 60 >= meaningful.minutes);
  if (fallback) add(motor, "Less motoring", (p.motorHours - motor.route.motorHours) * 60 >= meaningful.motorMinutes);
  add(easy, "Easiest", easy.route.manoeuvres < p.manoeuvres || p.turns - easy.route.turns >= meaningful.turns);
  if (wind && p.sailingHeadwind > wind.route.sailingHeadwind)
    add(wind, "Less headwind", reduced(wind.route.sailingHeadwind, p.sailingHeadwind));
  const later = options.filter(o => Date.parse(o.departureUtc) > Date.parse(preferred.departureUtc) &&
    (reduced(o.route.peakWind, p.peakWind) || reduced(o.route.peakWave, p.peakWave)) &&
    o.route.peakWind <= p.peakWind && o.route.peakWave <= p.peakWave)
    .sort((a, b) => a.route.dose - b.route.dose || arrival(a) - arrival(b))[0];
  if (later) add(later, "Alternative weather window", true);
  return [...roles].filter(([option]) => visible.has(option)).map(([option, labels]) => ({ option, labels, withinAllowance: arrival(option) <= Date.parse(cutoffUtc),
    delta: { arrivalMinutes: (arrival(option) - arrival(preferred)) / 60000,
      underwayMinutes: duration(option) - duration(preferred), motorMinutes: (option.route.motorHours - p.motorHours) * 60,
      manoeuvres: option.route.manoeuvres - p.manoeuvres, turns: option.route.turns - p.turns,
      exposure: option.route.dose - p.dose, headwind: option.route.sailingHeadwind - p.sailingHeadwind } }));
}
