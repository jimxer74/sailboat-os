/**
 * What the crew tries out on Plan: places on the way and their limits.
 *
 * It only reads what was typed and hands it to passage-draft, which works out the routes. Nothing here is reported, so
 * the run, the advice and the alarm do not know it. A place is taken as it was given and is never moved to the water.
 */
import { exactly, position } from "./format.js";
import { area, practiceCoverage, practiceDraft, type waypointSession, type Draft } from "./passage-draft/index.js";
import { breaches, writeProblem } from "./routes.js";
import { project } from "./study.js";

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
export const writePlace = ([lon, lat]: Place): string => position(lat, lon);

export function textsOf(start: number): Texts {
  const { marginM, criteria, current, propulsion } = practiceDraft(start);
  return {
    gust: `${criteria.maxGustKn}`, wave: `${criteria.maxWaveM}`, period: `${criteria.minPeriodS}`,
    "wind-min": `${criteria.preferredWindMinKn}`, "wind-max": `${criteria.preferredWindMaxKn}`, "angle-min": `${criteria.preferredAngleMinDeg}`, "angle-max": `${criteria.preferredAngleMaxDeg}`,
    margin: `${marginM}`, current: current ? `${current.speedKn}` : "", toward: `${current?.towardDeg ?? 0}`, motor: propulsion.kind === "motor-fallback" ? `${propulsion.motorKn}` : "",
  };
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

export type Read = { draft: Draft; problem: null } | { draft: null; problem: { field: Field | null; text: string } };
/** The first thing that is wrong, or the draft. Nothing is filled in for what is missing. */
export function readDraft(start: number, points: readonly Place[], texts: Texts): Read {
  const wrong = (field: Field | null, text: string): Read => ({ draft: null, problem: { field, text } });
  const [origin, destination] = [points[0]!, points.at(-1)!];
  for (const [index, place] of points.entries()) if (!isCovered(place)) return wrong(null, `Point ${index + 1} is outside the known coastline`);
  for (const [index, place] of points.slice(1).entries()) {
    const [a, b] = [project(points[index]!), project(place)];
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
      ...practiceDraft(start), origin, destination, marginM: value("margin"),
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
    "Under the map each line is one departure. A tall line is within your limits and your latest arrival, a short one is not, and a dotted one could not be worked out. Between the lines nothing is known. Time to spare is on paper: it is not a margin for bad weather.",
    "Departures are looked at from the next full hour, unless you set an earliest departure.",
    "Watch for opportunities is not available yet. It needs a service that runs on board when this page is closed.",
    "Water and fuel are worked out, and routes compared, only between two points.",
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
  "The way goes round the land and its distance is measured along it. It keeps at least 150 m from land. Places are used as they are given. Beyond the grey edge the coastline is not known.",
  "There is no weather for routes yet, so no departures are worked out, and how long it takes, your limits and the tanks are not looked at.",
  "Your times are kept while this page is open. Watch for opportunities needs a service that runs on board when it is closed.",
  "Nothing here is reported, and it changes no warning, alarm or plan.",
];
export const practiceUntil = (start: number): number => practiceCoverage(start).until;

export type Ordered = Awaited<ReturnType<ReturnType<typeof waypointSession>["calculate"]>>;
/** Why there is no whole route, by the numbers on the map. Not known is never said to be blocked. */
export function troubleOfOrdered({ geometry }: Ordered): string | null {
  if (geometry.route) return null;
  if (geometry.legs.some((leg) => "coverage" in leg && leg.coverage.issue === "unverified-asset")) return "The coastline could not be checked, so no route is worked out";
  for (const [state, text] of [["blocked", "is on land or too close to it"], ["unknown", "is too near the edge of the known coastline"]] as const) {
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
