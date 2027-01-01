/**
 * What the crew tries out on Plan: places on the way and their limits.
 *
 * It only reads what was typed and hands it to passage-draft, which works out the routes. Nothing here is reported, so
 * the run, the advice and the alarm do not know it. A place is taken as it was given and is never moved to the water.
 */
import { ASSIST, BURN_L_PER_H, MOTOR_KN } from "./sail-configurations.js";
import { exactly, position } from "./format.js";
import type { Question, Sea } from "./opportunity.js";
import { ROUGHER_SOUTH_OF, SHELTER, area, changingWeather, practiceCoverage, practiceDraft, practiceSailing, practiceWeather, type waypointSession, type Draft, type PracticeKind } from "./passage-draft/index.js";
import { breaches, writeProblem } from "./routes.js";
import { frameFor, ionian, supported } from "./study.js";
import { caveat, illustration } from "./wave-exposure.js";

const MINUTE = 60_000;
export type Place = Draft["origin"];
/** A route is drawn with at most this many points. */
export const MAX_POINTS = 8;
const CLOSEST_M = 100;

/** Kept as they were typed, so a half written figure is never changed under the finger. */
export const FIELDS = {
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
/** From one side of the island to the other, so that there are ways round it. */
export const practiceRoute = (start: number): Place[] => { const { origin, destination } = practiceDraft(start); return [origin, destination]; };
export const writePlace = ([lon, lat]: Place): string => position(lat, lon);

/** The gust limit goes with the scenario whose wind is about reefing. It is no limit of the yacht's. */
const GUST_LIMIT: Partial<Record<PracticeKind, number>> = { building: 26, whole: 26 };
export function textsOf(start: number, weather?: PracticeKind): Texts {
  const { marginM, criteria, current, propulsion } = practiceDraft(start);
  return {
    gust: `${(weather && GUST_LIMIT[weather]) ?? criteria.maxGustKn}`, wave: `${criteria.maxWaveM}`, period: `${criteria.minPeriodS}`,
    "wind-min": `${criteria.preferredWindMinKn}`, "wind-max": `${criteria.preferredWindMaxKn}`, "angle-min": `${criteria.preferredAngleMinDeg}`, "angle-max": `${criteria.preferredAngleMaxDeg}`,
    margin: `${marginM}`, current: current ? `${current.speedKn}` : "", toward: `${current?.towardDeg ?? 0}`, motor: propulsion.kind === "motor-fallback" ? `${propulsion.motorKn}` : "",
  };
}

/** In waters that can be looked at. Whether the coastline there is known is for the calculation to say. */
export const isCovered = (place: Place): boolean => supported(place);

export type Read = { draft: Draft; problem: null } | { draft: null; problem: { field: Field | null; text: string } };
/** The first thing that is wrong, or the draft. Nothing is filled in for what is missing. */
export function readDraft(start: number, points: readonly Place[], texts: Texts, weather?: PracticeKind): Read {
  const wrong = (field: Field | null, text: string): Read => ({ draft: null, problem: { field, text } });
  const [origin, destination] = [points[0]!, points.at(-1)!];
  for (const [index, place] of points.entries()) if (!isCovered(place)) return wrong(null, `Point ${index + 1} is farther north or south than 66°, or at the dateline, where no route is worked out`);
  const frame = frameFor(points);
  if (!frame) return wrong(null, "The points are too far apart for one route");
  for (const [index, place] of points.slice(1).entries()) {
    const [a, b] = [frame.project(points[index]!), frame.project(place)];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < CLOSEST_M) return wrong(null, `Points ${index + 1} and ${index + 2} are less than ${CLOSEST_M} m apart`);
  }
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
      ...practiceDraft(start), ...(weather ? { basis: { kind: "synthetic-practice" as const, start, weather } } : {}), origin, destination, marginM: value("margin"),
      criteria: { preferredWindMinKn: value("wind-min"), preferredWindMaxKn: value("wind-max"), preferredAngleMinDeg: value("angle-min"), preferredAngleMaxDeg: value("angle-max"), maxGustKn: value("gust"), maxWaveM: value("wave"), minPeriodS: value("period") },
      current: values.current === null ? null : { speedKn: value("current"), towardDeg: value("toward") },
      propulsion: values.motor === null ? { kind: "sail-only" } : { kind: "motor-fallback", motorKn: value("motor") },
    },
  };
}

