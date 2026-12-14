import { deadlineHour } from "./voyage-days";
import type { Trip } from "./voyage-planner";
import type { Propulsion } from "./voyage-polar";

const HOUR = 3600000;

export type TimeKind = "depart" | "arrive";
export type Mode = "motor" | "sail" | "fallback";

/**
 * Everything step 2 collects. Exactly one time is stored: timeKind says what it means.
 * The time is a wall-clock string in the chosen zone. The instant it names (UTC) is derived, never guessed.
 */
export type Settings = {
  timeKind: TimeKind;
  /** IANA zone the time is entered in, for example "UTC" or "Europe/Helsinki". */
  zone: string;
  /** "YYYY-MM-DDTHH:mm" in that zone, the value format of datetime-local. */
  local: string;
  weather: boolean;
  /** Kept when weather routing is switched off, but not used. */
  ensemble: boolean;
  currents: boolean;
  turns: boolean;
  mode: Mode;
  /** Raw text of the minimum sailing speed in knots. Empty until the skipper enters it. */
  minSailingKn: string;
};

/** Bounds for the minimum sailing speed. The engine's fixed speed is limited to 2 to 10 kn, so no threshold above 10 can ever apply. */
export const MIN_SAILING_BOUNDS = { min: 0.5, max: 10 };
/** Forecasts reach about five days from download and the engine's deadline must stay under 120 hours after the departure date. */
export const WEATHER_HORIZON_DAYS = 4;

// --- Time zones ---------------------------------------------------------------------------------------------

const formats = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, zone: string) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    formats.set(zone, f);
  }
  const out: Record<string, string> = {};
  for (const p of f.formatToParts(ms)) out[p.type] = p.value;
  return out;
}

export function isZone(zone: string) {
  try { new Intl.DateTimeFormat("en-CA", { timeZone: zone }); return true; } catch { return false; }
}

/** Offset of a zone from UTC in milliseconds at an instant (positive east of Greenwich). */
export function zoneOffsetMs(ms: number, zone: string) {
  const o = parts(ms, zone);
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) - Math.floor(ms / 1000) * 1000;
}

export function instantToLocal(ms: number, zone: string) {
  const o = parts(ms, zone);
  return o.year + "-" + o.month + "-" + o.day + "T" + String(+o.hour % 24).padStart(2, "0") + ":" + o.minute;
}

/** The instant a wall-clock time names in a zone, or undefined when the text is not a real time there (including skipped clock-change hours). */
export function localToInstant(local: string, zone: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m || !isZone(zone)) return undefined;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (!Number.isFinite(guess)) return undefined;
  let t = guess - zoneOffsetMs(guess, zone);
  t = guess - zoneOffsetMs(t, zone);
  return instantToLocal(t, zone) === local ? t : undefined;
}

const sign = (ms: number) => (ms < 0 ? "-" : "+");
export function zoneLabel(zone: string, ms: number) {
  if (zone === "UTC") return "UTC";
  const off = Math.abs(zoneOffsetMs(ms, zone)) / 60000;
  return zone + " (UTC" + sign(zoneOffsetMs(ms, zone)) + String(Math.floor(off / 60)).padStart(2, "0") + ":" + String(off % 60).padStart(2, "0") + ")";
}

export const utcText = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
export const nextFullHour = (now: number) => (Math.floor(now / HOUR) + 1) * HOUR;

// --- Defaults and validation ---------------------------------------------------------------------------------

/**
 * Defaults: depart at the next full hour (so it is never already in the past), weather routing off,
 * all weather options off, the engine's own default speed model (one fixed speed, which is motoring), no threshold.
 */
export function defaultSettings(now: number, zone: string): Settings {
  return { timeKind: "depart", zone, local: instantToLocal(nextFullHour(now), zone), weather: false, ensemble: false, currents: false, turns: false, mode: "motor", minSailingKn: "" };
}

export const instantOf = (s: Settings) => localToInstant(s.local, s.zone);

export function parseMinSailing(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= MIN_SAILING_BOUNDS.min && n <= MIN_SAILING_BOUNDS.max ? n : undefined;
}

export type Errors = { time?: string; minSailingKn?: string };

export function validateSettings(s: Settings, now: number): Errors {
  const errors: Errors = {};
  const kind = s.timeKind === "depart" ? "departure" : "arrival";
  const at = instantOf(s);
  if (!s.local) errors.time = "Enter the " + kind + " date and time.";
  else if (at === undefined) errors.time = "That is not a valid time in " + s.zone + ". It may fall in a skipped clock-change hour.";
  else if (at <= now) errors.time = "That " + kind + " time has already passed. Choose a later time.";
  else if (s.weather && at > now + WEATHER_HORIZON_DAYS * 24 * HOUR)
    errors.time = "Weather routing covers about " + WEATHER_HORIZON_DAYS + " days ahead. Choose an earlier " + kind + " or switch weather routing off.";
  if (s.mode === "fallback") {
    const raw = s.minSailingKn.trim();
    if (!raw) errors.minSailingKn = "Enter the speed below which the engine is used, from " + MIN_SAILING_BOUNDS.min + " to " + MIN_SAILING_BOUNDS.max + " kn. There is no default.";
    else if (!Number.isFinite(Number(raw))) errors.minSailingKn = "Enter a number of knots.";
    else if (parseMinSailing(raw) === undefined) errors.minSailingKn = "Use a speed from " + MIN_SAILING_BOUNDS.min + " to " + MIN_SAILING_BOUNDS.max + " kn.";
  }
  return errors;
}

