/**
 * One compared passage in the order it would happen, for looking along it.
 *
 * It only lays out the stretches the passage idea has already met. A stretch has one value for all of its time, nothing
 * is worked out between two of them, and what is not known stays null. It needs no route or map, only stretches.
 */
import { sailName, waveSideName, type Trace } from "./distribution.js";
import type { PassageHour } from "./passage.js";
import type { PassagePlan, Scenario } from "./scenario.js";
import { turnDeg } from "./angle.js";
import type { SailsSet } from "./sail-configurations.js";

type Rows = NonNullable<Scenario["passage"]>["forecasts"][number]["intervals"];

export type Moment = {
  from: number;
  until: number;
  /** A point of sail or the engine, as in the spread of hours. */
  sail: string | null;
  windAngleDeg: number | null;
  /** The same angle with its side: positive when the wind comes over the starboard side. */
  windFromBowDeg: number | null;
  windKn: number | null;
  gustKn: number | null;
  waveM: number | null;
  waveSide: string | null;
  waveAngleDeg: number | null;
  periodS: number | null;
  /** The crew's limits that are known to be broken, with figures, also when something else is missing. */
  over: string[];
  /** Why something is missing, when the missing figure does not say it. */
  gaps: string[];
  /** Only where the sails were part of the calculation. */
  sails?: SailsSet | null;
  /** The engine runs beside the sails. */
  assisted?: boolean;
  /** She motors with the reefed main up. */
  steadied?: boolean;
};

const GAPS: Record<string, string> = {
  "No segment forecast": "No forecast for this time",
  "Overlapping segment forecasts": "Two forecasts for this time",
  "Inconsistent gust": "Gusts are given below the wind",
  Heading: "Heading not known",
};

/** `rows` is the forecast the hour was judged with. It is read only for the side the wind comes from. */
export function lookAlong({ sample: { encounters } }: PassageHour, { segments, criteria }: PassagePlan, rows: readonly Rows[number][] = []): Moment[] {
  const sideOf = ({ segmentId, from, until, windAngleDeg }: PassageHour["sample"]["encounters"][number]): number | null => {
    const heading = segments.find(({ id }) => id === segmentId)?.headingDeg ?? null;
    const wind = rows.find((row) => row.segmentId === segmentId && row.from <= from && row.until >= until)?.windFromDeg ?? null;
    if (windAngleDeg === null || heading === null || wind === null) return null;
    const deg = turnDeg(heading, wind);
    return Math.abs(Math.abs(deg) - windAngleDeg) < 0.01 ? deg : null;
  };
  return follow({ encounters, sailOf: (met) => sailName(met, segments, criteria), windFromBowOf: sideOf }, criteria);
}

export function follow({ encounters, sailOf, windFromBowOf, sailsOf, assistedOf, steadiedOf }: Pick<Trace, "encounters" | "sailOf" | "windFromBowOf" | "sailsOf" | "assistedOf" | "steadiedOf">, criteria: PassagePlan["criteria"]): Moment[] {
  return encounters.map((met) => {
    const { from, until, windAngleDeg, gustKn, waveM, waveAngleDeg, periodS, limits, unknown } = met;
    return {
      from, until, windAngleDeg, gustKn, waveM, waveAngleDeg, periodS,
      windFromBowDeg: windFromBowOf(met),
      sail: sailOf(met),
      ...(sailsOf ? { sails: sailsOf(met) } : {}),
      ...(assistedOf?.(met) ? { assisted: true } : {}),
      ...(steadiedOf?.(met) ? { steadied: true } : {}),
      windKn: unknown.includes("Inconsistent gust") ? null : met.windKn,
      waveSide: waveSideName(met),
      over: [
        ...(limits.includes("Gust above limit") ? [`Gusts ${gustKn} kn, limit ${criteria.maxGustKn}`] : []),
        ...(limits.includes("Wave height above limit") ? [`Waves ${waveM} m, limit ${criteria.maxWaveM}`] : []),
        ...(limits.includes("Short wave period") ? [`Waves ${periodS} s apart, limit ${criteria.minPeriodS}`] : []),
      ],
      gaps: unknown.flatMap((reason) => GAPS[reason] ?? []),
    };
  });
}

/** What is over a limit, "No" only when everything that has a limit is known, and otherwise null. */
export const writeOverAt = ({ over, gustKn, waveM, periodS, gaps }: Moment): string | null =>
  over.length ? over.join(". ") : gustKn === null || waveM === null || periodS === null || gaps.includes(GAPS["Inconsistent gust"]!) ? null : "No";

/** The stretch at a time. A boundary belongs to the stretch it starts, and the arrival to the last one. */
export const momentAt = (moments: readonly Moment[], time: number): Moment => moments.find(({ until }) => time < until) ?? moments.at(-1)!;

/** The start of the stretch before or after, or the arrival. Null at either end. */
export function boundaryFrom(moments: readonly Moment[], time: number, by: -1 | 1): number | null {
  const times = [...moments.map(({ from }) => from), moments.at(-1)!.until];
  return (by < 0 ? times.filter((at) => at < time).at(-1) : times.find((at) => at > time)) ?? null;
}

/** Stretches in a row that are called the same, as one. */
export function runs(moments: readonly Moment[], nameOf: (moment: Moment) => string | null): { from: number; until: number; name: string | null }[] {
  const joined: { from: number; until: number; name: string | null }[] = [];
  for (const moment of moments) {
    const [name, last] = [nameOf(moment), joined.at(-1)];
    if (last && last.name === name) last.until = moment.until;
    else joined.push({ from: moment.from, until: moment.until, name });
  }
  return joined;
}

const HOUR = 3_600_000;
/** Local full hours or midnights along the passage, at most six of them. */
export function ticks(from: number, until: number, utcOffsetMinutes: number): { at: number; day: boolean }[] {
  const every = ([1, 2, 3, 6, 12, 24, 48, 72, 96].find((hours) => (until - from) / (hours * HOUR) <= 5) ?? 168) * HOUR;
  const shift = utcOffsetMinutes * 60_000;
  const found = [];
  for (let at = Math.ceil((from + shift) / every) * every - shift; at < until; at += every) found.push({ at, day: (at + shift) % (24 * HOUR) === 0 });
  return found;
}
