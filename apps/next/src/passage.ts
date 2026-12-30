import type { Evidence } from "./evidence.js";
import type { Current } from "./goals.js";
import { viewReserves, writeArrival, type Arrival, type PassageReserves } from "./passage-reserves.js";
import type { PassagePlan } from "./scenario.js";
import { compareDepartures } from "./weather-window/compare.js";
import { assessDepartures, type Criteria, type Screening } from "./weather-window/index.js";

const HOUR = 3_600_000;
const DAY_H = 24;
/** At least the days of the weather cards, and as far as the forecast reaches. */
const MIN_DAYS = 3;
const MAX_DAYS = 16;
/** The engine takes this many start times at once. */
const AT_ONCE = 48;
/** Within a tenth of a limit is close to it. */
const CLOSE = 0.1;

type Assessment = ReturnType<typeof assessDepartures>;
type Sample = Assessment["samples"][number];

/**
 * Only about the crew's limits, never about how good the sailing would be. good: within them, with room to spare.
 * catch: within them but close to one, which a reserve in a tank is as well. none: over a limit, so not an opportunity. unknown: something needed to judge it is missing, whatever else is known.
 */
export type Level = "good" | "catch" | "none" | "unknown";
/** What speaks against it in a few words, and with figures where these are not already beside it. */
export type Catch = { short: string; detail: string | null };

/** Leaving at one full hour. */
export type PassageHour = {
  departure: number;
  arrival: number;
  level: Level;
  catches: Catch[];
  /** What is missing, when that is why it is not known. */
  missing: string[];
  /** The limits that are broken, with figures. Also when something else is missing. */
  over: { limit: string; worst: number; text: string }[];
  /** Since the forecast before, when the two can be compared. */
  change: "opened" | "closed" | null;
  /** Estimated from the wind on each leg. The rest is sailing. */
  motoringMs: number;
  /** How far the worst of the weather stays from the limits, from 0 to 1. */
  room: number;
  sample: Sample;
  reserves: PassageReserves | null;
};
/**
 * Full hours in a row. A window is one unbroken time when the yacht could leave, whatever the catches in it. The time
 * between windows is a period as well, so that it can be asked why.
 */
type Stretch<Kind> = { kind: Kind; from: number; until: number; hours: PassageHour[] };
export type PassagePeriod = Stretch<"none" | "unknown">;
/** Full hours in a row that come to the same, with the best of them. */
export type PassagePart = { from: number; until: number; best: PassageHour };
export type PassageWindow = Stretch<"window"> & { best: PassageHour; /** The part that the best is in. */ core: PassagePart };

export type PassageView = {
  name: string;
  /** The active cruising goal, only when the crew linked this idea to it. */
  goal: string | null;
  /** Why there is nothing to choose from, or null when there is a window. */
  problem: string | null;
  /** The first moment of each day on the timeline, and of the day after the last. */
  days: number[];
  periods: (PassagePeriod | PassageWindow)[];
  windows: PassageWindow[];
  best: PassageWindow | null;
  plan: PassagePlan;
  /** The forecast in use now, or null when there is none that may be used. */
  vintage: Assessment["vintage"];
  /** Said when the last forecast is for something else, such as the route before it was changed. */
  mismatch: boolean;
  /** The forecast it was compared with, or why there was no comparison. */
  compared: { issuedAt: number } | { problem: string } | null;
};

/**
 * An idea for a passage: when the yacht could leave in the days ahead, judged by the weather-window engine at every
 * full hour. Null when there is nothing to think about: no idea, or already under way.
 */
