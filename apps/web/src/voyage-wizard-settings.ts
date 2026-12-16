import type { Forecast } from "./ionian-forecast";
import type { ScheduleRequest } from "./voyage-schedule";

const HOUR = 3600000;
const MINUTE = 60000;

export type TimeKind = "depart" | "arrive";
/** Exact clock time, or a leave-anytime departure window (engine max five days). */
export type TimingMode = "exact" | "window";
export type Mode = "motor" | "sail" | "fallback";

/**
 * Everything step 2 collects.
 * - exact: timeKind says whether `local` is depart-at or arrive-by.
 * - window: leave anytime between `local` (earliest) and `localEnd` (latest); needs weather routing.
 * Times are wall-clock strings in the chosen zone. UTC instants are derived, never guessed.
 */
export type Settings = {
  timingMode: TimingMode;
  timeKind: TimeKind;
  /** IANA zone the time is entered in, for example "UTC" or "Europe/Helsinki". */
  zone: string;
  /** "YYYY-MM-DDTHH:mm" in that zone. Exact time, or window earliest leave. */
  local: string;
  /** Window latest leave ("YYYY-MM-DDTHH:mm"). Empty in exact mode. */
  localEnd: string;
  weather: boolean;
  /** Kept when weather routing is switched off, but not used. */
  ensemble: boolean;
  currents: boolean;
  turns: boolean;
  mode: Mode;
  /** Raw text of the minimum sailing speed in knots. Empty until the skipper enters it. */
  minSailingKn: string;
  /** Hard max true wind (kn) for weather routing. Raw text; default "25". */
  maxWindKn: string;
  /** Hard max significant wave height (m) for weather routing. Raw text; default "2". */
  maxWaveM: string;
  /** Minimum wave period (s). Collected; not enforced by the engine yet. Default "4". */
  minWavePeriodS: string;
  /** Hard rule: no sailing in darkness. Collected; not enforced yet. */
  noNightSailing: boolean;
  /** Hard rule: no arrival in darkness. Collected; not enforced yet. */
  noNightArrival: boolean;
};

/** Bounds for the minimum sailing speed. The engine's fixed speed is limited to 2 to 10 kn, so no threshold above 10 can ever apply. */
export const MIN_SAILING_BOUNDS = { min: 0.5, max: 10, default: 3 };
/** Hard max wind (kn) passed to planPassage / compareDepartures. */
export const MAX_WIND_BOUNDS = { min: 1, max: 60, default: 25 };
/** Hard max waves (m) passed to planPassage / compareDepartures. */
export const MAX_WAVE_BOUNDS = { min: 0.1, max: 10, default: 2 };
/** Minimum wave period (s). UI default only until the engine enforces it. */
export const MIN_WAVE_PERIOD_BOUNDS = { min: 1, max: 20, default: 4 };
/**
 * How many forecast days the wizard requests in downloadBatch (provider max for this path).
 * Step 2 no longer blocks dates beyond this; the engine and planWithAdvisories decide
 * after download (beyond-forecast, estimate advisories, gaps).
 */
export const FORECAST_DOWNLOAD_DAYS = 5 as const;

/** @deprecated Use FORECAST_DOWNLOAD_DAYS. Kept so older tests/docs references compile during the switch. */
export const WEATHER_HORIZON_DAYS = FORECAST_DOWNLOAD_DAYS;

/** Inclusive departure-window limit from compareDepartures / planPassage (engine). */
export const DEPARTURE_WINDOW_MAX_DAYS = 5;
const WINDOW_MAX_MS = DEPARTURE_WINDOW_MAX_DAYS * 24 * HOUR;

/** Motoring / weather-off speed the engine accepts (knots). Collected in a later step. */
export const MOTOR_SPEED_BOUNDS = { min: 2, max: 10 };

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

/** Whole UTC minute as required by planPassage (ISO ending in Z). */
export function utcMinute(ms: number) {
  return new Date(Math.floor(ms / MINUTE) * MINUTE).toISOString().replace(/\.\d{3}Z$/, "Z");
}

