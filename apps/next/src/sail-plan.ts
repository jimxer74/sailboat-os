/**
 * One calculated passage as the few phases in which she sails or motors the same way, and the events between them.
 *
 * It reads the stretches that were worked out and adds nothing to them. What they do not say stays not known: help from the engine under sail, and where the calculation had no sails in it, which ones are set. A phase has a length, an event only a time.
 */
import { turnDeg } from "./angle.js";
import { compass } from "./format.js";
import type { Moment } from "./inspect.js";
import { arrangement, setWord, type SailsSet } from "./sail-configurations.js";
import { lightAt, type Daylight } from "./opportunity.js";

const MINUTE = 60_000, HOUR = 60 * MINUTE;

/** What a calculated route knows of one stretch, beside its weather. A passage idea has none of it. */
export type Leg = {
  from: number; until: number;
  headingDeg: number; courseDeg: number; stwKn: number; sogKn: number;
  /** What the sails alone would give, where the engine runs beside them. */
  sailOnlyKn?: number;
  windFromDeg: number | null; waveFromDeg: number | null;
};
/** Assisted is with the sails up and the engine running, and steadied under engine with the reefed main up. Only a calculation with sails in it tells it. */
export type Mode = "sail" | "assisted" | "steadied" | "motor";
export type Side = "port" | "starboard";
export type Phase = {
  from: number; until: number;
  mode: Mode | null;
  /** Close, Beam or Downwind, only with the sails up. */
  point: string | null;
  /** The side the wind comes over, only with the sails up. */
  tack: Side | null;
  /** Only where the sails were part of the calculation. */
  sails: SailsSet | null;
  moments: Moment[];
};
export type PassageEvent = { at: number; kind: "leave" | "engine" | "sails" | "manoeuvre" | "course" | "weather" | "gap" | "end"; title: string; details: string[] };

export const sideOf = (deg: number): Side => (deg < 0 ? "port" : "starboard");
export const modeOf = ({ sail, assisted, steadied }: Moment): Mode | null => (sail === null ? null : sail.startsWith("Motor") ? (steadied ? "steadied" : "motor") : assisted ? "assisted" : "sail");
const sailsUp = (moment: Moment) => modeOf(moment) === "sail" || modeOf(moment) === "assisted";
const engineRuns = (moment: Moment) => ["motor", "assisted", "steadied"].includes(modeOf(moment)!);
const pointOf = (moment: Moment) => (sailsUp(moment) ? moment.sail!.split(",")[0]! : null);
const tackOf = (moment: Moment) => (sailsUp(moment) && moment.windFromBowDeg !== null ? sideOf(moment.windFromBowDeg) : null);
export const legAt = (legs: readonly Leg[], time: number): Leg | null => legs.find(({ from, until }) => time >= from && time < until) ?? (legs.at(-1)?.until === time ? legs.at(-1)! : null);

const sameSails = (a: SailsSet | null | undefined, b: SailsSet | null | undefined) => a?.set === b?.set && a?.to === b?.to;

/** Together they are as long as the passage. Time between two stretches that nobody worked out is a phase that is not known. */
export function phasesOf(moments: readonly Moment[]): Phase[] {
  const phases: Phase[] = [];
  for (const moment of moments) {
    const last = phases.at(-1);
    if (last && moment.from > last.until) phases.push({ from: last.until, until: moment.from, mode: null, point: null, tack: null, sails: null, moments: [] });
    const [mode, point, tack] = [modeOf(moment), pointOf(moment), tackOf(moment)];
    const open = phases.at(-1);
    if (open && open.moments.length && open.mode === mode && open.point === point && open.tack === tack && sameSails(open.sails, moment.sails)) {
      open.until = moment.until;
      open.moments.push(moment);
    } else phases.push({ from: moment.from, until: moment.until, mode, point, tack, sails: moment.sails ?? null, moments: [moment] });
  }
  return phases;
}
/** A boundary belongs to the phase it starts, and the arrival to the last one. */
export const phaseAt = (phases: readonly Phase[], time: number): number => {
  const index = phases.findIndex(({ until }) => time < until);
  return index < 0 ? phases.length - 1 : index;
};
export const nameOf = ({ mode, point, tack, sails }: Phase): string => (sails?.to ? "Reefing" : mode === null ? "Not known" : mode === "motor" || mode === "steadied" ? `Motor${sails ? `, ${setWord(sails)}${mode === "steadied" ? " up" : ""}` : ""}` : `${point}${tack ? `, ${tack} tack` : ""}${mode === "assisted" ? ", with engine" : ""}`);