export function viewPassage(evidence: Evidence, goal: Current | null, staleAfterMs: number): PassageView | null {
  const { passage, now, physicalContext, utcOffsetMinutes } = evidence;
  const plan = passage?.plans.at(-1);
  if (!passage || !plan || !["at-anchor", "moored", "departure"].includes(physicalContext.value)) return null;
  const linked = goal && goal.revision.status === "active" && goal.id === passage.goalId ? goal : null;
  const offset = utcOffsetMinutes * 60_000;
  const today = Math.floor((now + offset) / (DAY_H * HOUR)) * DAY_H * HOUR - offset;
  // The latest issue is the only one in use. An earlier one is history, even while the latest cannot be used.
  const [before, latest] = [passage.forecasts.at(-2), passage.forecasts.at(-1)];
  const reach = Math.max(today, ...(latest?.intervals ?? []).map(({ until }) => until));
  const dayCount = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.ceil((reach - today) / (DAY_H * HOUR))));
  const departures = Array.from({ length: dayCount * DAY_H }, (_, hour) => today + hour * HOUR).filter((at) => at >= now);
  const screening = ({ routeRevision, assumptionsRevision, segments, criteria }: PassagePlan, forecast: Screening["forecast"], from: number): Screening => ({
    candidate: { id: passage.id, routeRevision, assumptionsRevision, segments, ...(linked ? { intentId: linked.id } : {}) },
    criteria,
    departures: departures.slice(from, from + AT_ONCE),
    forecast,
  });
  // The forecast before is judged by what the crew had entered when it arrived, so a change of mind is not taken for a change in the weather.
  const planThen = before && passage.plans.filter(({ enteredAt }) => enteredAt <= before.receivedAt).at(-1);

  const hours: PassageHour[] = [];
  let [vintage, reason, compared]: [Assessment["vintage"], string | null, PassageView["compared"]] = [null, latest ? null : "No forecast", null];
  for (let from = 0; latest && from < departures.length; from += AT_ONCE) {
    const assessed = assessDepartures(screening(plan, latest, from), now);
    [vintage, reason] = [assessed.vintage, assessed.reason];
    const comparison = before && planThen && !reason ? compareDepartures(screening(planThen, before, from), screening(plan, latest, from), now) : null;
    compared ??= !comparison ? null : comparison.comparable ? { issuedAt: before!.issuedAt } : { problem: comparison.reason };
    const earlier = new Map(comparison?.comparable ? comparison.matches.map((match) => [match.departure, match.earlier]) : []);
    for (const sample of assessed.samples) {
      const motoringMs = estimateMotoring(sample, plan);
      const reserves = viewReserves(evidence, plan, sample.departure, sample.arrival, staleAfterMs, motoringMs / HOUR);
      const weather = judge(sample, plan.criteria);
      const tank = weather.level === "catch" || weather.level === "good" ? tanks(reserves) : { catches: [], missing: [] };
      const [catches, missing] = [[...weather.catches, ...tank.catches], [...weather.missing, ...tank.missing]];
      const then = earlier.get(sample.departure);
      // Only the weather is compared. Unknown then or now is no change.
      const was = then ? judge(then, plan.criteria).level : "unknown";
      const change = was === "unknown" || weather.level === "unknown" || (was === "none") === (weather.level === "none") ? null : was === "none" ? "opened" : "closed";
      hours.push({ departure: sample.departure, arrival: sample.arrival, ...weather, level: weather.level === "none" ? "none" : missing.length ? "unknown" : catches.length ? "catch" : "good", catches, missing, change, motoringMs, sample, reserves });
    }
  }

  const periods = findPeriods(hours);
  const windows = periods.filter((period): period is PassageWindow => period.kind === "window");
  const best = windows.reduce<PassageWindow | null>((first, next) => (first === null || compare(next.best, first.best) < 0 ? next : first), null);
  return {
    name: passage.name,
    goal: linked?.revision.goal.objective ?? null,
    problem:
      best ? null
      : reason === "Forecast expired" ? "Forecast expired"
      : reason ? "No forecast"
      : hours.some(({ level }) => level === "unknown") ? "Not known"
      : "Not possible",
    days: Array.from({ length: dayCount + 1 }, (_, day) => today + day * DAY_H * HOUR),
    periods,
    windows,
    best,
    plan,
    vintage,
    mismatch: reason === "Forecast reference mismatch",
    compared,
  };
}

/**
 * The time on motoring legs, and on sailing legs with less wind, or wind closer to the bow, than the crew likes to sail
 * in. A rough estimate: it knows nothing about how the yacht sails.
 */
const estimateMotoring = ({ encounters }: Sample, { segments, criteria }: PassagePlan): number =>
  encounters.filter((met) => ["planned", "estimated"].includes(propulsionOf(met, segments, criteria))).reduce((sum, { from, until }) => sum + until - from, 0);