// --- Defaults and validation ---------------------------------------------------------------------------------

/**
 * Defaults: exact depart at the next full hour (so it is never already in the past), weather routing on
 * with ensemble / currents / tacks-and-gybes, sailing with motoring fallback below 3 kn.
 */
export function defaultSettings(now: number, zone: string): Settings {
  const start = nextFullHour(now);
  return {
    timingMode: "exact", timeKind: "depart", zone,
    local: instantToLocal(start, zone),
    localEnd: instantToLocal(start + 24 * HOUR, zone),
    weather: true, ensemble: true, currents: true, turns: true,
    mode: "fallback", minSailingKn: String(MIN_SAILING_BOUNDS.default),
    maxWindKn: String(MAX_WIND_BOUNDS.default),
    maxWaveM: String(MAX_WAVE_BOUNDS.default),
    minWavePeriodS: String(MIN_WAVE_PERIOD_BOUNDS.default),
    noNightSailing: false, noNightArrival: false,
  };
}

export const instantOf = (s: Settings) => localToInstant(s.local, s.zone);
export const instantEndOf = (s: Settings) => localToInstant(s.localEnd, s.zone);

/** Suggested sampling step for compareDepartures: hourly up to two days, else engine default (~12 samples). */
export function windowStepMinutes(earliestMs: number, latestMs: number): number | undefined {
  const spanMin = (latestMs - earliestMs) / MINUTE;
  if (!(spanMin >= 0)) return undefined;
  if (spanMin <= 2 * 24 * 60) return 60;
  return undefined;
}

export function parseMinSailing(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= MIN_SAILING_BOUNDS.min && n <= MIN_SAILING_BOUNDS.max ? n : undefined;
}

function parseBound(raw: string, bounds: { min: number; max: number }): number | undefined {
  if (!raw.trim()) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= bounds.min && n <= bounds.max ? n : undefined;
}

export const parseMaxWind = (raw: string) => parseBound(raw, MAX_WIND_BOUNDS);
export const parseMaxWave = (raw: string) => parseBound(raw, MAX_WAVE_BOUNDS);
export const parseMinWavePeriod = (raw: string) => parseBound(raw, MIN_WAVE_PERIOD_BOUNDS);

export type Errors = {
  time?: string;
  minSailingKn?: string;
  maxWindKn?: string;
  maxWaveM?: string;
  minWavePeriodS?: string;
};

function requireBound(
  raw: string, bounds: { min: number; max: number }, label: string, unit: string,
): string | undefined {
  if (!raw.trim()) return "Enter " + label + " (" + bounds.min + "–" + bounds.max + " " + unit + ").";
  if (!Number.isFinite(Number(raw))) return "Enter a number for " + label + ".";
  if (parseBound(raw, bounds) === undefined)
    return "Use " + label + " from " + bounds.min + " to " + bounds.max + " " + unit + ".";
  return undefined;
}

