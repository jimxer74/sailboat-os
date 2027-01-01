/**
 * When the crew can sail the route on the map: three times, each of them optional, and the departures that were worked out.
 *
 * passage-timing chooses the departures and works them out. This reads the times that were set, keeps the last result for
 * exactly what it was made from, and puts the departures in words. The way on the map stays while only the times change.
 */
import type { Evidence } from "./evidence.js";
import { troubleOfOrdered, type Ordered, type Place } from "./explore.js";
import { clock, day, exactly, readLocal } from "./format.js";
import { waypointSession, type Draft } from "./passage-draft/index.js";
import { timingSession, type Constraints, type TimingView } from "./passage-timing/index.js";
import type { PassageReserves } from "./passage-reserves.js";
import type { ResourceRules } from "./resources.js";
import { breaches, choiceOf, lookAtRoute, type Routes } from "./routes.js";
import { type Land, openWays, landRevision, readLand, studyRoutesOf } from "./study.js";

/** Ordered steps are already in chart metres. Use their occurrence IDs for the weather field. */
export function orderedRoutesOf(view: TimingView, land: Land | null): Routes | null {
  const ordered = view.ordered;
  if (!ordered?.comparison) return null;
  const { comparison, edges, field } = ordered;
  const samples = view.candidates.map(({ sample, id }) => ({ ...sample, id, reserves: null }));
  return {
    ...comparison, samples, names: { ordered: "Via waypoints" },
    currentTanks: { water: null, fuel: null }, receivedRevision: comparison.vintage?.revision ?? null,
    notes: ["One continuous passage through the points in order. Water, fuel and arrival reserves are unavailable."],
    ordered: { land, edges, field, frame: ordered.geometry.frame! },
  };
}

export const TIMES = { earliest: "Earliest departure", latest: "Latest departure", arrival: "Latest arrival" } as const;
export type TimeField = keyof typeof TIMES;
export type TimeTexts = Record<TimeField, string>;
export const FLEXIBLE: TimeTexts = { earliest: "", latest: "", arrival: "" };

/** In the time where the yacht is. Null constraints when two of them cannot both be kept. */
export function readTimes(texts: TimeTexts, utcOffsetMinutes: number): { constraints: Constraints; problem: null } | { constraints: null; problem: { field: TimeField; text: string } } {
  const at = {} as Record<TimeField, number | null>;
  for (const field of Object.keys(TIMES) as TimeField[]) {
    const time = texts[field] === "" ? null : readLocal(texts[field], utcOffsetMinutes);
    if (Number.isNaN(time)) return { constraints: null, problem: { field, text: "Not a whole date and time" } };
    at[field] = time;
  }
  const { earliest, latest, arrival } = at;
  if (earliest !== null && latest !== null && latest < earliest) return { constraints: null, problem: { field: "latest", text: "Before the earliest departure" } };
  if (earliest !== null && arrival !== null && arrival < earliest) return { constraints: null, problem: { field: "arrival", text: "Before the earliest departure" } };
  return { constraints: { earliestDeparture: earliest, latestDeparture: latest, latestArrival: arrival }, problem: null };
}

/** What stands beside the first and the last point: two short lines, and whether something is wrong with them. */
export type TimeLabel = { lines: [string, string]; wrong: boolean };
export function labelTimes(texts: TimeTexts, now: number, utcOffsetMinutes: number): { first: TimeLabel | null; last: TimeLabel | null } {
  const { problem } = readTimes(texts, utcOffsetMinutes);
  const read = (field: TimeField) => (texts[field] === "" ? null : readLocal(texts[field], utcOffsetMinutes));
  const hour = (at: number) => clock(at, utcOffsetMinutes).split(" ")[1]!;
  const when = (at: number) => (Number.isNaN(at) ? "?" : `${day(at, utcOffsetMinutes, now)} ${hour(at)}`);
  // An earliest departure that has gone by is no trouble. The two others are.
  const wrong = (field: TimeField) => problem?.field === field || (field !== "earliest" && (read(field) ?? Infinity) < now);
  const [from, until, by] = [read("earliest"), read("latest"), read("arrival")];
  const lines = (): [string, string] | null => {
    if (from === null) return until === null ? null : ["Leave by", when(until)];
    if (until === null) return ["Leave from", when(from)];
    const date = Number.isNaN(from) || Number.isNaN(until) ? null : day(from, utcOffsetMinutes, now);
    if (date === null || date !== day(until, utcOffsetMinutes, now)) return [`Leave ${when(from)}`, `to ${when(until)}`];
    return [`Leave ${date}`, from === until ? hour(from) : `${hour(from)} to ${hour(until)}`];
  };
  const leave = lines();
  return { first: leave && { lines: leave, wrong: wrong("earliest") || wrong("latest") }, last: by === null ? null : { lines: ["Arrive by", when(by)], wrong: wrong("arrival") } };
}