/** How one stretch is covered. Not known when the wind or its angle is missing and what is known does not settle it. */
export function propulsionOf({ segmentId, windKn, windAngleDeg }: Sample["encounters"][number], segments: PassagePlan["segments"], criteria: Criteria): "planned" | "estimated" | "sail" | "unknown" {
  if (segments.some(({ id, propulsion }) => id === segmentId && propulsion === "motor")) return "planned";
  if ((windKn !== null && windKn < criteria.preferredWindMinKn) || (windAngleDeg !== null && windAngleDeg < criteria.preferredAngleMinDeg)) return "estimated";
  return windKn === null || windAngleDeg === null ? "unknown" : "sail";
}
export const mostlyMotoring = ({ departure, arrival, motoringMs }: PassageHour): boolean => motoringMs * 2 >= arrival - departure;

/** What a passage comes to, however its time was worked out. */
export type Judged = Omit<PassageHour, "sample"> & { sample: Pick<Sample, "encounters" | "limits" | "unknown" | "knownMax"> };
export const judgeWeather = (sample: Judged["sample"], criteria: Criteria) => judge(sample, criteria);
export const judgeTanks = (reserves: PassageReserves | null) => tanks(reserves);
/** Limits end an opportunity, and coming close to one is a catch. The wind the crew prefers is no limit. */
function judge({ encounters, limits, unknown, knownMax }: Judged["sample"], criteria: Criteria): Pick<PassageHour, "level" | "catches" | "missing" | "over" | "room"> {
  const { gustKn, waveM } = knownMax;
  const periods = encounters.flatMap(({ periodS }) => (periodS === null ? [] : [periodS]));
  const periodS = periods.length ? Math.min(...periods) : null;
  const measures = [
    { limit: "Gust above limit", name: "gusts", value: gustKn, room: gustKn === null ? 0 : criteria.maxGustKn ? 1 - gustKn / criteria.maxGustKn : 0, text: `Gusts ${gustKn} kn, limit ${criteria.maxGustKn}`, worst: gustKn ?? 0 },
    { limit: "Wave height above limit", name: "waves", value: waveM, room: waveM === null ? 0 : criteria.maxWaveM ? 1 - waveM / criteria.maxWaveM : 0, text: `Waves ${waveM} m, limit ${criteria.maxWaveM}`, worst: waveM ?? 0 },
    { limit: "Short wave period", name: "wave spacing", value: periodS, room: periodS === null ? 0 : 1 - criteria.minPeriodS / periodS, text: `Waves ${periodS} s apart, limit ${criteria.minPeriodS}`, worst: -(periodS ?? 0) },
  ];
  const over = measures.filter(({ limit }) => limits.includes(limit)).map(({ limit, worst, text }) => ({ limit, worst, text }));
  const room = Math.max(0, Math.min(...measures.map((measure) => measure.room)));
  if (over.length) return { level: "none", catches: [], missing: [], over, room };
  if (unknown.length) {
    const others = unknown.filter((reason) => reason !== "No segment forecast").map((reason) => reason.toLowerCase());
    const missing = [...(others.length < unknown.length ? ["No forecast for the whole passage"] : []), ...(others.length ? [`Not usable: ${others.join(", ")}`] : [])];
    return { level: "unknown", catches: [], missing, over, room };
  }
  const catches: Catch[] = [];
  // Rounding must not turn exactly a tenth into less than that.
  for (const measure of measures) if (measure.room <= CLOSE + 1e-9) catches.push({ short: `${measure.name} close to your limit`, detail: measure.text });
  return { level: catches.length ? "catch" : "good", catches, missing: [], over, room };
}

/** Looked at only when the plan says what would be used. */
function tanks(reserves: PassageReserves | null): { catches: Catch[]; missing: string[] } {
  const found: { catches: Catch[]; missing: string[] } = { catches: [], missing: [] };
  for (const name of ["water", "fuel"] as const) {
    const arrival: Arrival | undefined = reserves?.[name];
    if (!arrival) continue;
    if (writeArrival(arrival).concern) found.catches.push({ short: `${name} ${arrival.belowNow || (arrival.usual && arrival.usual.margin <= 0) ? "short" : "may be short"}`, detail: null });
    if (!arrival.usual) found.missing.push(`${name === "water" ? "Water" : "Fuel"} on arrival not known`);
  }
  return found;
}