/**
 * It is her own turn that counts: the wind as it was has to come over the other side on the new heading. When only the wind
 * shifts there is nothing for the crew to do that is known, and without headings nobody can tell.
 * And only when the wind is clearly before the beam on both sides, or clearly behind it, and clearly off the bow or stern. In
 * between, a shift of the wind and a turn of the yacht look the same, so the wind is only said to come over the other side.
 */
function manoeuvre(before: Moment, after: Moment, old: Leg | null, now: Leg | null): string | null {
  const [a, b] = [before.windFromBowDeg, after.windFromBowDeg];
  if (!sailsUp(before) || !sailsUp(after) || a === null || b === null || sideOf(a) === sideOf(b)) return null;
  const turned = old && now && old.windFromDeg !== null ? turnDeg(now.headingDeg, old.windFromDeg) : null;
  if (turned === null || sideOf(turned) === sideOf(a)) return SHIFT;
  const both = (low: number, high: number) => [a, turned].every((deg) => Math.abs(deg) >= low && Math.abs(deg) <= high);
  return both(10, 80) ? "Tack" : both(100, 170) ? "Gybe" : SHIFT;
}
const SHIFT = "Wind from other side";
const whole = (value: number, unit: string, digits = 1) => `${Number(value.toFixed(digits))} ${unit}`;
const degrees = (deg: number) => `${String(Math.round(deg) % 360).padStart(3, "0")}°`;

const started = (leg: Leg | null) => `Engine on beside the sails${leg?.sailOnlyKn === undefined ? "" : `, they alone would give ${whole(leg.sailOnlyKn, "kn")}`}`;
/** What changes from one stretch to the next. Nothing is an event only because the calculation starts a new stretch there. */
export function eventsOf(moments: readonly Moment[], legs: readonly Leg[], arrives: boolean): PassageEvent[] {
  if (!moments.length) return [];
  const events: PassageEvent[] = [{ at: moments[0]!.from, kind: "leave", title: "Leave", details: moments[0]!.assisted ? [started(legAt(legs, moments[0]!.from))] : modeOf(moments[0]!) !== "sail" && moments[0]!.sails ? [`Engine on, ${arrangement(moments[0]!.sails.set).toLowerCase()}`] : [] }];
  moments.slice(1).forEach((after, index) => {
    const before = moments[index]!;
    if (after.from > before.until) {
      events.push({ at: before.until, kind: "gap", title: "Not known from here", details: [] });
      events.push({ at: after.from, kind: "gap", title: "Known again", details: [] });
      return;
    }
    const [old, now] = [legAt(legs, before.from), legAt(legs, after.from)];
    const found: { kind: PassageEvent["kind"]; title: string; detail?: string }[] = [];
    const [was, is] = [modeOf(before), modeOf(after)];
    if (was !== is) found.push(was === null || is === null ? { kind: "gap", title: is === null ? "Not known from here" : "Known again" } : engineRuns(before) === engineRuns(after) ? { kind: "sails", title: is === "motor" ? "Sails down" : "Sails up" } : engineRuns(after) ? { kind: "engine", title: "Engine on", ...(is === "assisted" ? { detail: started(now) } : {}) } : { kind: "engine", title: "Engine off", ...(was === "assisted" && now ? { detail: `Engine off, ${whole(now.stwKn, "kn")} under sail alone` } : {}) });
    const turned = manoeuvre(before, after, old, now);
    if (after.sails?.to && !before.sails?.to) found.push({ kind: "sails", title: "Reef", detail: `Reef: ${arrangement(after.sails.set).toLowerCase()} to ${arrangement(after.sails.to).toLowerCase()}, no progress counted meanwhile` });
    if (before.sails?.to && !after.sails?.to) found.push({ kind: "sails", title: "Reefed", detail: `${arrangement(before.sails.to)} set` });
    if (turned) found.push({ kind: turned === SHIFT ? "weather" : "manoeuvre", title: turned });
    if (old && now && Math.abs(turnDeg(old.courseDeg, now.courseDeg)) >= 1) found.push({ kind: "course", title: `Course ${degrees(now.courseDeg)}`, detail: `Course ${degrees(now.courseDeg)}, was ${degrees(old.courseDeg)}` });
    if (before.windKn !== after.windKn || before.gustKn !== after.gustKn || (old && now && old.windFromDeg !== now.windFromDeg))
      found.push({ kind: "weather", title: "Wind changes", detail: after.windKn === null ? "Wind not known" : `Wind ${whole(after.windKn, "kn")}${now && now.windFromDeg !== null ? ` from ${compass(now.windFromDeg)}` : ""}${after.gustKn === null ? "" : `, gusts ${whole(after.gustKn, "kn")}`}` });
    if (before.waveM !== after.waveM || before.periodS !== after.periodS || (old && now && old.waveFromDeg !== now.waveFromDeg))
      found.push({ kind: "weather", title: "Waves change", detail: after.waveM === null ? "Waves not known" : `Waves ${whole(after.waveM, "m", 2)}${now && now.waveFromDeg !== null ? ` from ${compass(now.waveFromDeg)}` : ""}${after.periodS === null ? "" : `, ${whole(after.periodS, "s")}`}` });
    if (!found.length && pointOf(before) !== pointOf(after)) found.push({ kind: "manoeuvre", title: pointOf(after)! });
    if (found.length) events.push({ at: after.from, kind: found[0]!.kind, title: found[0]!.title, details: found.map(({ title, detail }) => detail ?? title) });
  });
  events.push({ at: moments.at(-1)!.until, kind: "end", title: arrives ? "Arrive" : "Worked out to here", details: [] });
  return events;
}

