/**
 * What the crew tries out on Plan: two places, some departure times and their limits, in practice weather.
 *
 * It only reads what was typed and hands it to passage-draft, which works out the routes. Nothing here is reported, so
 * the run, the advice and the alarm do not know it. A place is taken as it was given and is never moved to the water.
 */
import { position } from "./format.js";
import { area, draftSession, practiceCoverage, practiceDraft, type Draft } from "./passage-draft/index.js";
import { rememberStudy } from "./study.js";

const [MINUTE, HOUR] = [60_000, 3_600_000];
export type End = "start" | "destination";
type Place = Draft["origin"];

/** Kept as they were typed, so a half written figure is never changed under the finger. */
export const FIELDS = {
  start: "Start", destination: "Destination",
  gust: "Gusts at most", wave: "Waves at most", period: "Waves apart at least",
  "wind-min": "Wind liked from", "wind-max": "Wind liked to", "angle-min": "Wind angle liked from", "angle-max": "Wind angle liked to",
  margin: "Distance from land", current: "Current", toward: "Current towards", motor: "Motor speed",
} as const;
export type Field = keyof typeof FIELDS;
export type Texts = Record<Field, string>;
type Range = [low: number, high: number, unit: string];
const RANGES: Partial<Record<Field, Range>> = {
  gust: [0, 250, "kn"], wave: [0, 40, "m"], period: [0.1, 60, "s"], "wind-min": [0, 200, "kn"], "wind-max": [0, 200, "kn"],
  "angle-min": [0, 180, "°"], "angle-max": [0, 180, "°"], margin: [0, 2000, "m"], current: [0, 20, "kn"], toward: [0, 359.9, "°"], motor: [2, 10, "kn"],
};

/** The practice weather starts with the scenario and stays the same through every edit and step. */
export const practiceStart = (scenarioStart: number): number => Math.floor(scenarioStart / MINUTE) * MINUTE;
export const writePlace = ([lon, lat]: Place): string => position(lat, lon);

export function textsOf(start: number): Texts {
  const { origin, destination, marginM, criteria, current, propulsion } = practiceDraft(start);
  return {
    start: writePlace(origin), destination: writePlace(destination),
    gust: `${criteria.maxGustKn}`, wave: `${criteria.maxWaveM}`, period: `${criteria.minPeriodS}`,
    "wind-min": `${criteria.preferredWindMinKn}`, "wind-max": `${criteria.preferredWindMaxKn}`, "angle-min": `${criteria.preferredAngleMinDeg}`, "angle-max": `${criteria.preferredAngleMaxDeg}`,
    margin: `${marginM}`, current: current ? `${current.speedKn}` : "", toward: `${current?.towardDeg ?? 0}`, motor: propulsion.kind === "motor-fallback" ? `${propulsion.motorKn}` : "",
  };
}

/** From two hours into the practice weather, or the next hour when that has passed, and ten hours on. */
export function timesFor(start: number, now: number): { from: number; until: number } {
  const from = Math.max(start + 2 * HOUR, start + Math.ceil((now - start) / HOUR) * HOUR);
  return { from, until: from + 10 * HOUR };
}

/** At most ten times, evenly apart, and always the last one. */
export function departuresOf(from: number, until: number): number[] {
  const every = ([1, 2, 3, 6].find((hours) => (until - from) / (hours * HOUR) <= 8) ?? 12) * HOUR;
  const times = [];
  for (let at = from; at < until; at += every) times.push(at);
  return [...times, until];
}

/** Degrees and minutes with N, S, E and W, or plain degrees with the latitude first. Null when it is neither. */
export function readPlace(text: string): Place | null {
  const parts = text.trim().split(/\s+/);
  // 39,2 20,075 is how plain degrees are written where the comma is the decimal sign.
  const plain = (parts.length === 2 && parts.every((part) => /^-?\d+,\d+$/.test(part)) ? parts.map((part) => part.replace(",", ".")) : parts).join(" ");
  const signed = plain.match(/^(-?\d{1,2}(?:\.\d+)?)°?[\s,]+(-?\d{1,3}(?:\.\d+)?)°?$/);
  const written = plain.match(/^(\d{1,2})(?:°\s*|\s+)(\d{1,2}(?:\.\d+)?)?\s*['′’]?\s*([NS])[\s,]*(\d{1,3})(?:°\s*|\s+)(\d{1,2}(?:\.\d+)?)?\s*['′’]?\s*([EW])$/i);
  let [lat, lon] = [NaN, NaN];
  if (signed) [lat, lon] = [Number(signed[1]), Number(signed[2])];
  else if (written) {
    const [, d, m = "0", ns, D, M = "0", ew] = written;
    if (Number(m) >= 60 || Number(M) >= 60) return null;
    lat = (Number(d) + Number(m) / 60) * (/s/i.test(ns!) ? -1 : 1);
    lon = (Number(D) + Number(M) / 60) * (/w/i.test(ew!) ? -1 : 1);
  }
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lon, lat] : null;
}