/** Which way she could sail in the made up weather, with the limits and wishes the draft starts with. */
export const practiceQuestion = (start: number, origin: Place, departure: number, until: number, sea: readonly Sea[]): Question => ({
  origin, departure, until, sea, weather: (at, [, lat]) => practiceWeather(start, at, lat, southOf(origin)), model: practiceSailing(start), likes: practiceDraft(start).criteria,
});
const southOf = (origin: Place) => { const frame = frameFor([origin]); return !frame || frame === ionian ? ROUGHER_SOUTH_OF : frame.centre[1]; };
export const practiceMargin = (start: number): number => practiceDraft(start).marginM;
export const SAILING_NOTES = [
  "The colours show which way the yacht could sail in a straight line, from her own place or from the one point you have set, and about how far by the time shown. They end 150 m before land, or where the coastline is no longer known, even when there is water again behind it. There may be a way round. They are directions and not an area she can reach: depth, tacking and the way round an island are not looked at.",
  "Strong green is within the limits, with the wind and its angle as you like them. Pale green is within the limits, but not as you like it. Red is past a limit. The limits come with the practice weather and are not your yacht's. Grey is not known. Where there is no colour the wind is too far ahead to sail straight. Green does not mean safe.",
  "Before dark ends the sail so many hours before daylight does, at most 12 hours after leaving. Daylight is given with this scenario for its first two days. It is not a calculated sunset, and after those days it is not known.",
  "Tap a direction to read it and why it ends, or reach it with the Tab key after the hours and turn it with the arrow keys. Press and hold on a place to draw a route there. The time chosen here is not taken over to the route.",
];

