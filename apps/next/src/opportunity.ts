/**
 * Which way the yacht could sail from one place, for so many hours from one time, when nothing else is decided.
 *
 * Each direction is followed in a straight line through the weather as it changes, and ends before the coast. It is a guide
 * to directions and not an area that can be reached: depth, tacks and the way round an island are not looked at, and no
 * place is suggested. What the weather is, how fast she sails and where the coast is, is given to it.
 */
import { turnDeg } from "./angle.js";
import { distance2, intersects } from "./passage-geography/coast.js";
import { progress, type Model } from "./passage-planning/performance.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The weather can differ from place to place, so it is looked at again this often. */
const STEP = 15 * MINUTE;
export const MAX_HOURS = 12;
export const SECTORS = 180;
const WIDTH = 360 / SECTORS;

export type Weather = { windKn: number | null; windFromDeg: number | null; gustKn: number | null; waveM: number | null; waveFromDeg: number | null; periodS: number | null; /** When it changes. */ until: number };
export type Likes = { preferredWindMinKn: number; preferredWindMaxKn: number; preferredAngleMinDeg: number; preferredAngleMaxDeg: number; maxGustKn: number; maxWaveM: number; minPeriodS: number };
/** good: as the crew likes it. less: within their limits, but not as they like it. over: past a limit of theirs. */
export type Level = "good" | "less" | "over" | "unknown";
export type Piece = { level: Level; fromNm: number; toNm: number; from: number; until: number };
/** How far she can go before land, and before the coastline is no longer known. Infinity when there is no land. */
export type Sea = { landNm: number; knownNm: number };
/** time: as long as was asked. against: the wind is too far ahead to sail straight. edge: the coastline is not known farther on. weather, speed: it is missing. */
export type Sector = { bearing: number; pieces: Piece[]; nm: number; end: "time" | "against" | "land" | "edge" | "weather" | "speed"; endsAt: number; /** Least and most angle of the wind from the bow. */ angles: [number, number] | null; over: string[]; };
type Place = readonly [lon: number, lat: number];
export type Question = { origin: Place; departure: number; until: number; weather: (at: number, place: Place) => Weather | null; model: Model; likes: Likes; /** For each direction. */ sea: readonly Sea[] };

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
  if (windKn === null) return { level: "unknown", over };
  const liked = windKn >= likes.preferredWindMinKn && windKn <= likes.preferredWindMaxKn && angle >= likes.preferredAngleMinDeg && angle <= likes.preferredAngleMaxDeg;
  return { level: liked ? "good" : "less", over };
}