/**
 * Without an earliest departure still to come the search starts at the next full hour on the yacht's clock. So the same
 * departures are worked out as time goes on, and one that was chosen stays until it has passed. It is never told as a wish.
 */
export function fromFullHour(constraints: Constraints, now: number, utcOffsetMinutes: number): Constraints {
  const { earliestDeparture: from, latestDeparture: until, latestArrival: by } = constraints;
  if (from !== null && from >= now) return constraints;
  const [hour, offset] = [3_600_000, utcOffsetMinutes * 60_000];
  const next = Math.ceil((now + offset) / hour) * hour - offset;
  return next > Math.min(until ?? Infinity, by ?? Infinity) ? constraints : { ...constraints, earliestDeparture: next };
}

export type Way = { id: string; places: readonly Place[]; nm: number };
/** What is known of the way over the water, whatever the time. */
export type Drawn = { ways: Way[]; states: readonly string[]; trouble: string | null };
export type Timed = {
  state: "working" | "ready" | "failed";
  /** The points and the distance from land that it is about. */
  way: string;
  drawn: Drawn | null;
  /** Null while it is worked out, and when the times cannot be kept together. */
  view: TimingView | null;
  /** For Compare and Inspect. While it is worked out they are the earlier ones, for their names. */
  routes: Routes | null;
  ordered: Ordered | null;
};
export type TimedInput = { evidence: Evidence; rules: ResourceRules; points: readonly Place[]; draft: Draft; constraints: Constraints | null };

/** `done` is called when a result that is still wanted has come. */
export function rememberTiming(done: () => void) {
  const [timing, plain] = [timingSession(), waypointSession()];
  let last: (Timed & { key: string }) | null = null;
  const cancel = () => {
    timing.cancel();
    plain.cancel();
  };
  async function work({ evidence, rules, points, draft, constraints }: TimedInput): Promise<Omit<Timed, "state" | "way">> {
    let view: TimingView | null = null;
    if (constraints) {
      view = await timing.calculate({ evidence, rules, draft, constraints: fromFullHour(constraints, evidence.now, evidence.utcOffsetMinutes), ...(points.length > 2 ? { points } : {}) }).catch((error: unknown) => {
        // A route that ends where it starts has no timing yet. The way itself is still known.
        if (points.length > 2 && error instanceof RangeError) return null;
        throw error;
      });
    }
    // More turns in one leg are only looked for when nothing simpler is clear. From then on it is as a longer route.
    if (view?.study && !view.study.samples.length && constraints && (await plain.calculate(points, draft.marginM)).geometry.route)
      view = await timing.calculate({ evidence, rules, draft, constraints: fromFullHour(constraints, evidence.now, evidence.utcOffsetMinutes), points });
    if (view?.study) {
      const routes = studyRoutesOf(view.study, await readLand(view.study.frame));
      const { origin, destination } = view.study.endpoints;
      return { view, routes, ordered: null, drawn: { ways: openWays(routes), states: [origin, destination], trouble: routes.trouble ?? null } };
    }
    const ordered = view?.ordered ?? (await plain.calculate(points, draft.marginM));
    const { route, eligibility } = ordered.geometry;
    const routes = view && ordered.comparison ? orderedRoutesOf(view, await readLand(ordered.geometry.frame ?? undefined)) : null;
    return { view, routes, ordered, drawn: { ways: route ? [{ id: "ordered", places: [route.edges[0]!.from, ...route.edges.map(({ to }) => to)], nm: route.distanceNm }] : [], states: eligibility, trouble: troubleOfOrdered(ordered) } };
  }
  return {
    read(input: TimedInput): Timed {
      const { evidence, rules, points, draft, constraints } = input;
      const way = JSON.stringify([points, draft.marginM, landRevision()]);
      const key = JSON.stringify([way, draft, constraints, evidence.now, evidence.resources.water, evidence.resources.fuel, rules]);
      if (last?.key === key) return last;
      cancel();
      const same = last?.way === way ? last : null;
      const entry: NonNullable<typeof last> = { key, way, state: "working", drawn: same?.drawn ?? null, view: null, routes: same?.routes ?? null, ordered: null };
      last = entry;
      const end = (more: Partial<Timed>) => {
        if (last !== entry) return;
        Object.assign(entry, more);
        done();
      };
      work(input).then((result) => end({ state: "ready", ...result }), () => end({ state: "failed", drawn: null, routes: null }));
      return entry;
    },
    /** Nobody is looking. A result that is there stays for when they come back. */
    pause(): void {
      if (last?.state !== "working") return;
      cancel();
      last = { ...last, key: "" };
    },
    /** Another scenario, or the same one from its start. */
    forget(): void {
      cancel();
      last = null;
    },
  };
}

