/**
 * Which way the yacht could sail from one place, for so many hours from one time, when nothing else is decided.
 *
 * Each direction is followed in a straight line through the weather as it changes. It is a guide to directions and not
 * an area that can be reached: land, depth, tacks and the way round an island are not looked at, and no place is
 * suggested. What the weather is, and how fast she sails, is given to it.
 */
import { turnDeg } from "./angle.js";
import { progress, type Model } from "./passage-planning/performance.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The weather can differ from place to place, so it is looked at again this often. */
const STEP = 15 * MINUTE;
export const MAX_HOURS = 12;
export const SECTORS = 36;
const WIDTH = 360 / SECTORS;

export type Weather = { windKn: number | null; windFromDeg: number | null; gustKn: number | null; waveM: number | null; waveFromDeg: number | null; periodS: number | null; /** When it changes. */ until: number };
export type Likes = { preferredWindMinKn: number; preferredWindMaxKn: number; preferredAngleMinDeg: number; preferredAngleMaxDeg: number; maxGustKn: number; maxWaveM: number; minPeriodS: number };
/** good: as the crew likes it. less: within their limits, but not as they like it. over: past a limit of theirs. */
export type Level = "good" | "less" | "over" | "unknown";
export type Piece = { level: Level; fromNm: number; toNm: number; from: number; until: number };
/** time: as long as was asked. against: the wind is too far ahead to sail straight. unknown: weather or speed is missing. */
export type Sector = { bearing: number; pieces: Piece[]; nm: number; end: "time" | "against" | "unknown"; endsAt: number; /** Least and most angle of the wind from the bow. */ angles: [number, number] | null; over: string[] };
type Place = readonly [lon: number, lat: number];
export type Question = { origin: Place; departure: number; until: number; weather: (at: number, place: Place) => Weather | null; model: Model; likes: Likes };

/** Flat steps, which are close enough for a day. */
export const placeAt = ([lon, lat]: Place, bearing: number, nm: number): Place => {
  const turn = (bearing * Math.PI) / 180;
  return [lon + (nm * Math.sin(turn)) / (60 * Math.cos((lat * Math.PI) / 180)), lat + (nm * Math.cos(turn)) / 60];
};

function judge(weather: Weather, angle: number, likes: Likes): { level: Level; over: string[] } {
  const { windKn, gustKn, waveM, periodS } = weather;
  const over = [
    ...(gustKn !== null && gustKn > likes.maxGustKn ? [`Gusts ${gustKn} kn, limit ${likes.maxGustKn}`] : []),
    ...(waveM !== null && waveM > likes.maxWaveM ? [`Waves ${waveM} m, limit ${likes.maxWaveM}`] : []),
    ...(periodS !== null && periodS < likes.minPeriodS ? [`Waves ${periodS} s apart, limit ${likes.minPeriodS}`] : []),
  ];
  if (over.length) return { level: "over", over };
  // What is not known is never taken for good.
  if (gustKn === null || waveM === null || periodS === null) return { level: "unknown", over };
  const liked = windKn! >= likes.preferredWindMinKn && windKn! <= likes.preferredWindMaxKn && angle >= likes.preferredAngleMinDeg && angle <= likes.preferredAngleMaxDeg;
  return { level: liked ? "good" : "less", over };
}

function follow({ origin, departure, until, weather, model, likes }: Question, bearing: number): Sector {
  const pieces: Piece[] = [];
  const angles: number[] = [];
  const over = new Set<string>();
  let [at, nm] = [departure, 0];
  const end = (why: Sector["end"]): Sector => ({ bearing, pieces, nm, end: why, endsAt: at, angles: angles.length ? [Math.min(...angles), Math.max(...angles)] : null, over: [...over] });
  while (at < until) {
    const now = weather(at, placeAt(origin, bearing, nm));
    if (!now || now.until <= at) return end("unknown");
    const way = progress(bearing, { ...now, segmentId: "direction", from: at }, model);
    if (way === "cannot-sail-direct") return end("against");
    if (typeof way === "string") return end("unknown");
    const next = Math.min(until, now.until, at + STEP);
    const angle = Math.abs(turnDeg(way.headingDeg, now.windFromDeg!));
    const found = judge(now, angle, likes);
    const toNm = nm + (way.sogKn * (next - at)) / HOUR;
    const last = pieces.at(-1);
    if (last?.level === found.level) Object.assign(last, { toNm, until: next });
    else pieces.push({ level: found.level, fromNm: nm, toNm, from: at, until: next });
    angles.push(angle);
    found.over.forEach((text) => over.add(text));
    [at, nm] = [next, toNm];
  }
  return end("time");
}

export function lookAround(question: Question): Sector[] {
  const { departure, until } = question;
  if (!(until > departure) || until - departure > MAX_HOURS * HOUR) throw RangeError(`Expected up to ${MAX_HOURS} hours`);
  return Array.from({ length: SECTORS }, (_, index) => follow(question, index * WIDTH));
}

/** Which of them a place lies in, whatever its distance. */
export function sectorOf(origin: Place, [lon, lat]: Place): number {
  const east = turnDeg(origin[0], lon) * Math.cos((origin[1] * Math.PI) / 180);
  const bearing = ((Math.atan2(east, lat - origin[1]) * 180) / Math.PI + 360) % 360;
  return Math.round(bearing / WIDTH) % SECTORS;
}

/** The outline on the map of a part of a sector. */
export function ringOf(origin: Place, bearing: number, fromNm: number, toNm: number): Place[] {
  const turns = [-0.5, -0.25, 0, 0.25, 0.5].map((part) => bearing + part * WIDTH);
  const outer = turns.map((turn) => placeAt(origin, turn, toNm));
  const inner = fromNm > 0 ? turns.map((turn) => placeAt(origin, turn, fromNm)).reverse() : [origin];
  return [...outer, ...inner, outer[0]!];
}

/** When it is light, given for the time from `from` until `until`. Outside that it is not known. */
export type Daylight = { from: number; until: number; days: readonly { from: number; until: number }[] };
export const lightAt = ({ from, until, days }: Daylight, at: number): { kind: "light"; until: number } | { kind: "dark" } | { kind: "unknown" } => {
  if (at < from || at >= until) return { kind: "unknown" };
  const day = days.find((each) => at >= each.from && at < each.until);
  return day ? { kind: "light", until: day.until } : { kind: "dark" };
};

/** Until so long before dark, or so many hours whatever the light. */
export type Length = { kind: "before-dark"; hours: number } | { kind: "hours"; hours: number };
export type Span = { until: number; note: string } | { until: null; note: string };
export function spanOf(length: Length, departure: number, daylight: Daylight): Span {
  const light = lightAt(daylight, departure);
  if (length.kind === "hours") {
    const until = departure + Math.min(MAX_HOURS, length.hours) * HOUR;
    const end = lightAt(daylight, until);
    return { until, note: end.kind === "dark" ? "Dark by then" : end.kind === "unknown" ? "Daylight not known" : light.kind === "dark" ? "Leaves in the dark" : "" };
  }
  if (light.kind === "unknown") return { until: null, note: "Daylight not known for this day" };
  if (light.kind === "dark") return { until: null, note: "It is dark then" };
  const until = Math.min(light.until - length.hours * HOUR, departure + MAX_HOURS * HOUR);
  return until - departure < STEP ? { until: null, note: "Too little daylight left" } : { until, note: "" };
}
