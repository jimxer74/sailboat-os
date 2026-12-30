/**
 * How the hours of one passage are spread over points of sail, wind and waves.
 *
 * It only adds up the stretches that the passage idea has already met, by how long each lasts. Every stretch is in one
 * category of each spread, and one that is not known is in its own, so each spread always adds up to the whole passage.
 */
import { propulsionOf, type PassageHour } from "./passage.js";
import { bandOf, WAVE_BANDS, WIND_BANDS, type Band } from "./ramp.js";
import type { PassagePlan } from "./scenario.js";

export type Share = { name: string; ms: number; kind: "sail" | "motor" | "direction" | "magnitude" | "unknown"; colour: string | null };
/** `title` is null when the row it opens from says it already. */
export type Spread = { title: string | null; shares: Share[] };
/** The strongest or shortest that is known, and how long it is past the crew's limit. */
export type Extreme = { value: number | null; pastMs: number; partly: boolean };
export type Distribution = { totalMs: number; sail: Spread; wind: Spread; gust: Extreme; height: Spread; direction: Spread; period: Extreme };

type Encounter = PassageHour["sample"]["encounters"][number];

/** Lower ends belong to a category and upper ends do not, except that the last one takes 180°. */
const POINTS_OF_SAIL = [{ name: "Close, under 60°", below: 60 }, { name: "Beam, 60–120°", below: 120 }, { name: "Downwind, 120–180°", below: Infinity }] as const;
const WAVE_SIDES = [{ name: "Ahead, under 45°", below: 45 }, { name: "Beam, 45–90°", below: 90 }, { name: "Quarter, 90–135°", below: 135 }, { name: "Astern, 135–180°", below: Infinity }] as const;
const PLANNED = "Motor, planned";
const ESTIMATED = "Motor, estimated";
const UNKNOWN = "Not known";

const sideOf = (sides: readonly { name: string; below: number }[], angle: number): string => sides.find(({ below }) => angle < below)!.name;

/** The point of sail or the engine for one stretch. Null when it is not known. */
export const sailName = (met: Encounter, segments: PassagePlan["segments"], criteria: PassagePlan["criteria"]): string | null =>
  ({ planned: PLANNED, estimated: ESTIMATED, sail: met.windAngleDeg === null ? null : sideOf(POINTS_OF_SAIL, met.windAngleDeg), unknown: null })[propulsionOf(met, segments, criteria)];
/** Where the waves come from against the heading. Null when it is not known. */
export const waveSideName = ({ waveAngleDeg }: Pick<Encounter, "waveAngleDeg">): string | null => (waveAngleDeg === null ? null : sideOf(WAVE_SIDES, waveAngleDeg));

export function distribute({ departure, arrival, sample: { encounters } }: PassageHour, { segments, criteria }: PassagePlan): Distribution {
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
      [...POINTS_OF_SAIL.map(({ name }) => ({ name, kind: "sail" as const, colour: null })), ...[PLANNED, ESTIMATED].map((name) => ({ name, kind: "motor" as const, colour: null }))],
      (met) => sailName(met, segments, criteria),
    ),
    // With gusts below the wind one of the two is wrong, and nobody knows which.
    wind: spread(null, magnitudes(WIND_BANDS), ({ windKn, unknown }) => (windKn === null || unknown.includes("Inconsistent gust") ? null : bandOf(WIND_BANDS, windKn).name)),
    gust: extreme("gustKn", "Gust above limit", Math.max),
    height: spread("Height", magnitudes(WAVE_BANDS), ({ waveM }) => (waveM === null ? null : bandOf(WAVE_BANDS, waveM).name)),
    direction: spread("From", WAVE_SIDES.map(({ name }) => ({ name, kind: "direction" as const, colour: null })), waveSideName),
    period: extreme("periodS", "Short wave period", Math.min),
  };
}

export type Unit = "hours" | "percent";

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
