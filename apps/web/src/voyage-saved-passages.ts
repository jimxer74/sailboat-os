import { cacheAge, hour, type Point } from "./ionian-forecast";
import { validateSettings as settingsErrors, type Settings } from "./voyage-wizard-settings";
import type { ResultsSummary } from "./voyage-wizard-results";
import type { PlannerWeather } from "./voyage-planner-weather";
import type { ResultsDeps } from "./voyage-wizard-results-view";
import type { Corridor } from "./voyage-corridor";

export const libraryKey = "sailboat-os.desktop-playback.saved-passages";
const maxChars = 1_000_000;
const maxLegs = 2048;
const invalid = "Invalid or unsupported saved passage data. Nothing was changed.";
function check(ok: unknown, reason = invalid): asserts ok {
  if (!ok) throw Error(reason);
}

type Calculation = Awaited<ReturnType<ResultsDeps["plan"] | ResultsDeps["compare"]>>;
export type Capture = {
  result: Calculation;
  weather?: PlannerWeather;
  calculated: number;
  settings: Settings;
  points: readonly Point[];
  grid: Corridor;
};
type Leg = { start: number; end: number; windKn: number | null; waveM: number | null };
type ForecastEvidence = { source: PlannerWeather["source"]; retrieved: number; expires: number };
export type Passage = {
  calculated: number;
  coordinates: "WGS84 degrees";
  waypoints: Point[];
  track: Point[];
  legs: Leg[];
  departure: number;
  arrival: number;
  option: string;
  label: string;
  mode: "forecast" | "timing only" | "estimate" | "exceeded";
  settings: Settings;
  source: string;
  assumptions: string;
  polar: string;
  forecast: ForecastEvidence | null;
  horizon: number | null;
  evidence: string[];
};
type Revision = Passage & { revisionId: string; saved: number };
export type Plan = { planId: string; name: string; archived: boolean; revisions: Revision[] };
type Library = { version: 1; plans: Plan[] };

const time = (ms: number) => Number.isSafeInteger(ms) && ms > 0 && ms < 8640000000000000;
const text = (s: string, max = 1024) => typeof s === "string" && !!s.trim() && s.length <= max;
const sample = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0);
const bounded = (a: unknown, min: number, max: number) => Array.isArray(a) && a.length >= min && a.length <= max;
const point = (p: Point) => Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
  Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180;

function validateSettings(s: Settings) {
  check(["exact", "window"].includes(s.timingMode) && ["depart", "arrive"].includes(s.timeKind) &&
    ["fallback", "sail", "motor"].includes(s.mode) &&
    [s.weather, s.turns, s.ensemble, s.currents, s.noNightArrival, s.noNightSailing].every(b => typeof b === "boolean") &&
    [s.minSailingKn, s.maxWindKn, s.maxWaveM, s.minWavePeriodS].every(n =>
      typeof n === "string" && n.length <= 32 && (!n || Number.isFinite(Number(n)) && Number(n) > 0)) &&
    text(s.zone, 80) && text(s.local, 16) && typeof s.localEnd === "string" && s.localEnd.length <= 16 &&
    // Check bounds and local times independently of today's date. Historical plans remain readable.
    !Object.keys(settingsErrors(s, 0)).length);
}

export function validatePassage(p: Passage) {
  check(time(p.calculated) && time(p.departure) && time(p.arrival) && p.arrival > p.departure &&
    p.coordinates === "WGS84 degrees" && bounded(p.waypoints, 2, 10) && bounded(p.legs, 1, maxLegs) &&
    bounded(p.track, 2, maxLegs + 1) && p.track.length === p.legs.length + 1 &&
    bounded(p.evidence, 0, 40) && p.evidence.every(v => text(v)) &&
    [p.option, p.label, p.source, p.assumptions, p.polar].every(v => text(v)) &&
    ["forecast", "timing only", "estimate", "exceeded"].includes(p.mode));
  validateSettings(p.settings);
  check(p.settings.weather === (p.mode !== "timing only"));
  for (const pos of [...p.waypoints, ...p.track]) check(point(pos));
  for (const index of [0, -1]) {
    const waypoint = p.waypoints.at(index)!, endpoint = p.track.at(index)!;
    check(Math.abs(waypoint.latitude - endpoint.latitude) < 1e-7 &&
      Math.abs(waypoint.longitude - endpoint.longitude) < 1e-7);
  }
  let previous = p.departure;
  for (const leg of p.legs) {
    if (p.mode === "timing only" || p.mode === "estimate")
      check(leg.start === previous && leg.windKn === null && leg.waveM === null);
    check(time(leg.start) && time(leg.end) && leg.start >= previous && leg.end > leg.start &&
      sample(leg.windKn) && sample(leg.waveM));
    previous = leg.end;
  }
  check(previous === p.arrival && (p.horizon === null || time(p.horizon)));
  const f = p.forecast;
  if (f !== null) check(p.settings.weather && ["primary", "cached", "retained", "paired"].includes(f.source) &&
    time(f.retrieved) && f.retrieved <= p.calculated && time(f.expires) &&
    f.expires > f.retrieved && f.expires <= f.retrieved + cacheAge);
}