export const criteriaOf = ({ study, ordered, actualCriteria }: TimingView): Routes["criteria"] | null => actualCriteria ?? study?.criteria ?? ordered?.comparison?.criteria ?? null;
type Candidate = TimingView["candidates"][number];
/** Outside is outside what the crew asked for, their limits or their arrival. Wind that they only like less is not. It says nothing about safety. */
export type DepartureMark = { id: string; departure: number; arrival: number | null; kind: "within" | "outside" | "unknown"; candidate: Candidate; judged: Verdict };
/** As in Compare, with the tanks. The kind above is only about the weather and the arrival. */
export type Verdict = { level: "good" | "catch" | "none" | "unknown"; notes: readonly string[]; /** The same for departures that come to the same, without the figures. */ key: string; reserves: PassageReserves | null };
const NOT_JUDGED: Verdict = { level: "unknown", notes: ["Water and fuel are not worked out"], key: "", reserves: null };
/** Every way at every departure. */
export function marksOf(view: TimingView, routes: Routes | null = null): DepartureMark[] {
  const criteria = criteriaOf(view);
  return view.candidates.map((candidate) => {
    const { id, departure, arrival, sample, unknown, deadlineState } = candidate;
    const sampled = routes?.samples.find((each) => each.id === id);
    const hour = routes && sampled ? lookAtRoute(routes, choiceOf(routes, sampled), String).hour : null;
    const judged = hour ? { level: hour.level, notes: [...hour.catches.map(({ short, detail }) => detail ?? short), ...hour.missing], key: [hour.level, ...hour.catches.map(({ short }) => short), ...hour.missing].join(), reserves: hour.reserves } : NOT_JUDGED;
    return { id, departure, arrival, candidate, judged, kind: (criteria && breaches(sample, criteria).length) || deadlineState === "missed" ? "outside" : arrival === null || unknown.length ? "unknown" : "within" };
  });
}

/** What it comes to on the timeline: none when it is over a limit or late, and unknown before any colour. */
export const stateOf = ({ kind, judged }: DepartureMark): Verdict["level"] => (kind === "outside" ? "none" : kind === "unknown" ? "unknown" : judged.level);
const ORDER = ["good", "catch", "unknown", "none"] as const;
/** One for each departure: the way that comes to the best answer, and of those the one that arrives first. */
export function onePerDeparture(marks: readonly DepartureMark[]): DepartureMark[] {
  const rank = (mark: DepartureMark) => ORDER.indexOf(stateOf(mark));
  const best = new Map<number, DepartureMark>();
  for (const mark of marks) {
    const other = best.get(mark.departure);
    if (!other || rank(mark) < rank(other) || (rank(mark) === rank(other) && (mark.arrival ?? Infinity) < (other.arrival ?? Infinity))) best.set(mark.departure, mark);
  }
  return [...best.values()].sort((a, b) => a.departure - b.departure);
}

/** How much was looked at. Between the departures and after them nothing is worked out. */
export function writeSearch(view: TimingView, marks: DepartureMark[]): string {
  const { search } = view;
  const total = marks.length + search.omitted;
  const inside = marks.filter(({ kind }) => kind === "within");
  return [
    marks.length === 1 ? "1 departure worked out" : search.truncated ? `${marks.length} of ${total} hourly departures worked out` : `${marks.length} departures worked out, an hour apart at most`,
    `${inside.length} within your ${inside.every(({ judged }) => judged.level !== "unknown") ? "" : "weather "}limits`,
    ...(marks.some(({ kind }) => kind === "unknown") ? [`${marks.filter(({ kind }) => kind === "unknown").length} not wholly known`] : []),
    ...(search.constraints.latestArrival === null ? [] : [`${marks.filter(({ candidate }) => candidate.deadlineState === "met").length} arrive in time`]),
    ...(view.pathSearchTruncated ? ["not every way was looked at"] : []),
  ].join(" · ");
}

/** Why no departure could be worked out, when that is about the time and not about the way. */
export function writeStatus({ search }: TimingView): string | null {
  return search.status === "no-eligible-times" ? "these times have passed" : search.status === "outside-coverage" ? "no weather for these times" : search.status === "no-data" ? "the practice weather has ended" : null;
}
