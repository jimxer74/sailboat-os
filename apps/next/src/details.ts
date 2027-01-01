/**
 * The conditions of one passage as a few cells in a row, each with the value to write in it.
 *
 * It works out no weather. A cell covers the stretches in its time, so it has the value to look out for among them: the
 * strongest wind, the highest waves, the shortest period. What is missing in any part of it is said, and never left out.
 */
import { turnDeg } from "./angle.js";
import type { Moment } from "./inspect.js";
import { apparentWind, legAt, type Leg } from "./sail-plan.js";

const MINUTE = 60_000;
const LENGTHS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].map((minutes) => minutes * MINUTE);
/** As many as have room for their value on a phone. */
const MOST = 8;

/** `partly` is when something else in the same time is not known. */
export type Cell = { value: number | null; partly: boolean };
/** Where it comes from: against the bow, positive to starboard, and against north. */
export type From = { bow: number | null; north: number | null; /** Without its side, when only that is known. */ off: number | null };
export type Slot = { from: number; until: number; wind: Cell; apparent: Cell; gust: Cell; wave: Cell; period: Cell; windFrom: From; apparentFrom: From; waveFrom: From };
export type Felt = { kn: number; from: From };

export const NOWHERE: From = { bow: null, north: null, off: null };
const north = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

export function windFromAt({ windFromBowDeg, windAngleDeg }: Moment, leg: Leg | null): From {
  return { bow: windFromBowDeg, north: leg?.windFromDeg == null ? null : north(leg.windFromDeg), off: windAngleDeg };
}
export function waveFromAt({ waveAngleDeg }: Moment, leg: Leg | null): From {
  const known = leg?.waveFromDeg != null && waveAngleDeg !== null;
  return { bow: known ? turnDeg(leg.headingDeg, leg.waveFromDeg!) : null, north: known ? north(leg.waveFromDeg!) : null, off: waveAngleDeg };
}
export function feltAt({ windKn }: Moment, leg: Leg | null): Felt | null {
  const felt = apparentWind(windKn, leg);
  return felt && { kn: felt.kn, from: { bow: felt.deg, north: felt.deg === null ? null : north(leg!.headingDeg + felt.deg), off: felt.deg === null ? null : Math.abs(felt.deg) } };
}

/** Of equal length from the departure. A last one that would be less than half as long belongs to the one before it. */
export function slotTimes(from: number, until: number): { from: number; until: number }[] {
  const length = LENGTHS.find((each) => (until - from) / each <= MOST) ?? Math.ceil((until - from) / MOST / LENGTHS.at(-1)!) * LENGTHS.at(-1)!;
  const count = Math.max(1, Math.round((until - from) / length));
  return Array.from({ length: count }, (_, index) => ({ from: from + index * length, until: index === count - 1 ? until : from + (index + 1) * length }));
}

export function slotsOf(moments: readonly Moment[], legs: readonly Leg[]): Slot[] {
  return slotTimes(moments[0]!.from, moments.at(-1)!.until).map(({ from, until }) => {
    const met = moments.filter((moment) => moment.from < until && moment.until > from).map((moment) => { const leg = legAt(legs, moment.from); return { moment, leg, felt: feltAt(moment, leg) }; });
    // Time that no stretch is about is not known either.
    const whole = met.reduce((sum, { moment }) => sum + Math.min(until, moment.until) - Math.max(from, moment.from), 0) >= until - from;
    type Met = (typeof met)[number];
    const worst = (valueOf: (each: Met) => number | null, by: 1 | -1 = 1): { cell: Cell; at: Met | null } => {
      let at: Met | null = null;
      for (const each of met) {
        const value = valueOf(each);
        if (value !== null && (at === null || (value - valueOf(at)!) * by > 0)) at = each;
      }
      return { cell: { value: at && valueOf(at), partly: !whole || met.some((each) => valueOf(each) === null) }, at };
    };
    const [wind, apparent, gust, wave, period] = [worst(({ moment }) => moment.windKn), worst(({ felt }) => felt?.kn ?? null), worst(({ moment }) => moment.gustKn), worst(({ moment }) => moment.waveM), worst(({ moment }) => moment.periodS, -1)];
    return {
      from, until, wind: wind.cell, apparent: apparent.cell, gust: gust.cell, wave: wave.cell, period: period.cell,
      windFrom: wind.at ? windFromAt(wind.at.moment, wind.at.leg) : NOWHERE, apparentFrom: apparent.at?.felt?.from ?? NOWHERE, waveFrom: wave.at ? waveFromAt(wave.at.moment, wave.at.leg) : NOWHERE,
    };
  });
}

/** As it is written in a cell, and out in full beside the name. */
export const writeFrom = ({ bow, north: from, off }: From, relative: boolean, full = false): string | null => {
  if (!relative) return from === null ? null : `${String(from).padStart(3, "0")}°`;
  if (bow === null) return off === null ? null : `${Math.round(off)}°`;
  const deg = Math.round(bow);
  if (deg === 0 || Math.abs(deg) === 180) return full ? (deg === 0 ? "ahead" : "astern") : `${Math.abs(deg)}°`;
  return `${Math.abs(deg)}°${full ? (deg < 0 ? " port" : " starboard") : deg < 0 ? "P" : "S"}`;
};
/** Dark or light letters, whichever can be read on a colour of the scales. */
export function inkOn(colour: string): string {
  const [red, green, blue] = colour.match(/\d+/g)!.map((channel) => { const part = Number(channel) / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.179 ? "#000" : "#fff";
}