/** Where the coastline comes from and what it does not say. */
export const COAST_NOTE = "Places are used as they are given. The detailed coastline comes by itself when you zoom in or draw a route, from the OpenStreetMap land outlines on this computer. A new area takes some seconds the first time, and is there again without a network. Where it could not be read the map stays grey and no route goes there. Depth, rocks, bridges and restricted waters are not in it. Names of places and main roads are from Protomaps basemaps of OpenStreetMap, and are only there around the Ionian, the Peloponnese, the Cyclades and Crete.";
/** What the sail plan rests on, wherever it is shown. */
export const SAILS_NOTE = "Made up for practice: the speeds with each set of sails, the 18 kn up to which full sail has any, and the 9 minutes for a reef, in which no progress is counted. Nothing of it was measured on your yacht, and it is no advice on when to reef.";
export const ASSIST_NOTE = `Made up for practice: the speeds under sail, and ${ASSIST.kn} kn with sails and engine together. The engine starts when the sails alone would give less than ${ASSIST.belowKn} kn, as you said you do. It starts and stops at once, and nothing is known of its revs or how the sails stand. It burns ${BURN_L_PER_H} L an hour, roughly as you said, beside the sails as well. None of it was measured on your yacht.`;
export const MOTOR_NOTE = `Made up for practice: ${MOTOR_KN} kn with the engine, and the same with the main up. The main is up with its first reef when there are waves as she leaves, as you said you do, and then it stays up. Setting it takes no time here. How much it steadies her, and whether it slats in so little wind, is not known. The engine burns ${BURN_L_PER_H} L an hour, roughly as you said. None of it was measured on your yacht.`;
export const PASSAGE_NOTE = `Made up for practice: the speeds with each set of sails, the 18 kn up to which full sail has any, the 9 minutes for a reef, in which no progress is counted, and ${MOTOR_KN} kn under engine whatever the waves. The engine burns ${BURN_L_PER_H} L an hour, roughly as you said. None of it was measured on your yacht, and it is no advice on when to reef.`;
/** What the sail plan of a practice scenario rests on. */
export const sailsNote = (weather?: PracticeKind): string => (weather === "light" ? ASSIST_NOTE : weather === "swell" ? MOTOR_NOTE : weather === "whole" ? PASSAGE_NOTE : SAILS_NOTE);
export function practiceNotes(start: number, when: (time: number) => string, weather?: PracticeKind): string[] {
  const { turn, until, supplies: { water } } = practiceCoverage(start);
  return [
    weather ? `The weather is made up: ${changingWeather(start, area[0], weather).map(({ from, windKn, gustKn, waveM }) => `from ${when(from)} ${windKn} kn with gusts of ${gustKn} kn and waves of ${waveM} m`).join(", ")}. ${weather === "changing" ? `East of ${SHELTER.eastOfDeg}°E, or of the middle of a route elsewhere, it is sheltered, with ${100 * SHELTER.part}% of each. ` : ""}It ends ${when(until)}.` : `The weather is made up: 10 kn from the north until ${when(turn)}, then from the east until ${when(until)}. South of 39°11.4′N, or of the middle of a route elsewhere, there are gusts of 23 kn and waves of 1.5 m, and elsewhere 15 kn and 1 m.`,
    ...(weather === "building" ? [SAILS_NOTE, "Each departure is worked out twice: with full sail, reefing in time for wind above 18 kn when there is any, and with the first reef from the start. There is no engine in it. The catalogue has no change back to full sail, so a reef stays in."] : []),
    ...(weather === "whole" ? [PASSAGE_NOTE, "Each departure is worked out three times with the same weather: with full sail, reefing in time for wind above 18 kn when there is any, with the first reef from the start, and with the engine and no sails. She never goes from one of these to another on the way, because no such change is known. The engine beside the sails, and the reefed main to steady her, are not in it: the first has speeds from another table, and the second would show no difference but the sail. Both have a scenario of their own."] : []),
    ...(weather === "light" ? [ASSIST_NOTE, "Each departure is worked out twice: with sails only, and with the engine beside them when they are slow. Engine time is also time with the sails up, so the two overlap. The Sailing ring has the part under sail alone inside, and the time with both has a colour of its own."] : []),
    ...(weather === "chop" ? ["The wind is steady, and only the waves change: short ones from ahead, and a long swell from behind. The forecast gives one sea at a time. In open water both can be there at once, and that is not worked out."] : []),
    ...(weather === "swell" ? [MOTOR_NOTE, "Each departure is worked out twice: under engine with the sails down, and with the reefed main up when there are waves. In flat water the two are the same. Both go at the same speed, so they meet the same wind and waves, and nothing here says which is more comfortable. Nothing of it is sailing, so the Sailing ring has 0% inside and the way she motors in its colour."] : []),
    `So are the boat's speeds, and the ${water.usualLPerDay} to ${water.higherLPerDay} L of water a day under way. The tanks are as they are now.`,
    COAST_NOTE,
    "Each block under the map is a time when you could leave, checked at every full hour. Green is within your limits and your latest arrival. Amber is close to a limit, or water or fuel may fall to your reserve. Where nothing is shown, a limit is broken or you would be late. Grey stripes are not known. Green does not mean safe. Time to spare is on paper: it is not a margin for bad weather.",
    "Under a window are the departures in it that are first or best in something, by a tenth or more, each with its letter on the timeline, on its way on the map, and in Compare. None is recommended. Two can be compared, and a third takes the place of the second. There each can be moved to another hour.",
    "The rings of an option show how much of the passage has each strength of wind and each height of waves, where the waves come from against the bow, and how much is under sail. Head seas are under 45° off the bow, beam seas 45 to 90°, quartering seas 90 to 135° and following seas 135° or more. They do not show when: that is in Simulate. Their colours are those of wind and waves everywhere, and not those of your limits. A limit that is broken is named under the ring.",
    `Inside the rings are the strongest gust, the highest waves and the steepest ones, which need not be the same, the part with following seas, and the part under sail. Steepness is the height divided by the distance between crests. ${illustration} ${caveat}`,
    "Departures are looked at from the next full hour, unless you set an earliest departure.",
    "Watch for opportunities is not available yet. It needs a service that runs on board when this page is closed.",
    "Water and fuel reserves are unavailable on routes with intermediate points.",
    "Nothing here is reported, and it changes no warning, alarm or plan.",
  ];
}
/**
 * There is no weather that a route can be worked out in yet: a saved forecast is never eligible for one, whatever it
 * covers (server/weather and passage-weather). So the page shows the way and nothing that would need weather. The
 * practice weather is for tests only, and mount has to be asked for it.
 */