/**
 * The wind as it is felt on board, from the forecast wind and the way she makes over the ground. The angle is to her
 * heading, positive to starboard. Null without all of it, and the angle also when there is nothing to feel.
 */
export function apparentWind(windKn: number | null, leg: Leg | null): { kn: number; deg: number | null } | null {
  // While she reefs no way is counted, which does not mean that she lies still.
  if (windKn === null || !leg || leg.windFromDeg === null || leg.sogKn === 0) return null;
  const rad = Math.PI / 180;
  // Both as where the air comes from: the wind, and the air that she runs into.
  const [x, y] = [windKn * Math.sin(leg.windFromDeg * rad) + leg.sogKn * Math.sin(leg.courseDeg * rad), windKn * Math.cos(leg.windFromDeg * rad) + leg.sogKn * Math.cos(leg.courseDeg * rad)];
  const kn = Math.hypot(x, y);
  return { kn, deg: kn < 0.05 ? null : turnDeg(leg.headingDeg, Math.atan2(x, y) / rad) };
}

export type Light = { kind: "light" | "dark" | "unknown"; from: number; until: number };
/** Cut where it gets light or dark, and where that is no longer known. */
export function lightOf(from: number, until: number, daylight: Daylight | null): Light[] {
  if (!daylight) return [{ kind: "unknown", from, until }];
  const cuts = [daylight.from, daylight.until, ...daylight.days.flatMap((day) => [day.from, day.until])].filter((at) => at > from && at < until);
  const times = [...new Set([from, ...cuts, until])].sort((a, b) => a - b);
  return times.slice(1).reduce<Light[]>((parts, end, index) => {
    const { kind } = lightAt(daylight, times[index]!);
    const last = parts.at(-1);
    if (last?.kind === kind) last.until = end;
    else parts.push({ kind, from: times[index]!, until: end });
    return parts;
  }, []);
}
const LIGHT = { light: "daylight", dark: "night", unknown: "daylight not known" } as const;
export const writeLight = (parts: readonly Light[]): string => { const text = parts.map(({ kind }) => LIGHT[kind]).join(", then "); return text[0]!.toUpperCase() + text.slice(1); };

/** Steps of five minutes up to an hour, so that a short passage and one of days are both a swipe and a minute's play. */
export const stepFor = (ms: number): number => [5, 10, 15, 30].map((minutes) => minutes * MINUTE).find((step) => ms / step <= 36) ?? HOUR;
/** Where the time rests: the steps on the yacht's clock, and exactly every event, the start and the end. */
export function stopsOf(from: number, until: number, events: readonly PassageEvent[], utcOffsetMinutes: number): number[] {
  const step = stepFor(until - from), shift = utcOffsetMinutes * MINUTE;
  const stops = new Set([from, until, ...events.map(({ at }) => at)]);
  for (let at = (Math.floor((from + shift) / step) + 1) * step - shift; at < until; at += step) stops.add(at);
  return [...stops].sort((a, b) => a - b);
}