function follow({ origin, departure, until, weather, model, likes }: Question, bearing: number, { landNm, knownNm }: Sea): Sector {
  const pieces: Piece[] = [];
  const angles: number[] = [];
  const over = new Set<string>();
  const stop = Math.min(landNm, knownNm);
  let [at, nm] = [departure, 0];
  const end = (why: Sector["end"]): Sector => ({ bearing, pieces, nm, end: why, endsAt: at, angles: angles.length ? [Math.min(...angles), Math.max(...angles)] : null, over: [...over] });
  while (at < until) {
    if (nm >= stop) return end(landNm <= knownNm ? "land" : "edge");
    const now = weather(at, placeAt(origin, bearing, nm));
    if (!now || now.until <= at) return end("weather");
    const way = progress(bearing, { ...now, segmentId: "direction", from: at }, model);
    if (way === "cannot-sail-direct") return end("against");
    if (typeof way === "string") return end(way === "wind-unknown" ? "weather" : "speed");
    let next = Math.min(until, now.until, at + STEP);
    const angle = Math.abs(turnDeg(way.headingDeg, now.windFromDeg!));
    const found = judge(now, angle, likes);
    let toNm = nm + (way.sogKn * (next - at)) / HOUR;
    if (toNm > stop) [next, toNm] = [Math.min(next, at + Math.ceil(((stop - nm) / way.sogKn) * HOUR)), stop];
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
  const { departure, until, sea } = question;
  if (!(until > departure) || until - departure > MAX_HOURS * HOUR) throw RangeError(`Expected up to ${MAX_HOURS} hours`);
  if (sea.length !== SECTORS) throw RangeError("Expected the sea in every direction");
  return sea.map((each, index) => follow(question, index * WIDTH, each));
}

/** The flat map's own directions differ from ours by less than this. */
const SKEW_DEG = 0.1;
/**
 * The sea around a place, on a flat map in metres, with the land as closed outlines and the known area as a box.
 * A sector is as wide as its colour on the map, so it ends at the land nearest in all of its width and not only on its
 * middle line. It keeps the margin from land and from the edge of what is known. It is rather too short than too long.
 */
export function seaAround(origin: Place, flat: (place: Place) => Place, land: readonly (readonly Place[])[], known: readonly Place[], marginM: number): Sea[] {
  const from = flat(origin);
  const range = (axis: 0 | 1) => [Math.min(...known.map((place) => place[axis])) + marginM, Math.max(...known.map((place) => place[axis])) - marginM] as const;
  const [[west, east], [south, north]] = [range(0), range(1)];
  if (!(from[0] > west && from[0] < east && from[1] > south && from[1] < north)) return Array.from({ length: SECTORS }, () => ({ landNm: Infinity, knownNm: 0 }));
  /** A mile in each direction as long as the flat map has it, which is not quite 1852 m. */
  const mile = Array.from({ length: SECTORS }, (_, index) => { const [x, y] = flat(placeAt(origin, index * WIDTH, 1)); return Math.hypot(x - from[0], y - from[1]); });
  const edgeAt = (bearing: number) => {
    const [x, y] = flat(placeAt(origin, bearing, 1));
    const [dx, dy] = [x - from[0], y - from[1]];
    return Math.min(...[[west - from[0], dx], [east - from[0], dx], [south - from[1], dy], [north - from[1], dy]].map(([side, step]) => (side! / step! > 0 ? side! / step! : Infinity)));
  };
  const sea = Array.from({ length: SECTORS }, (_, index) => ({ landNm: Infinity, knownNm: Math.min(...[-0.5, 0, 0.5].map((part) => edgeAt((index + part) * WIDTH))) }));
  if (intersects(from, from, land, marginM)) return sea.map(({ knownNm }) => ({ landNm: 0, knownNm }));
  const bearingTo = ([x, y]: Place) => (Math.atan2(x - from[0], y - from[1]) * 180) / Math.PI;
  for (const ring of land) for (let i = 1; i < ring.length; i += 1) {
    const [p, q] = [ring[i - 1]!, ring[i]!];
    const away = Math.sqrt(distance2(from, p, q));
    const wider = (Math.asin(marginM / away) * 180) / Math.PI + SKEW_DEG;
    const first = bearingTo(p);
    const turn = turnDeg(first, bearingTo(q));
    const last = Math.round((first + Math.max(0, turn) + wider) / WIDTH);
    for (let index = Math.round((first + Math.min(0, turn) - wider) / WIDTH); index <= last; index += 1) {
      const sector = ((index % SECTORS) + SECTORS) % SECTORS;
      sea[sector]!.landNm = Math.min(sea[sector]!.landNm, (away - marginM) / mile[sector]!);
    }
  }
  return sea;
}

/** Which of them a place lies in, whatever its distance. */
export function sectorOf(origin: Place, [lon, lat]: Place): number {
  const east = turnDeg(origin[0], lon) * Math.cos((origin[1] * Math.PI) / 180);
  const bearing = ((Math.atan2(east, lat - origin[1]) * 180) / Math.PI + 360) % 360;
  return Math.round(bearing / WIDTH) % SECTORS;
}

/** The outline on the map of one sector. */
export const ringOf = (origin: Place, bearing: number, nm: number): Place[] => [origin, ...[-0.5, 0.5].map((part) => placeAt(origin, bearing + part * WIDTH, nm)), origin];

/** The same colour in directions beside each other is one shape, so that no seams show between them. */
export function shapesOf(origin: Place, sectors: readonly Sector[]): { level: Level; ring: Place[] }[] {
  type Part = Piece & { bearing: number };
  const runs: Part[][] = [];
  let before: Part[][] = [];
  for (const { bearing, pieces } of sectors) {
    const now: Part[][] = [];
    for (const piece of pieces) {
      const index = before.findIndex((run) => { const last = run.at(-1)!; return last.level === piece.level && last.fromNm < piece.toNm && piece.fromNm < last.toNm; });
      // Each run goes on in one piece only.
      const run = index < 0 ? [] : before.splice(index, 1)[0]!;
      if (!run.length) runs.push(run);
      run.push({ ...piece, bearing });
      now.push(run);
    }
    before = now;
  }
  const edge = (run: readonly Part[], end: "fromNm" | "toNm") => run.flatMap((part) => [-0.5, 0.5].map((side) => placeAt(origin, part.bearing + side * WIDTH, part[end])));
  return runs.map((run) => {
    const ring = [...edge(run, "toNm"), ...edge(run, "fromNm").reverse()];
    return { level: run[0]!.level, ring: [...ring, ring[0]!] };
  });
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