export const NO_WEATHER = [
  "Press and hold on the map to set where you start, again for where you go, and again for each point after that. Tap a point to move it with the next hold, or to remove it.",
  "Tap the first point for the earliest and latest departure, and the last one for the latest arrival. None of them is needed.",
  "The way goes round the land and its distance is measured along it. It keeps at least 150 m from land. ",
  COAST_NOTE,
  "For experimental departures, close the point inspector and check the route forecast or replay one saved receipt. Tank reserves, gust and period limits remain unknown.",
  "Your route and its times are kept in this browser until you clear them. In another scenario or a replay they are put aside, and what you draw there is not kept.",
  "Watch for opportunities needs a service that runs on board when this page is closed.",
  "Nothing here is reported, and it changes no warning, alarm or plan.",
];
export const practiceUntil = (start: number): number => practiceCoverage(start).until;

export type Ordered = Awaited<ReturnType<ReturnType<typeof waypointSession>["calculate"]>>;
/** Why there is no whole route, by the numbers on the map. Not known is never said to be blocked. */
export function troubleOfOrdered({ geometry }: Ordered): string | null {
  if (geometry.route) return null;
  if (geometry.legs.some((leg) => "coverage" in leg && leg.coverage.issue === "unverified-asset")) return "The coastline could not be read here, so no route is worked out";
  for (const [state, text] of [["blocked", "is on land or too close to it"], ["unknown", "is where the coastline could not be read"]] as const) {
    const index = geometry.eligibility.indexOf(state);
    if (index >= 0) return `Point ${index + 1} ${text}`;
  }
  const index = geometry.legs.findIndex(({ path }) => path === null);
  return geometry.legs[index]?.status === "unknown-coverage" ? `The coastline from ${index + 1} to ${index + 2} is not known well enough` : `No way clear of land was found from ${index + 1} to ${index + 2}`;
}

/**
 * How long it takes in practice weather, every limit it breaks at any of the times, and the times that gave nothing.
 * There is no comparison to look these up in, so none of them is left out.
 */
export function timesOfOrdered({ comparison, geometry, reason }: Ordered): string[] {
  if (!comparison) {
    const [first, last] = [geometry.points[0], geometry.points.at(-1)];
    const why = reason === "edge-bound" ? ": too many turns" : first && last && first[0] === last[0] && first[1] === last[1] ? ": it ends where it starts" : "";
    return [`time not worked out${why}`];
  }
  const { samples, criteria } = comparison;
  const done = samples.filter(({ estimate }) => estimate);
  const missing = samples.filter(({ estimate }) => !estimate);
  const why = [...new Set(missing.map(({ failure }) => writeProblem(failure?.reason ?? "").toLowerCase()))].join(", ");
  const spans = done.map(({ estimate, departure }) => estimate!.arrival - departure);
  const [least, most] = [exactly(Math.min(...spans)), exactly(Math.max(...spans))];
  // A route that stopped on the way broke what it broke before that.
  const broken = samples.filter((sample) => breaches(sample, criteria).length);
  const worst = breaches({ steps: broken.flatMap(({ steps }) => steps), limits: [...new Set(broken.flatMap(({ limits }) => limits))] }, criteria);
  return [
    ...(done.length ? [least === most ? least : `${least} to ${most}`] : [`time not worked out: ${why}`]),
    ...(worst.length ? [`${worst.join(", ")}${broken.length < samples.length ? `, at ${broken.length} of ${samples.length} departures` : ""}`] : []),
    ...(done.length && missing.length ? [`no time for ${missing.length} of ${samples.length} departures: ${why}`] : []),
  ];
}