/** One line that says what was saved, in the words the screen uses. */
export function describeSettings(s: Settings) {
  const at = instantOf(s);
  const when = at === undefined ? "no valid time" : (s.timeKind === "depart" ? "Depart " : "Arrive by ") + s.local.replace("T", " ") + " " + zoneLabel(s.zone, at) + " = " + utcText(at);
  const weather = s.weather ? "Weather routing on" + [s.ensemble && "wind ensemble", s.currents && "ocean currents", s.turns && "tacks and gybes"].filter(Boolean).map(x => ", " + x).join("") : "Weather routing off";
  const mode = s.mode === "motor" ? "Motoring" : s.mode === "sail" ? "Sailing only" : "Sailing with motoring fallback" + (parseMinSailing(s.minSailingKn) !== undefined ? " below " + Number(s.minSailingKn) + " kn" : "");
  return [when, weather, mode].join(" · ");
}

// --- What the engine supports today ---------------------------------------------------------------------------

export type Support = "supported" | "partial" | "missing";
export type SupportKey = "depart" | "arrive" | "weather" | "ensemble" | "currents" | "turns" | "motor" | "sail" | "fallback" | "minSpeed";
export type SupportRow = { option: string; status: Support; engine: string; short: string; note: string };

/** Audited against planTrip, Trip, downloadBatch, forecastField, currentField, ensembleFields and deadlineHour. Update it when Codex changes the engine. */
export const engineSupport: Record<SupportKey, SupportRow> = {
  depart: { option: "Departure time", status: "partial", engine: "Trip.earliest and Trip.latest: whole UTC hours 0 to 23 of one UTC date",
    short: "The engine plans in whole UTC hours. Minutes are rounded up and shown below.",
    note: "A single time is earliest = latest. The engine searches a window of departures, which the later time-window step will supply." },
  arrive: { option: "Arrival time", status: "partial", engine: "Trip.arriveBy: hours after 00:00 UTC of the departure date, under 120 (deadlineHour)",
    short: "The engine treats this as a deadline (arrive no later), not planning backwards from it (requested).",
    note: "It needs a departure window from the later step. Minutes are rounded down so the deadline is never later than asked." },
  weather: { option: "Weather routing on or off", status: "missing", engine: "none: planTrip(trip, flex, forecast?) has no switch; without a forecast it falls back to bench simulation",
    short: "Needs engine support (requested): there is no weather-free timing mode.",
    note: "Weather routing counts as on only when a forecast is downloaded explicitly and passed in. The wizard never uses the simulation fallback." },
  ensemble: { option: "Wind ensemble", status: "supported", engine: "downloadBatch(..., includeEnsemble) + ensembleFields() + rankEnsemble()",
    short: "", note: "40 DWD ICON-EU EPS members compare the shortlisted routes. Needs an explicit forecast download." },
  currents: { option: "Ocean currents", status: "supported", engine: "downloadBatch(..., includeCurrents) + currentField() passed as planTrip(currents)",
    short: "", note: "Open-Meteo Marine surface currents. Needs an explicit forecast download." },
  turns: { option: "Tacks and gybes", status: "supported", engine: "planTrip(..., allowTurns)",
    short: "", note: "Only has an effect when sailing, and needs wind direction. Bench allowances: 3 min per tack, 2 min per gybe." },
  motor: { option: "Motoring only", status: "supported", engine: 'propulsion "fixed" with Trip.speed (2 to 10 kn)',
    short: "", note: "One fixed speed for every leg. The engine does not separate motoring from cruising." },
  sail: { option: "Sailing only", status: "partial", engine: 'propulsion "sail" with the bench polar in voyage-polar.ts',
    short: "The engine uses an example polar, not HR38 performance data.",
    note: "Legs where the polar gives no speed are excluded." },
  fallback: { option: "Sailing with motoring fallback", status: "partial", engine: 'propulsion "fallback"',
    short: "The engine motors only where the example polar gives zero speed (wind under 4 kn or closer than 45° to it).",
    note: "It motors at Trip.speed. The polar is an example, not HR38 data." },
  minSpeed: { option: "Minimum sailing speed", status: "missing", engine: "none: no threshold parameter",
    short: "Needs engine support (requested): the engine cannot yet switch to the engine below a chosen speed.",
    note: "The value is stored and shown but not passed to planTrip." },
};

// --- Mapping onto the engine's types --------------------------------------------------------------------------

