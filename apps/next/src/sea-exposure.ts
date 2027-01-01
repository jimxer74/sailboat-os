/**
 * How long one passage is in a sea that the skipper describes, and whether that is at one stretch.
 *
 * The description is a filter to look with: height, period and direction together, as entered. It is no comfort limit and
 * says nothing about safety, the yacht or the crew. The passage is the one that was worked out. Nothing is added to it.
 */
import { waveSideName, type Trace } from "./distribution.js";

export type SeaSide = "Head" | "Beam" | "Quartering" | "Following";
/** All of it has to be true at once. Height from `atLeastM` on, period under `periodBelowS`, or any when that is null. */
export type SeaFilter = { atLeastM: number; periodBelowS: number | null; sides: readonly SeaSide[] };
/** Other is known not to be that sea, which does not make it an easy one. */
export type SeaPart = { from: number; until: number; kind: "match" | "other" | "unknown" };
export type SeaExposure = {
  /** In a row and without a hole, from leaving to the end of what was worked out. */
  parts: SeaPart[];
  matchMs: number; otherMs: number; unknownMs: number;
  /** The first of the longest. Null when there is none that is known. */
  longest: { from: number; until: number } | null;
  /** Known other sea between the first and the last of it. It is no promise of rest. */
  betweenMs: number;
  /** False with anything that is not known, or without an arrival. Then there may be more of it, and for longer. */
  complete: boolean;
};

type Sea = Pick<Trace["encounters"][number], "waveM" | "periodS" | "waveAngleDeg">;

/** One thing that is known to be different settles it, whatever else is missing. Flat water has no direction and needs none. */
function kindOf(sea: Sea, { atLeastM, periodBelowS, sides }: SeaFilter): SeaPart["kind"] {
  const { waveM, periodS } = sea;
  const side = waveSideName(sea)?.split(",")[0] ?? null;
  const answers = [
    waveM === null ? null : waveM > 0 && waveM >= atLeastM,
    periodBelowS === null ? true : periodS === null ? null : periodS < periodBelowS,
    side === null ? null : (sides as readonly string[]).includes(side),
  ];
  return answers.includes(false) ? "other" : answers.includes(null) ? "unknown" : "match";
}

/** Null when the filter says nothing, or when two stretches are at the same time and nobody knows which is right. */
export function seaExposure({ departure, arrival, encounters }: Pick<Trace, "departure" | "arrival" | "encounters">, filter: SeaFilter, arrives: boolean): SeaExposure | null {
  if (!(filter.atLeastM >= 0 && filter.atLeastM <= 40) || (filter.periodBelowS !== null && !(filter.periodBelowS > 0 && filter.periodBelowS <= 60)) || !filter.sides.length || !(arrival > departure)) return null;
  const parts: SeaPart[] = [];
  const add = (from: number, until: number, kind: SeaPart["kind"]) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.until = until;
    else parts.push({ from, until, kind });
  };
  let at = departure;
  for (const met of encounters) {
    if (met.from < at || met.until <= met.from || met.until > arrival) return null;
    if (met.from > at) add(at, met.from, "unknown");
    add(met.from, met.until, kindOf(met, filter));
    at = met.until;
  }
  if (at < arrival) add(at, arrival, "unknown");
  const long = ({ from, until }: SeaPart) => until - from;
  const sum = (list: readonly SeaPart[], kind: SeaPart["kind"]) => list.reduce((ms, part) => ms + (part.kind === kind ? long(part) : 0), 0);
  const matches = parts.filter(({ kind }) => kind === "match");
  const longest = matches.reduce<SeaPart | null>((best, part) => (best && long(best) >= long(part) ? best : part), null);
  const between = matches.length ? parts.slice(parts.indexOf(matches[0]!), parts.indexOf(matches.at(-1)!)) : [];
  const unknownMs = sum(parts, "unknown");
  return {
    parts, matchMs: sum(parts, "match"), otherMs: sum(parts, "other"), unknownMs,
    longest: longest && { from: longest.from, until: longest.until },
    betweenMs: sum(between, "other"), complete: arrives && unknownMs === 0,
  };
}
