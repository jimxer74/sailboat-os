/**
 * How the hours of one passage are spread over points of sail, wind and waves.
 *
 * It only adds up the stretches that the passage idea has already met, by how long each lasts. Every stretch is in one
 * category of each spread, and one that is not known is in its own, so each spread always adds up to the whole passage.
 */
import { propulsionOf, type PassageHour } from "./passage.js";
import { bandOf, WAVE_BANDS, waveColour, WIND_BANDS, type Band } from "./ramp.js";
import type { SailsSet } from "./sail-configurations.js";
import type { PassagePlan } from "./scenario.js";

export type Share = { name: string; ms: number; kind: "sail" | "assisted" | "steadied" | "motor" | "direction" | "magnitude" | "unknown"; colour: string | null };
/** `title` is null when the row it opens from says it already. */
export type Spread = { title: string | null; shares: Share[] };
/** The strongest or shortest that is known, and how long it is past the crew's limit. */
export type Extreme = { value: number | null; pastMs: number; partly: boolean };
export type Distribution = { totalMs: number; sail: Spread; wind: Spread; gust: Extreme; height: Spread; direction: Spread; period: Extreme };

export type Encounter = PassageHour["sample"]["encounters"][number];
/** One passage as stretches that follow each other, whether its legs were given or its route was calculated. */
export type Trace = {
  departure: number;
  /** The end of the last stretch. */
  arrival: number;
  encounters: readonly Encounter[];
  /** The point of sail or the engine for one stretch. Null when it is not known. */
  sailOf: (met: Encounter) => string | null;
  /** Where the wind comes from against the bow, positive to starboard. Null when the side is not known. */
  windFromBowOf: (met: Encounter) => number | null;
  /** Only where the sails were part of the calculation. */
  sailsOf?: (met: Encounter) => SailsSet | null;
  /** Whether the engine runs beside the sails. The point of sail is then that of `sailOf`. */
  assistedOf?: (met: Encounter) => boolean;
  /** Whether she motors with the reefed main up. */
  steadiedOf?: (met: Encounter) => boolean;
};

/** Lower ends belong to a category and upper ends do not, except that the last one takes 180°. */
const POINTS_OF_SAIL = [{ name: "Close, under 60°", below: 60 }, { name: "Beam, 60–120°", below: 120 }, { name: "Downwind, 120–180°", below: Infinity }] as const;
/** From the worst to the best, in the colours of the wave heights (owner direction, 1 January 2027). */
const WAVE_SIDES = [
  { name: "Head, under 45°", below: 45, colour: waveColour(2) }, { name: "Beam, 45–90°", below: 90, colour: waveColour(1.25) },
  { name: "Quartering, 90–135°", below: 135, colour: waveColour(0.75) }, { name: "Following, 135–180°", below: Infinity, colour: waveColour(0.25) },
] as const;
const PLANNED = "Motor, planned";
const ESTIMATED = "Motor, estimated";
/** From the yacht's own speeds on a calculated route. */
export const MODELLED = "Motor, calculated";
export const ASSISTED = "Sail + engine";
export const STEADIED = "Motor + reefed main";
const FLAT = "No waves";
const UNKNOWN = "Not known";

const sideOf = (sides: readonly { name: string; below: number }[], angle: number): string => sides.find(({ below }) => angle < below)!.name;

export const pointOfSail = (windAngleDeg: number | null): string | null => (windAngleDeg === null ? null : sideOf(POINTS_OF_SAIL, windAngleDeg));
/** The point of sail or the engine for one stretch of a passage idea. */
export const sailName = (met: Encounter, segments: PassagePlan["segments"], criteria: PassagePlan["criteria"]): string | null =>
  ({ planned: PLANNED, estimated: ESTIMATED, sail: pointOfSail(met.windAngleDeg), unknown: null })[propulsionOf(met, segments, criteria)];
/** Where the waves come from against the heading. Null when it is not known. */
export const waveSideName = ({ waveAngleDeg, waveM }: Pick<Encounter, "waveAngleDeg" | "waveM">): string | null => (waveM === 0 ? FLAT : waveAngleDeg === null ? null : sideOf(WAVE_SIDES, waveAngleDeg));