export function validateSettings(s: Settings, now: number): Errors {
  const errors: Errors = {};
  if (s.timingMode === "window") {
    if (!s.weather) errors.time = "Leave anytime needs weather routing on. The comparison searches forecast departures in the window.";
    else {
      const earliest = instantOf(s);
      const latest = instantEndOf(s);
      if (!s.local || !s.localEnd) errors.time = "Enter the earliest and latest leave times.";
      else if (earliest === undefined || latest === undefined)
        errors.time = "That is not a valid time in " + s.zone + ". It may fall in a skipped clock-change hour.";
      else if (earliest <= now) errors.time = "The earliest leave time has already passed. Choose a later window.";
      else if (latest < earliest) errors.time = "The latest leave time must be at or after the earliest.";
      else if (latest - earliest > WINDOW_MAX_MS)
        errors.time = "The leave window can be at most " + DEPARTURE_WINDOW_MAX_DAYS + " days (engine limit). Shorten the latest time.";
      else if (latest === earliest) errors.time = "Widen the window, or switch to Exact time for a single departure minute.";
    }
  } else {
    const kind = s.timeKind === "depart" ? "departure" : "arrival";
    const at = instantOf(s);
    if (!s.local) errors.time = "Enter the " + kind + " date and time.";
    else if (at === undefined) errors.time = "That is not a valid time in " + s.zone + ". It may fall in a skipped clock-change hour.";
    else if (at <= now) errors.time = "That " + kind + " time has already passed. Choose a later time.";
  }
  if (s.mode === "fallback") {
    const raw = s.minSailingKn.trim();
    if (!raw) errors.minSailingKn = "Enter the speed below which the engine is used, from " + MIN_SAILING_BOUNDS.min + " to " + MIN_SAILING_BOUNDS.max + " kn.";
    else if (!Number.isFinite(Number(raw))) errors.minSailingKn = "Enter a number of knots.";
    else if (parseMinSailing(raw) === undefined) errors.minSailingKn = "Use a speed from " + MIN_SAILING_BOUNDS.min + " to " + MIN_SAILING_BOUNDS.max + " kn.";
  }
  // Hard safety numbers are always validated so they stay ready when weather routing is on.
  const windErr = requireBound(s.maxWindKn, MAX_WIND_BOUNDS, "maximum wind", "kn");
  const waveErr = requireBound(s.maxWaveM, MAX_WAVE_BOUNDS, "maximum waves", "m");
  const periodErr = requireBound(s.minWavePeriodS, MIN_WAVE_PERIOD_BOUNDS, "minimum wave period", "s");
  if (windErr) errors.maxWindKn = windErr;
  if (waveErr) errors.maxWaveM = waveErr;
  if (periodErr) errors.minWavePeriodS = periodErr;
  return errors;
}

/** One line that says what was saved, in the words the screen uses. */
export function describeSettings(s: Settings) {
  let when: string;
  if (s.timingMode === "window") {
    const a = instantOf(s), b = instantEndOf(s);
    when = a === undefined || b === undefined
      ? "leave window incomplete"
      : "Leave anytime " + s.local.replace("T", " ") + " → " + s.localEnd.replace("T", " ") + " " + zoneLabel(s.zone, a) +
        " (= " + utcText(a) + " → " + utcText(b) + ")";
  } else {
    const at = instantOf(s);
    when = at === undefined ? "no valid time" : (s.timeKind === "depart" ? "Depart " : "Arrive by ") + s.local.replace("T", " ") + " " + zoneLabel(s.zone, at) + " = " + utcText(at);
  }
  const weather = s.weather ? "Weather routing on" + [s.ensemble && "wind ensemble", s.currents && "ocean currents", s.turns && "tacks and gybes"].filter(Boolean).map(x => ", " + x).join("") : "Weather routing off";
  const mode = s.mode === "motor" ? "Motoring" : s.mode === "sail" ? "Sailing only" : "Sailing with motoring fallback" + (parseMinSailing(s.minSailingKn) !== undefined ? " below " + Number(s.minSailingKn) + " kn" : "");
  const wind = parseMaxWind(s.maxWindKn), wave = parseMaxWave(s.maxWaveM), period = parseMinWavePeriod(s.minWavePeriodS);
  const safety = [
    wind !== undefined ? "max wind " + wind + " kn" : undefined,
    wave !== undefined ? "max waves " + wave + " m" : undefined,
    period !== undefined ? "min period " + period + " s" : undefined,
    s.noNightSailing ? "no night sailing" : undefined,
    s.noNightArrival ? "no night arrival" : undefined,
  ].filter(Boolean).join(", ");
  return [when, weather, mode, safety || undefined].filter(Boolean).join(" · ");
}

// --- What the engine supports today ---------------------------------------------------------------------------