export const isCovered = ([lon, lat]: Place): boolean => lon >= area[0] && lon <= area[2] && lat >= area[1] && lat <= area[3];

export type Read = { draft: Draft; problem: null } | { draft: null; problem: { field: Field; text: string } };
/** The first thing that is wrong, or the draft. Nothing is filled in for what is missing. */
export function readDraft(start: number, texts: Texts, from: number, until: number): Read {
  const wrong = (field: Field, text: string): Read => ({ draft: null, problem: { field, text } });
  const ends = {} as Record<End, Place>;
  for (const end of ["start", "destination"] as const) {
    const place = readPlace(texts[end]);
    if (!place) return wrong(end, `${FIELDS[end]}: write it like ${writePlace(practiceDraft(start).origin)}`);
    if (!isCovered(place)) return wrong(end, `${FIELDS[end]} is outside the known coastline`);
    ends[end] = place;
  }
  if (ends.start.every((value, axis) => value === ends.destination[axis])) return wrong("destination", "Start and destination are the same place");
  const values: Partial<Record<Field, number | null>> = {};
  for (const [field, range] of Object.entries(RANGES) as [Field, Range][]) {
    const text = texts[field].trim().replace(",", ".");
    // Not known, or no motor. Neither is nought.
    if (text === "" && (field === "current" || field === "motor")) { values[field] = null; continue; }
    const value = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
    if (!(value >= range[0] && value <= range[1])) return wrong(field, `${FIELDS[field]}: ${range[0]} to ${range[1]}${range[2] === "°" ? "°" : ` ${range[2]}`}`);
    values[field] = value;
  }
  const value = (field: Field) => values[field]!;
  for (const [low, high] of [["wind-min", "wind-max"], ["angle-min", "angle-max"]] as const) if (value(low) > value(high)) return wrong(high, `${FIELDS[high]}: at least ${value(low)}`);
  return {
    problem: null,
    draft: {
      ...practiceDraft(start), origin: ends.start, destination: ends.destination, marginM: value("margin"), departures: departuresOf(from, until),
      criteria: { preferredWindMinKn: value("wind-min"), preferredWindMaxKn: value("wind-max"), preferredAngleMinDeg: value("angle-min"), preferredAngleMaxDeg: value("angle-max"), maxGustKn: value("gust"), maxWaveM: value("wave"), minPeriodS: value("period") },
      current: values.current === null ? null : { speedKn: value("current"), towardDeg: value("toward") },
      propulsion: values.motor === null ? { kind: "sail-only" } : { kind: "motor-fallback", motorKn: value("motor") },
    },
  };
}

export function practiceNotes(start: number, when: (time: number) => string): string[] {
  const { turn, until, supplies: { water } } = practiceCoverage(start);
  return [
    `The weather is made up: 10 kn from the north until ${when(turn)}, then from the east until ${when(until)}. South of 39°11.4′N there are gusts of 23 kn and waves of 1.5 m, and elsewhere 15 kn and 1 m.`,
    `So are the boat's speeds, and the ${water.usualLPerDay} to ${water.higherLPerDay} L of water a day under way. The tanks are as they are now.`,
    "Places are used as they are given. Beyond the grey edge the coastline is not known.",
    "Nothing here is reported, and it changes no warning, alarm or plan.",
  ];
}
/**
 * No real forecast can be used yet. What was found is in server/weather and passage-weather: a saved forecast is never
 * eligible for a route, whatever it covers. So there is nothing to read here, and nothing is asked for.
 */
export type Weather = "practice" | "real";
export const REAL_WEATHER = [
  "The saved forecasts do not say which model run they are from, and they are for single points and not for whole legs. A route worked out from them could look better than it is.",
  "Nothing is downloaded from here, and practice weather is never shown as a real forecast.",
];
export const practiceUntil = (start: number): number => practiceCoverage(start).until;

/** As for a study in the scenario, worked out from the draft instead. */
export function rememberDraft(done: () => void) {
  const session = draftSession();
  return rememberStudy(done, (evidence, rules, options, draft) => {
    options?.signal?.addEventListener("abort", session.cancel);
    return session.calculate(evidence, rules, draft as Draft);
  });
}
