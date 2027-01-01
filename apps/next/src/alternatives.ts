/**
 * The few departures that really differ, out of all that were worked out.
 *
 * It works out nothing and ranks nothing. Each one is a calculated candidate with its own id, the same as on the
 * timeline, in Compare and in Inspect, and stands here because it is first or best in one thing that can be told.
 */
import { spreadOf, type Share } from "./distribution.js";
import { breaches, traceOfRoute, type Routes } from "./routes.js";
import { storyOf, type SailStory } from "./sail-configurations.js";
import { illustrate } from "./wave-exposure.js";
import type { DepartureMark } from "./timing.js";

export type Alternative = {
  mark: DepartureMark;
  arrival: number;
  ms: number;
  nm: number | null;
  sailMs: number;
  motorMs: number;
  /** With the engine beside the sails. In neither of the other two. */
  assistedMs: number;
  /** Under engine with the reefed main up. */
  steadiedMs: number;
  waves: readonly [least: number, most: number];
  /** Of the steepest waves on the way, in deep water without a current. Null when it cannot be told for all of them. */
  steepness: number | null;
  /** How much of the time is in each range of wind and of waves. */
  wind: readonly Share[];
  height: readonly Share[];
  /** Where the waves come from against the heading, following seas first. */
  from: readonly Share[];
  /** The strongest. Null when it is not known for all of the way. */
  gustKn: number | null;
  /** Null where the sails were no part of the calculation. */
  sails: SailStory | null;
  over: string[];
  /** What it is first or best in among all that it was taken from. Empty when there was only one. */
  best: string[];
};
/** `within` is false when none keeps to the limits and the arrival, so that none is taken for a good one. */
export type Alternatives = { list: Alternative[]; within: boolean };

/** Less than a tenth is not a difference that is worth telling. */
const DISTINCT = 0.1;
type Figure = (each: Alternative) => number;
/** Less is better in each of them. */
const arrives: Figure = ({ arrival }) => arrival;
const motors: Figure = ({ sailMs, ms }) => (ms - sailMs) / ms;
const highest: Figure = ({ waves }) => waves[1];
const lasts: Figure = ({ ms }) => ms;
const NAMES: readonly (readonly [string, Figure])[] = [["Arrives first", arrives], ["Most sailing", motors], ["Lowest waves", highest], ["Shortest", lasts]];

/** Null when a part of it is not known, or no arrival. */
export const figuresOf = (mark: DepartureMark, criteria: Routes["criteria"]): Alternative | null => read(mark, criteria)[0] ?? null;
export function forecastFigures(mark: DepartureMark, criteria: Routes["criteria"]) {
  return read(mark, criteria, true)[0] ?? null;
}

/** Examples of different times, tracks and propulsion, never a safety ranking. */
export function forecastChoices(marks: DepartureMark[], criteria: Routes["criteria"]) {
  const all = marks.flatMap(mark => read(mark,criteria,true)).sort((a,b) => a.mark.departure-b.mark.departure);
  if (!all.length) return [];
  const first = all[0]!;
  const selected = new Set([first]);
  const choose = (match: (row: Alternative) => boolean) => {
    const row = all.find(r => !selected.has(r) && match(r));
    if (row && selected.size < 5) selected.add(row);
  };
  choose(r => r.mark.departure === all.at(-1)!.mark.departure && r.mark.departure !== first.mark.departure);
  choose(r => !!r.motorMs !== !!first.motorMs);
  choose(r => r.mark.candidate.pathId !== first.mark.candidate.pathId);
  choose(r => r.mark.departure >= (first.mark.departure + all.at(-1)!.mark.departure)/2 &&
    [...selected].every(s => s.mark.departure !== r.mark.departure));
  return [...selected];
}