export type Support = "supported" | "partial" | "missing";
export type SupportKey = "depart" | "arrive" | "window" | "weather" | "ensemble" | "currents" | "turns" |
  "motor" | "sail" | "fallback" | "minSpeed" | "maxWind" | "maxWave" | "minPeriod" | "noNightSail" | "noNightArrive";
export type SupportRow = { option: string; status: Support; engine: string; short: string; note: string };

/** Audited against planPassage / compareDepartures in voyage-schedule.ts and voyage-window.ts. */
export const engineSupport: Record<SupportKey, SupportRow> = {
  depart: { option: "Departure time", status: "supported", engine: "planPassage departure: { utc } — exact UTC minutes",
    short: "", note: "Sent as an ISO UTC minute. No whole-hour rounding." },
  arrive: { option: "Arrival time", status: "supported", engine: "planPassage arrival: { utc } — searches backwards for the latest feasible departure",
    short: "", note: "Default earliest departure is the next whole minute at or after now. Results include departureUtc, arrivalUtc and marginMinutes." },
  window: { option: "Leave anytime (window)", status: "supported", engine: "compareDepartures window up to five days, sampled departures",
    short: "", note: "Inclusive window, max " + DEPARTURE_WINDOW_MAX_DAYS + " days, at most 49 samples. Needs weather routing. Best among sampled times, not every minute." },
  weather: { option: "Weather routing on or off", status: "supported", engine: 'planPassage weather: "off" | "forecast"',
    short: "", note: '"off" times the checked preview at a constant speed with no wind, waves or currents. "forecast" needs a downloaded batch; missing forecast fails with a typed error, never simulation.' },
  ensemble: { option: "Wind ensemble", status: "supported", engine: "downloadBatch(..., includeEnsemble) + ensembleFields() + rankEnsemble()",
    short: "", note: "40 DWD ICON-EU EPS members compare shortlisted routes after a forecast departure is chosen. Needs an explicit forecast download." },
  currents: { option: "Ocean currents", status: "supported", engine: "planPassage currents with a matching forecast batch",
    short: "", note: "Open-Meteo Marine surface currents. Needs an explicit forecast download." },
  turns: { option: "Tacks and gybes", status: "supported", engine: "planPassage allowTurns",
    short: "", note: "Only has an effect when sailing, and needs wind direction." },
  motor: { option: "Motoring only", status: "supported", engine: 'weather "off" speed, or propulsion { kind: "fixed", motorKn } (2–10 kn)',
    short: "", note: "Motoring speed is collected in a later step. The wizard does not invent the HR38's motoring speed." },
  sail: { option: "Sailing only", status: "partial", engine: 'propulsion { kind: "sail", polar? }',
    short: "The engine uses an example polar unless a boat polar is supplied. No verified HR38 polar is bundled.",
    note: "Display polarSource as example or provided. Legs outside the polar remain unknown." },
  fallback: { option: "Sailing with motoring fallback", status: "partial", engine: 'propulsion { kind: "fallback", motorKn, minSailingKn, polar? }',
    short: "The sailing polar is still an example unless a boat polar is supplied. Motoring speed comes from a later step.",
    note: "Motors when polar speed is below minSailingKn or outside the polar. Equality permits sailing." },
  minSpeed: { option: "Minimum sailing speed", status: "supported", engine: "propulsion.fallback.minSailingKn (0.5–10 kn STW)",
    short: "", note: "Required for fallback. Passed through to planPassage. Motoring speed stays a separate later-step input." },
  maxWind: { option: "Maximum wind", status: "supported", engine: "planPassage / compareDepartures windLimit (kn)",
    short: "", note: "Hard crew limit. Routes that exceed it are rejected or shown as exceeded-limit advisories." },
  maxWave: { option: "Maximum waves", status: "supported", engine: "planPassage / compareDepartures waveLimit (m)",
    short: "", note: "Hard crew limit on significant wave height." },
  minPeriod: { option: "Minimum wave period", status: "supported",
    engine: "ScheduleRequest minWavePeriodS — applied at maximum wave height",
    short: "", note: "Positive seconds. At the skipper's waveLimit height, shorter periods fail; lower waves are not period-checked." },
  noNightSail: { option: "No night sailing", status: "supported",
    engine: "ScheduleRequest noNightSailing — daylight for the whole underway passage",
    short: "", note: "NOAA solar model at leg ends and ≤5 min samples. Approximation only." },
  noNightArrive: { option: "No night arrival", status: "supported",
    engine: "ScheduleRequest noNightArrival — daylight at destination ETA",
    short: "", note: "Earlier night travel is allowed unless no night sailing is also set." },
};