export type Gap = { field: string; kind: "needs-engine" | "partial-engine" | "later-step"; message: string };
export type Adjustment = { field: string; from: string; to: string; reason: string };
export type EngineOptions = {
  /** UTC date (YYYY-MM-DD) the engine's hour numbers count from. Undefined until the departure window is known. */
  date?: string;
  /** Only the Trip fields this step can fill. Speed, limits and the departure window come from later steps. */
  trip: Partial<Pick<Trip, "earliest" | "latest" | "arriveBy">>;
  propulsion: Propulsion;
  /** planTrip's allowTurns argument. */
  allowTurns: boolean;
  /** How a later step must download the forecast: the arguments of downloadBatch. Nothing is downloaded here. */
  forecast: { needed: boolean; directional: boolean; includeCurrents: boolean; includeEnsemble: boolean; days: 5 };
  /** Stored, not understood by the engine yet. */
  minSailingKn?: number;
  adjustments: Adjustment[];
  /** Values the skipper set that are not used, and why. Never dropped silently. */
  ignored: { field: string; reason: string }[];
  gaps: Gap[];
};
export type Mapped = { ok: true; options: EngineOptions } | { ok: false; errors: Errors };

export type MapContext = { now: number; departure?: { date: string; earliest: number; latest: number } };

const propulsionOf: Record<Mode, Propulsion> = { motor: "fixed", sail: "sail", fallback: "fallback" };
const hhmm = (ms: number) => utcText(ms).slice(0, 16);

/** Pure. Maps the wizard state onto planTrip's inputs and the forecast download flags. Does not fetch, plan or throw on engine gaps. */
export function toEngineOptions(s: Settings, ctx: MapContext): Mapped {
  const errors = validateSettings(s, ctx.now);
  const at = instantOf(s);
  if (errors.time || errors.minSailingKn || at === undefined) return { ok: false, errors };
  const adjustments: Adjustment[] = [], ignored: EngineOptions["ignored"] = [], gaps: Gap[] = [];
  const trip: EngineOptions["trip"] = {};
  let date: string | undefined;

  if (s.timeKind === "depart") {
    const hour = Math.ceil(at / HOUR) * HOUR;
    if (hour !== at) adjustments.push({ field: "departure", from: hhmm(at), to: hhmm(hour), reason: "The engine plans in whole UTC hours, so the departure is rounded up." });
    date = new Date(hour).toISOString().slice(0, 10);
    trip.earliest = trip.latest = new Date(hour).getUTCHours();
  } else {
    const hour = Math.floor(at / HOUR) * HOUR;
    if (hour !== at) adjustments.push({ field: "arrival", from: hhmm(at), to: hhmm(hour), reason: "The engine plans in whole UTC hours, so the arrival deadline is rounded down." });
    gaps.push({ field: "arrival", kind: "partial-engine", message: engineSupport.arrive.short });
    if (ctx.departure) {
      date = ctx.departure.date;
      trip.earliest = ctx.departure.earliest;
      trip.latest = ctx.departure.latest;
      try { trip.arriveBy = deadlineHour(date, new Date(hour).toISOString().slice(0, 10), new Date(hour).getUTCHours()); }
      catch (e) { gaps.push({ field: "arrival", kind: "partial-engine", message: e instanceof Error ? e.message : "The engine cannot take that arrival." }); }
    } else gaps.push({ field: "departure window", kind: "later-step", message: "Planning to an arrival time needs a departure window. That step is defined later." });
  }

  const sailing = s.mode !== "motor";
  const turns = s.weather && s.turns && sailing;
  if (s.weather) {
    if (s.turns && !sailing) ignored.push({ field: "tacks and gybes", reason: "They have no effect when motoring." });
  } else {
    gaps.push({ field: "weather routing", kind: "needs-engine", message: engineSupport.weather.short });
    for (const [on, name] of [[s.ensemble, "wind ensemble"], [s.currents, "ocean currents"], [s.turns, "tacks and gybes"]] as const)
      if (on) ignored.push({ field: name, reason: "Weather routing is off. The choice is kept for when it is switched on." });
  }
  if (s.mode === "sail") gaps.push({ field: "mode", kind: "partial-engine", message: engineSupport.sail.short });
  let minSailingKn: number | undefined;
  if (s.mode === "fallback") {
    minSailingKn = parseMinSailing(s.minSailingKn);
    gaps.push({ field: "mode", kind: "partial-engine", message: engineSupport.fallback.short });
    gaps.push({ field: "minimum sailing speed", kind: "needs-engine", message: engineSupport.minSpeed.short });
  } else if (s.minSailingKn.trim()) ignored.push({ field: "minimum sailing speed", reason: "Only used with sailing and motoring fallback." });

  return { ok: true, options: {
    date, trip, propulsion: propulsionOf[s.mode], allowTurns: turns,
    forecast: { needed: s.weather, directional: s.weather, includeCurrents: s.weather && s.currents, includeEnsemble: s.weather && s.ensemble, days: 5 },
    minSailingKn, adjustments, ignored, gaps,
  } };
}