function read(mark: DepartureMark, criteria: Routes["criteria"], actual = false): Alternative[] {
  const { sample, estimate, unknown } = mark.candidate;
  const trace = traceOfRoute(sample);
  // With a part that is not known there is nothing to set beside the others.
  if (!estimate || unknown.some(field => !actual || !["Gust","Wave period"].includes(field)) || !trace) return [];
  const spread = spreadOf(trace);
  const time = (kind: string) => spread.sail.shares.filter((share) => share.kind === kind).reduce((sum, { ms }) => sum + ms, 0);
  const waves = trace.encounters.flatMap(({ waveM }) => waveM ?? []);
  if (time("unknown") || waves.length !== trace.encounters.length) return [];
  const steep = trace.encounters.flatMap((stretch) => (stretch.waveM === 0 ? 0 : illustrate(stretch)?.steepness) ?? []);
  return [{ mark, arrival: estimate.arrival, ms: estimate.arrival - mark.departure, nm: estimate.distanceNm, sailMs: time("sail"), motorMs: time("motor"), assistedMs: time("assisted"), steadiedMs: time("steadied"), waves: [Math.min(...waves), Math.max(...waves)], steepness: !actual && steep.length === trace.encounters.length ? Math.max(...steep) : null, wind: spread.wind.shares, height: spread.height.shares, from: spread.direction.shares, gustKn: spread.gust.partly ? null : spread.gust.value, sails: storyOf(sample.steps), over: breaches(sample, criteria), best: [] }];
}

export function alternativesOf(marks: readonly DepartureMark[], criteria: Routes["criteria"]): Alternatives {
  const all = marks.flatMap((mark) => read(mark, criteria));
  const inside = all.filter(({ mark }) => mark.kind === "within");
  const from = inside.length ? inside : all;
  if (!from.length) return { list: [], within: false };
  const least = (of: Figure) => from.reduce((best, each) => (of(each) < of(best) || (of(each) === of(best) && each.arrival < best.arrival) ? each : best));
  const list = [least(arrives)];
  for (const [of, whole] of [[motors, 1], [highest, null], [lasts, null]] as const) {
    const found = least(of);
    if (list.every((each) => of(each) - of(found) >= DISTINCT * (whole ?? of(each)) && of(each) > of(found))) list.push(found);
  }
  // Not when all of them are the same in it, and not when two of them share it.
  const leads = (each: Alternative, of: Figure) => of(each) === of(least(of)) && from.some((other) => of(other) > of(each)) && list.every((other) => other === each || of(other) > of(each));
  for (const each of list) each.best = NAMES.filter(([, of]) => leads(each, of)).map(([name]) => name);
  return { list: paired(list, from), within: inside.length > 0 };
}

/** Each with the same departure that handles the sails or the engine the other way, when there is one, in the order that they leave. */
export function paired(list: Alternative[], from: readonly Alternative[]): Alternative[] {
  // Beside one that changes sails on the way stands the same departure without that, when there is one.
  for (const each of [...list]) {
    const without = each.sails?.changes.length ? from.find((other) => other.mark.departure === each.mark.departure && other.mark.candidate.pathId === each.mark.candidate.pathId && other.sails?.changes.length === 0) : undefined;
    if (!without) continue;
    without.best = [...without.best, "No sail change"];
    if (!list.includes(without)) list.push(without);
  }
  // And beside one with the engine the same departure under sail alone.
  for (const each of [...list]) {
    const without = each.assistedMs ? from.find((other) => other.mark.departure === each.mark.departure && other.mark.candidate.pathId === each.mark.candidate.pathId && !other.assistedMs && !other.motorMs) : undefined;
    if (!without) continue;
    if (!without.best.includes("Most sailing")) without.best = [...without.best, "No engine"];
    if (!list.includes(without)) list.push(without);
  }
  // And beside one that motors with the sails down the same departure with the main up. They are alike in all that is known.
  for (const each of [...list]) {
    const other = each.sails?.first === "down" ? from.find((one) => one.mark.departure === each.mark.departure && one.mark.candidate.pathId === each.mark.candidate.pathId && one.steadiedMs) : undefined;
    if (!other || list.includes(other)) continue;
    const both = each.best.length ? each.best : ["Earliest"];
    other.best = [...both, "Main up"];
    each.best = [...both, "Sails down"];
    list.push(other);
  }
  // Where none motors with the main up, beside one that motors stands the same departure under sail. It is the first to arrive.
  for (const each of [...list]) {
    if (each.sails?.first !== "down" || from.some(({ steadiedMs }) => steadiedMs)) continue;
    const same = (one: Alternative) => one.mark.departure === each.mark.departure && one.mark.candidate.pathId === each.mark.candidate.pathId && one.sailMs === one.ms;
    if (list.some(same)) continue;
    const sailing = from.filter(same).sort((a, b) => a.arrival - b.arrival)[0];
    if (!sailing) continue;
    sailing.best = [...sailing.best, "Under sail"];
    list.push(sailing);
  }
  return list.sort((a, b) => a.mark.departure - b.mark.departure || a.arrival - b.arrival);
}