// --- Mapping onto planPassage ---------------------------------------------------------------------------------

export type Gap = { field: string; kind: "needs-engine" | "partial-engine" | "later-step"; message: string };
export type Adjustment = { field: string; from: string; to: string; reason: string };

/** Propulsion fields step 2 can fill. motorKn is added when a later step supplies it. */
export type PassageDriveDraft =
  | { kind: "fixed"; motorKn?: number }
  | { kind: "sail" }
  | { kind: "fallback"; minSailingKn: number; motorKn?: number };

/**
 * Draft for planPassage. Complete it with speed / motorKn / windLimit / waveLimit / batch
 * from later steps before calling planPassage. Never call with a partial draft.
 */
export type EngineOptions = {
  /** Timing + weather mode + the propulsion and flags this step knows. */
  request: {
    weather: "off" | "forecast";
    departure?: { utc: string };
    arrival?: { utc: string };
    window?: { earliest: { utc: string }; latest: { utc: string } };
    /** Present for leave-anytime; omitted for exact timing. */
    stepMinutes?: number;
    allowTurns?: boolean;
    currents?: boolean;
    propulsion?: PassageDriveDraft;
    /** Present only when weather is off and a later step already supplied speed. */
    speed?: number;
    windLimit?: number;
    waveLimit?: number;
    minWavePeriodS?: number;
    noNightSailing?: boolean;
    noNightArrival?: boolean;
  };
  /** compareDepartures when a leave window is set; otherwise planWithAdvisories / planPassage. */
  search: "exact" | "window";
  /** How a later step must download the forecast: the arguments of downloadBatch. Nothing is downloaded here. */
  forecast: { needed: boolean; directional: boolean; includeCurrents: boolean; includeEnsemble: boolean; days: typeof FORECAST_DOWNLOAD_DAYS };
  /** Inputs still required before planPassage can run. */
  needed: Array<"speed" | "motorKn" | "windLimit" | "waveLimit" | "batch">;
  adjustments: Adjustment[];
  /** Values the skipper set that are not used, and why. Never dropped silently. */
  ignored: { field: string; reason: string }[];
  gaps: Gap[];
};
export type Mapped = { ok: true; options: EngineOptions } | { ok: false; errors: Errors };

export type MapContext = {
  now: number;
  /** Motoring / weather-off speed (2–10 kn) from a later step. Never invent it here. */
  motorKn?: number;
  windLimit?: number;
  waveLimit?: number;
};

const validMotor = (n: number | undefined): n is number =>
  n !== undefined && Number.isFinite(n) && n >= MOTOR_SPEED_BOUNDS.min && n <= MOTOR_SPEED_BOUNDS.max;