function forecastEvidence(weather: PlannerWeather | undefined, calculated: number): ForecastEvidence | null {
  if (!weather || !bounded(weather.forecasts, 1, 256)) return null;
  const retrieved = weather.forecasts[0]?.retrieved;
  if (!time(retrieved) || retrieved > calculated) return null;
  for (const cell of weather.forecasts) if (cell?.retrieved !== retrieved) return null;
  const expires = Math.min(retrieved + cacheAge, weather.expiresAt ?? Infinity);
  return time(expires) && expires > retrieved ? { source: weather.source, retrieved, expires } : null;
}

// Results already convert each evaluated endPoint through grid.position, including
// highlighted alternatives outside plan.options. Never run highlights or plan again.
export function capturePassage(capture: Capture, summary: ResultsSummary): Passage {
  const { result, weather, calculated, settings, points, grid } = capture;
  const index = summary.cards.findIndex(c => c.selected);
  const card = summary.cards[index];
  const track = card?.positions;
  check(card && bounded(points, 2, 10) && track && bounded(track, 2, maxLegs + 1),
    "Exact selected geometry unavailable. Nothing was saved.");
  const departure = Date.parse(card.leaveUtc), arrival = Date.parse(card.arriveUtc);
  if (!("status" in result) && "weatherUsed" in result) check(result.weatherUsed === card.weatherUsed);
  const exact = "status" in result ? undefined : result;
  const advisory = exact && "advisory" in exact ? exact :
    "status" in result && result.status === "unavailable" ? result.preview : undefined;
  const mode = advisory?.advisory ?? (card.weatherUsed ? "forecast" : "timing only");
  const evidence: string[] = [];
  if (summary.diagNote) evidence.push(summary.diagNote);
  if (weather?.diagnostic) evidence.push(weather.diagnostic);
  let legs: Leg[];
  if (card.weatherUsed) {
    const samples = card.exposureLegs;
    check(samples && samples.length === track.length - 1);
    const midnight = Math.floor(departure / (24 * hour)) * 24 * hour;
    legs = samples.map(l => ({
      start: midnight + Math.round(l.start * hour), end: midnight + Math.round(l.end * hour),
      windKn: l.wind ?? null, waveM: l.wave ?? null,
    }));
    if (legs.some((l, i) => l.start !== (i ? legs[i - 1].end : departure)))
      evidence.push("Unknown weather during gaps between timed legs.");
  } else {
    const timing = exact && "weatherUsed" in exact && !exact.weatherUsed ? exact : undefined;
    check(grid.legs.length === track.length - 1 && (timing || advisory?.advisory === "estimate"));
    let elapsed = 0;
    legs = grid.legs.map((leg, i) => {
      const start = departure + Math.round(elapsed * hour);
      elapsed += timing ? timing.legs[i].hours : advisory?.advisory === "estimate" ? leg.nm / advisory.speed : NaN;
      return { start, end: departure + Math.round(elapsed * hour), windKn: null, waveM: null };
    });
  }
  if (advisory) {
    const item = advisory.advisory === "estimate" ? advisory : advisory.options[index];
    evidence.push("Review required · " + advisory.advisory, ...item.issues.map(issue => "Trip limit or gap · " + issue));
    if (advisory.advisory === "estimate") {
      evidence.push(advisory.cause, ...advisory.violations);
      if (advisory.lateMinutes) evidence.push("Arrival deadline exceeded");
      if (item.wind !== null) evidence.push("Partial wind sample · " + item.wind + " kn");
      if (item.wave !== null) evidence.push("Partial wave sample · " + item.wave + " m");
    }
  }
  for (const [name, counts] of Object.entries(card.uncertainty ?? {})) {
    if (counts?.failed) evidence.push(name + " · " + counts.failed + " failed weather tests");
    if (counts?.unknown) evidence.push(name + " · " + counts.unknown + " Unknown weather tests");
  }
  if (mode === "forecast" || mode === "exceeded") {
    if (legs.some(l => l.windKn === null || l.waveM === null))
      evidence.push("Unknown · missing leg weather");
    if (settings.maxWindKn && legs.some(l => l.windKn !== null && l.windKn > Number(settings.maxWindKn)))
      evidence.push("Wind exceeded trip limit");
    if (settings.maxWaveM && legs.some(l => l.waveM !== null && l.waveM > Number(settings.maxWaveM)))
      evidence.push("Waves exceeded trip limit");
  }
  const gust = card.windowGusts;
  if (gust) evidence.push("Gust coverage · " + gust.coverage);
  if (Number.isFinite(gust?.peakKn)) evidence.push("Sampled gust · " + gust!.peakKn + " kn (coverage may be partial)");
  else evidence.push("Gust Unknown · no supported sample");
  const copy = ({ latitude, longitude }: Point) => ({ latitude, longitude });
  const passage: Passage = {
    calculated, coordinates: "WGS84 degrees", waypoints: points.map(copy), track: track.map(copy),
    departure, arrival, legs, option: card.id, label: card.label, settings: { ...settings }, mode,
    source: summary.sourceNote, assumptions: summary.defaultsNote, polar: summary.polarNote || "Unknown · no polar reported",
    forecast: settings.weather ? forecastEvidence(weather, calculated) : null,
    horizon: summary.horizonUtc ? Date.parse(summary.horizonUtc) : null, evidence,
  };
  validatePassage(passage);
  return passage;
}