export const distribute = ({ departure, arrival, sample: { encounters } }: PassageHour, { segments, criteria }: PassagePlan): Distribution =>
  spreadOf({ departure, arrival, encounters, sailOf: (met) => sailName(met, segments, criteria) });

export function spreadOf({ departure, arrival, encounters, sailOf, assistedOf, steadiedOf }: Omit<Trace, "windFromBowOf">): Distribution {
  const time = (has: (met: Encounter) => boolean) => encounters.filter(has).reduce((sum, { from, until }) => sum + until - from, 0);
  const spread = (title: string | null, categories: Omit<Share, "ms">[], nameOf: (met: Encounter) => string | null): Spread => ({
    title,
    shares: [...categories, { name: UNKNOWN, kind: "unknown" as const, colour: null }].map((category) => ({ ...category, ms: time((met) => (nameOf(met) ?? UNKNOWN) === category.name) })),
  });
  const magnitudes = (bands: readonly Band[]) => bands.map(({ name, colour }) => ({ name, colour, kind: "magnitude" as const }));
  const extreme = (key: "gustKn" | "periodS", limit: string, pick: (...values: number[]) => number): Extreme => {
    const values = encounters.flatMap((met) => met[key] ?? []);
    return { value: values.length ? pick(...values) : null, pastMs: time(({ limits }) => limits.includes(limit)), partly: values.length < encounters.length };
  };
  return {
    totalMs: arrival - departure,
    sail: spread(
      null,
      [...POINTS_OF_SAIL.map(({ name }) => ({ name, kind: "sail" as const, colour: null })), ...(assistedOf ? [{ name: ASSISTED, kind: "assisted" as const, colour: null }] : []), ...(steadiedOf ? [{ name: STEADIED, kind: "steadied" as const, colour: null }] : []), ...[PLANNED, ESTIMATED, MODELLED].map((name) => ({ name, kind: "motor" as const, colour: null }))],
      // An hour with both is only here, so that the parts still make the whole.
      (met) => (assistedOf?.(met) ? ASSISTED : steadiedOf?.(met) ? STEADIED : sailOf(met)),
    ),
    // With gusts below the wind one of the two is wrong, and nobody knows which.
    wind: spread(null, magnitudes(WIND_BANDS), ({ windKn, unknown }) => (windKn === null || unknown.includes("Inconsistent gust") ? null : bandOf(WIND_BANDS, windKn).name)),
    gust: extreme("gustKn", "Gust above limit", Math.max),
    height: spread("Height", magnitudes(WAVE_BANDS), ({ waveM }) => (waveM === null ? null : bandOf(WAVE_BANDS, waveM).name)),
    // Flat water comes from nowhere. It has the colour of the lowest waves.
    direction: spread("From", [...[...WAVE_SIDES].reverse(), ...(encounters.some(({ waveM }) => waveM === 0) || steadiedOf ? [{ name: FLAT, colour: waveColour(0) }] : [])].map(({ name, colour }) => ({ name, colour, kind: "direction" as const })), waveSideName),
    period: extreme("periodS", "Short wave period", Math.min),
  };
}

export type Unit = "hours" | "percent";

/** How much of a passage is under sail. Not all and not nothing unless it really is. */
export const sailingShare = (motorMs: number, totalMs: number): string => `${motorMs <= 0 ? 100 : motorMs >= totalMs ? 0 : Math.min(99, Math.max(1, Math.round(100 - (100 * motorMs) / totalMs)))}%`;

/** What each share is called, rounded so that together they still make the whole: to a tenth of an hour, or a percent. */
export function writeShares(shares: readonly Share[], totalMs: number, unit: Unit): string[] {
  const [size, end] = unit === "percent" ? [totalMs / 100, "%"] : [360_000, " h"];
  const exact = shares.map(({ ms }) => ms / size);
  const parts = exact.map(Math.floor);
  const order = exact.map((value, index) => ({ index, rest: value - parts[index]! })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  let left = Math.round(totalMs / size) - parts.reduce((sum, part) => sum + part, 0);
  for (const { index, rest } of order) if (left > 0 && rest > 0) (parts[index]! += 1), (left -= 1);
  return parts.map((part, index) => {
    const step = unit === "percent" ? 1 : 0.1;
    if (part === 0 && exact[index]! > 0) return `<${step}${end}`;
    return `${unit === "percent" ? part : part / 10}${end}`;
  });
}