/** Pure. Maps wizard settings onto a planPassage / compareDepartures draft. Does not fetch, plan or invent speeds. */
export function toEngineOptions(s: Settings, ctx: MapContext): Mapped {
  const errors = validateSettings(s, ctx.now);
  if (errors.time || errors.minSailingKn || errors.maxWindKn || errors.maxWaveM || errors.minWavePeriodS)
    return { ok: false, errors };

  const adjustments: Adjustment[] = [];
  const ignored: EngineOptions["ignored"] = [];
  const gaps: Gap[] = [];
  const needed: EngineOptions["needed"] = [];
  const search: EngineOptions["search"] = s.timingMode === "window" ? "window" : "exact";

  let request: EngineOptions["request"];
  if (search === "window") {
    const earliest = instantOf(s), latest = instantEndOf(s);
    if (earliest === undefined || latest === undefined) return { ok: false, errors: { time: "Enter a valid leave window." } };
    const step = windowStepMinutes(earliest, latest);
    request = {
      weather: "forecast",
      window: { earliest: { utc: utcMinute(earliest) }, latest: { utc: utcMinute(latest) } },
      ...(step !== undefined ? { stepMinutes: step } : {}),
    };
  } else {
    const at = instantOf(s);
    if (at === undefined) return { ok: false, errors: { time: "Enter a valid time." } };
    const utc = utcMinute(at);
    request = {
      weather: s.weather ? "forecast" : "off",
      ...(s.timeKind === "depart" ? { departure: { utc } } : { arrival: { utc } }),
    };
  }

  const sailing = s.mode !== "motor";
  if (s.weather) {
    request.currents = s.currents;
    request.allowTurns = s.turns && sailing;
    if (s.turns && !sailing) ignored.push({ field: "tacks and gybes", reason: "They have no effect when motoring." });

    if (s.mode === "motor") {
      request.propulsion = validMotor(ctx.motorKn) ? { kind: "fixed", motorKn: ctx.motorKn } : { kind: "fixed" };
      if (!validMotor(ctx.motorKn)) {
        needed.push("motorKn");
        gaps.push({ field: "motoring speed", kind: "later-step", message: "Enter a motoring speed of " + MOTOR_SPEED_BOUNDS.min + "–" + MOTOR_SPEED_BOUNDS.max + " kn in a later step. The wizard does not assume the boat's speed." });
      }
    } else if (s.mode === "sail") {
      request.propulsion = { kind: "sail" };
      gaps.push({ field: "mode", kind: "partial-engine", message: engineSupport.sail.short });
    } else {
      const minSailingKn = parseMinSailing(s.minSailingKn)!;
      request.propulsion = validMotor(ctx.motorKn)
        ? { kind: "fallback", minSailingKn, motorKn: ctx.motorKn }
        : { kind: "fallback", minSailingKn };
      if (!validMotor(ctx.motorKn)) {
        needed.push("motorKn");
        gaps.push({ field: "motoring speed", kind: "later-step", message: "Enter a motoring speed of " + MOTOR_SPEED_BOUNDS.min + "–" + MOTOR_SPEED_BOUNDS.max + " kn for the fallback in a later step." });
      }
      gaps.push({ field: "mode", kind: "partial-engine", message: engineSupport.fallback.short });
    }

    needed.push("batch");
    gaps.push({ field: "forecast", kind: "later-step", message: "A later step downloads the forecast before planPassage runs." });
    const windLimit = parseMaxWind(s.maxWindKn) ?? ctx.windLimit;
    const waveLimit = parseMaxWave(s.maxWaveM) ?? ctx.waveLimit;
    if (windLimit !== undefined) request.windLimit = windLimit;
    else needed.push("windLimit");
    if (waveLimit !== undefined) request.waveLimit = waveLimit;
    else needed.push("waveLimit");
    const period = parseMinWavePeriod(s.minWavePeriodS);
    if (period !== undefined) request.minWavePeriodS = period;
    if (s.noNightSailing) request.noNightSailing = true;
    if (s.noNightArrival) request.noNightArrival = true;
  } else {
    for (const [on, name] of [[s.ensemble, "wind ensemble"], [s.currents, "ocean currents"], [s.turns, "tacks and gybes"]] as const)
      if (on) ignored.push({ field: name, reason: "Weather routing is off. The choice is kept for when it is switched on." });
    if (s.mode === "sail" || s.mode === "fallback")
      ignored.push({ field: s.mode === "sail" ? "sailing only" : "sailing with motoring fallback", reason: "Weather routing is off, so timing uses a constant speed only. The travel mode is kept for when weather routing is on." });
    ignored.push({ field: "maximum wind", reason: "Weather routing is off, so wind limits are not used until it is switched on." });
    ignored.push({ field: "maximum waves", reason: "Weather routing is off, so wave limits are not used until it is switched on." });
    if (parseMinWavePeriod(s.minWavePeriodS) !== undefined)
      ignored.push({ field: "minimum wave period", reason: "Weather routing is off, so wave period cannot be checked without a forecast." });
    if (s.noNightSailing) request.noNightSailing = true;
    if (s.noNightArrival) request.noNightArrival = true;
    if (validMotor(ctx.motorKn)) request.speed = ctx.motorKn;
    else {
      needed.push("speed");
      gaps.push({ field: "speed", kind: "later-step", message: "Enter a constant speed of " + MOTOR_SPEED_BOUNDS.min + "–" + MOTOR_SPEED_BOUNDS.max + " kn in a later step for weather-off timing." });
    }
    if (s.minSailingKn.trim() && s.mode !== "fallback") ignored.push({ field: "minimum sailing speed", reason: "Only used with sailing and motoring fallback." });
    else if (s.minSailingKn.trim() && s.mode === "fallback") ignored.push({ field: "minimum sailing speed", reason: "Weather routing is off, so the sailing threshold is not used until weather routing is on." });
  }

  if (s.mode !== "fallback" && s.minSailingKn.trim() && s.weather)
    ignored.push({ field: "minimum sailing speed", reason: "Only used with sailing and motoring fallback." });

  return { ok: true, options: {
    request, search,
    forecast: { needed: request.weather === "forecast", directional: request.weather === "forecast", includeCurrents: request.weather === "forecast" && s.currents, includeEnsemble: request.weather === "forecast" && s.ensemble, days: FORECAST_DOWNLOAD_DAYS },
    needed: [...new Set(needed)],
    adjustments, ignored, gaps,
  } };
}