/** What an hour comes to, in a way that can be compared. */
export const summary = (hour: PassageHour): string => [hour.level, ...hour.catches.map(({ short }) => short), ...hour.missing, ...(hour.level !== "none" && mostlyMotoring(hour) ? ["mostly motoring"] : [])].join(", ");

export function splitHours(hours: readonly PassageHour[]): PassagePart[] {
  const parts: PassagePart[] = [];
  for (const hour of hours) {
    const last = parts.at(-1);
    if (last && summary(last.best) === summary(hour)) {
      last.until = hour.departure;
      // Among hours that come to the same, the least motoring comes first.
      if ((hour.motoringMs - last.best.motoringMs || compare(hour, last.best)) < 0) last.best = hour;
    } else parts.push({ from: hour.departure, until: hour.departure, best: hour });
  }
  return parts;
}

function findPeriods(hours: readonly PassageHour[]): (PassagePeriod | PassageWindow)[] {
  const periods: Stretch<"window" | "none" | "unknown">[] = [];
  for (const hour of hours) {
    const kind = hour.level === "good" || hour.level === "catch" ? "window" : hour.level;
    const last = periods.at(-1);
    if (last?.kind === kind && (kind !== "unknown" || last.hours[0]!.missing.join() === hour.missing.join())) {
      last.until = hour.departure;
      last.hours.push(hour);
    } else periods.push({ kind, from: hour.departure, until: hour.departure, hours: [hour] });
  }
  return periods.map((period) => {
    if (period.kind !== "window") return { ...period, kind: period.kind };
    const core = splitHours(period.hours).reduce((first, next) => (compare(next.best, first.best) < 0 ? next : first));
    return { ...period, kind: "window", best: core.best, core };
  });
}

/** Without a catch first, then the fewest, then not mostly motoring, then furthest from the limits. The earliest when all that is equal. */
function compare(a: PassageHour, b: PassageHour): number {
  const room = b.room - a.room;
  return a.catches.length - b.catches.length || Number(mostlyMotoring(a)) - Number(mostlyMotoring(b)) || (Math.abs(room) < 1e-9 ? 0 : room) || a.departure - b.departure;
}

/** Mon 09:00–12:00, or with both days when they differ. One time when both are the same. */
export function span(from: number, until: number, at: (time: number) => string): string {
  const [a, b] = [at(from), at(until)];
  if (from === until) return a;
  return `${a}–${sameDay(from, until, at) ? b.slice(-5) : b}`;
}
export const sameDay = (a: number, b: number, at: (time: number) => string): boolean => at(a).slice(0, -6) === at(b).slice(0, -6) && Math.abs(b - a) < DAY_H * HOUR;

/** Hours in a row as spans, such as Tue 06:00–11:00, Tue 14:00. */
export function writeHours(hours: readonly PassageHour[], write: (from: number, until: number) => string): string {
  const runs: { from: number; until: number }[] = [];
  for (const { departure } of hours) {
    const last = runs.at(-1);
    if (last?.until === departure - HOUR) last.until = departure;
    else runs.push({ from: departure, until: departure });
  }
  return runs.map(({ from, until }) => write(from, until)).join(", ");
}

/** The worst of each limit broken in a period. */
export function writeOver(hours: readonly PassageHour[]): string[] {
  const worst = new Map<string, PassageHour["over"][number]>();
  for (const found of hours.flatMap(({ over }) => over)) if (found.worst > (worst.get(found.limit)?.worst ?? -Infinity)) worst.set(found.limit, found);
  return [...worst.values()].map(({ text }) => text);
}

/** 2 of 3 h motoring. Nothing for less than an hour. */
export function writeMotoring({ departure, arrival, motoringMs }: PassageHour): string[] {
  const [motoring, whole] = [motoringMs, arrival - departure].map((ms) => Math.round(ms / HOUR)) as [number, number];
  return motoringMs < HOUR ? [] : [motoring === whole ? "motoring all the way" : `${motoring} of ${whole} h motoring`];
}