export function validity(p: Passage, now: number) {
  const f = p.forecast;
  if (!f) return p.mode === "timing only" ? "Timing only · weather off" : "Unknown · forecast provenance incomplete";
  if (!time(now) || now < f.retrieved) return "Unknown · check device clock";
  if (now >= f.expires || (p.horizon !== null && now >= p.horizon)) return "Expired forecast · current conditions Unknown";
  if (p.mode === "estimate" || !p.horizon || p.arrival > p.horizon ||
      p.legs.some((leg, i) => leg.windKn === null || leg.waveM === null ||
        leg.start !== (i ? p.legs[i - 1].end : p.departure)))
    return "Unknown · forecast coverage incomplete";
  return "Forecast expires " + new Date(Math.min(f.expires, p.horizon)).toISOString();
}

function decode(raw: string | null): Library {
  if (raw === null) return { version: 1, plans: [] };
  try {
    check(raw.length <= maxChars);
    const data: Library = JSON.parse(raw);
    check(data.version === 1 && bounded(data.plans, 0, 40));
    const ids = new Set<string>();
    function unique(id: string) {
      check(text(id, 64) && !ids.has(id));
      ids.add(id);
    }
    for (const plan of data.plans) {
      unique(plan.planId);
      check(text(plan.name, 80) && typeof plan.archived === "boolean" && bounded(plan.revisions, 1, 20));
      for (const revision of plan.revisions) {
        unique(revision.revisionId);
        check(time(revision.saved) && revision.saved >= revision.calculated);
        validatePassage(revision);
      }
    }
    return data;
  } catch { throw Error(invalid); }
}

type Change = { name: string; passage: Passage } | { planId: string; passage?: Passage };
type Exclusive = (work: () => Plan[]) => Promise<Plan[]>;
export function passageStore(storage: () => Pick<Storage, "getItem" | "setItem">,
    exclusive: Exclusive, now: () => number, id = () => crypto.randomUUID() as string) {
  let snapshot: string | null | undefined;
  function read() {
    try { return storage().getItem(libraryKey); }
    catch { throw Error("Browser storage denied. Saved passages unavailable."); }
  }
  function browse() {
    snapshot = undefined;
    const raw = read();
    const data = decode(raw);
    snapshot = raw;
    return data.plans;
  }
  async function change(action: Change) {
    const expected = snapshot;
    check(expected !== undefined, "Reload saved passages before making changes.");
    // Serialize the entire read/check/write across same-origin playback tabs.
    return exclusive(() => {
      check(read() === expected, "Saved passages changed in another tab. Reload the library before trying again.");
      const data = decode(expected);
      let plan: Plan;
      if ("name" in action) {
        check(text(action.name, 80), "Enter a passage name (1–80 characters).");
        check(data.plans.length < 40, "Library full. No record was removed.");
        plan = { name: action.name.trim(), planId: id(), archived: false, revisions: [] };
        data.plans.push(plan);
      } else {
        const existing = data.plans.find(p => p.planId === action.planId);
        check(existing && !existing.archived, "Passage unavailable or archived.");
        plan = existing;
      }
      if (action.passage) {
        check(plan.revisions.length < 20, "Revision limit reached. Save as a new passage.");
        validatePassage(action.passage);
        plan.revisions.push({ ...action.passage, revisionId: id(), saved: now() });
      } else plan.archived = true;
      const raw = JSON.stringify(data);
      check(raw.length <= maxChars, "Library size limit reached. Previous records retained.");
      const validated = decode(raw);
      try { storage().setItem(libraryKey, raw); }
      catch { throw Error("Save failed. Check browser storage permission and available space."); }
      check(read() === raw, "Storage change could not be verified. Reload the library.");
      snapshot = raw;
      return validated.plans;
    });
  }
  return { browse, change };
}

export function desktopStore(win: Window, now: () => number) {
  return passageStore(() => win.localStorage, work => {
    check(win.navigator.locks, "Safe browser locking unavailable. Open desktop playback on localhost.");
    return win.navigator.locks.request(libraryKey, work);
  }, now);
}