/**
 * Builds a complete ScheduleRequest when every later-step value is present.
 * Returns undefined while the draft still has gaps. Used by tests and by step 3.
 */
export function toScheduleRequest(options: EngineOptions, extras: {
  speed?: number;
  motorKn?: number;
  windLimit?: number;
  waveLimit?: number;
  batch?: Forecast[];
} = {}): ScheduleRequest | undefined {
  const { request } = options;
  const timing = {
    ...(request.departure ? { departure: request.departure } : {}),
    ...(request.arrival ? { arrival: request.arrival } : {}),
    ...(request.window ? { window: request.window } : {}),
  };
  const daylight = {
    ...(request.noNightSailing ? { noNightSailing: true as const } : {}),
    ...(request.noNightArrival ? { noNightArrival: true as const } : {}),
  };
  if (request.weather === "off") {
    const speed = request.speed ?? extras.speed;
    if (!validMotor(speed)) return undefined;
    return { weather: "off", speed, ...timing, ...daylight };
  }
  const motorKn = (request.propulsion && "motorKn" in request.propulsion ? request.propulsion.motorKn : undefined) ?? extras.motorKn;
  const windLimit = request.windLimit ?? extras.windLimit;
  const waveLimit = request.waveLimit ?? extras.waveLimit;
  const batch = extras.batch;
  if (windLimit === undefined || waveLimit === undefined || !batch?.length) return undefined;
  const drive = request.propulsion;
  if (!drive) return undefined;
  const common = {
    weather: "forecast" as const, batch, windLimit, waveLimit,
    currents: request.currents, allowTurns: request.allowTurns, ...timing, ...daylight,
    ...(request.minWavePeriodS !== undefined ? { minWavePeriodS: request.minWavePeriodS } : {}),
  };
  if (drive.kind === "sail") return { ...common, propulsion: { kind: "sail" } };
  if (!validMotor(motorKn)) return undefined;
  if (drive.kind === "fixed") return { ...common, propulsion: { kind: "fixed", motorKn } };
  return { ...common, propulsion: { kind: "fallback", motorKn, minSailingKn: drive.minSailingKn } };
}
