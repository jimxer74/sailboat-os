import { bearingDeg, distanceM, turnDeg, type Place } from "../angle.js";
import { assessDepartures, encounter, type Conditions, type Criteria, type Screening } from "../weather-window/index.js";
import { atSpeed, progress, validPolar, withEngine, type Model } from "./performance.js";
import { CONFIGURATIONS, TRANSITIONS, within, type SailInput, type SailsSet, type Strategy } from "../sail-configurations.js";
import { discover, summarize, type SearchInput } from "./search.js";
export type { SearchInput } from "./search.js";

const minute = 60_000;
const horizon = 14 * 24 * 60;
const clock = (at: number) => Number.isSafeInteger(at) && at >= 0 && at <= 8.64e15;
const label = (id: string) => typeof id === "string" && !!id.trim() && id.length <= 100;
type Edge = { id: string; from: Place; to: Place; eligibility: "allowed" | "blocked" | "unknown" };
type Path = { id: string; edges: readonly string[] };
type Field = Omit<Screening["forecast"], "candidateId"> & { revision: string };

export interface Planning {
  now: number;
  departures: readonly number[];
  corridor: {
    kind: "fictional";
    revision: string;
    origin: Place;
    destination: Place;
    edges: readonly Edge[];
    paths: readonly Path[];
  };
  model: Model;
  criteria: Criteria;
  /** One received vintage. Each segmentId identifies a whole directed edge
   * in this exact corridor revision. Times are Unix ms on the minute grid. */
  forecast: Field | null;
  /** Each path is worked out once for each of them, with the speeds of its own sails and only the engine that it names. */
  sails?: SailInput;
}

type Experimental = Omit<Planning, "forecast" | "corridor"> & {
  corridor: Omit<Planning["corridor"], "kind"> & { kind: "checked-geography" };
  forecast: { kind: "experimental-point-estimate"; routeRevision: string; receivedAt: number;
    expiresAt: number; intervals: Conditions[]; routeEligible: false };
};
type Calculation = Planning | Experimental;

function validate({ now, departures, corridor: c, model, forecast: f, criteria }: Calculation, searching = false, actual = false) {
  const point = (p: Place) => p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
    Math.max(Math.abs(p[0]),Math.abs(p[1])) <= 1_000_000;
  if (!clock(now) || !departures.length || departures.length > 48 || c.kind !== (actual ? "checked-geography" : "fictional") ||
      (!searching && (!c.paths.length || c.paths.length > 4 || !c.edges.length)) || c.edges.length > 48 ||
      !point(c.origin) || !point(c.destination) || !distanceM(c.origin,c.destination) ||
      ![c.revision,model.revision,criteria.revision].every(label) || (f && f.intervals.length > (actual ? 48 * 120 : 256)))
    throw RangeError("Invalid fictional comparison or size");
  let previous = -1;
  for (const at of departures) {
    if (!clock(at) || at % minute || at <= previous || !clock(at + horizon * minute))
      throw RangeError("Expected increasing departure minutes");
    previous = at;
  }
  for (const edge of c.edges)
    if (!label(edge.id) || !point(edge.from) || !point(edge.to) || !distanceM(edge.from,edge.to))
      throw RangeError("Invalid edge");
  for (const path of c.paths)
    if (!label(path.id) || !path.edges.length || path.edges.length > 12 ||
        !path.edges.every(label) || new Set(path.edges).size !== path.edges.length)
      throw RangeError("Invalid path");
  if (new Set(c.edges.map(e => e.id)).size !== c.edges.length ||
      new Set(c.paths.map(p => p.id)).size !== c.paths.length) throw RangeError("Ambiguous geometry");
  const mode = model.propulsion;
  if (mode?.kind !== "sail-only" && !(mode?.kind === "motor-fallback" &&
      Number.isFinite(mode.motorKn) && mode.motorKn >= 2 && mode.motorKn <= 10))
    throw RangeError("Explicit sail-only or conditional motor speed required");
}

function unavailable(f: Field | null, revision: string, now: number) {
  if (!f) return "forecast-missing";
  if (f.kind !== "simulated-forecast" || f.routeRevision !== revision ||
      ![f.revision,f.model,f.source].every(label)) return "forecast-mismatch";
  if (![f.issuedAt,f.receivedAt,f.expiresAt].every(clock) || f.issuedAt > f.receivedAt ||
      f.receivedAt >= f.expiresAt) return "invalid-vintage";
  if (now < f.receivedAt) return "forecast-future";
  if (now >= f.expiresAt) return "forecast-expired";
  for (const r of f.intervals)
    if (!label(r.segmentId) || !clock(r.from) || !clock(r.until) || r.from >= r.until ||
        r.from % minute || r.until % minute) return "invalid-interval";
  return null;
}

/** Assisted is under sail and under engine at once. Steadied is under engine with a sail up that is not counted on for speed. */
type Track = Omit<Exclude<ReturnType<typeof progress>, string>,"propulsion"> & { propulsion: "sail" | "motor" | "assisted" | "steadied"; sailOnlyKn?: number };
type Encounter = ReturnType<typeof assessDepartures>["samples"][number]["encounters"][number];

// Adapt a single uniform encounter to WINDOW-01. For a stalled calculation
// inspect just the first covered minute for known breaches, never add it to travel.
function inspect(p: Calculation, id: string, row: Conditions, at: number, minutes: number, track?: Track) {
  const segment = { id: row.segmentId, durationMinutes: minutes, headingDeg: track?.headingDeg ?? null,
    assumedSpeedKn: track?.stwKn ?? null, propulsion: track?.propulsion === "motor" || track?.propulsion === "steadied" ? "motor" as const : "sail" as const };
  if (p.forecast?.kind === "experimental-point-estimate")
    return encounter(segment, p.criteria, at, at + minutes * minute, row);
  const result = assessDepartures({
    candidate: { id, routeRevision: p.corridor.revision, assumptionsRevision: p.model.revision, segments: [segment] },
    forecast: { ...p.forecast!, candidateId: id, intervals: [row] },
    departures: [at], criteria: p.criteria,
  }, p.now);
  return result.samples[0]!.encounters[0]!;
}

type Step = Encounter & Track & {
  courseDeg: number; distanceNm: number; start: Place; end: Place;
  windFromDeg: number | null; waveFromDeg: number | null;
  sails?: SailsSet;
};
/** `at` is when the change begins. */
type Handling = Strategy & { at: number | null };

function evaluate(p: Calculation, path: Path, departure: number, issue: string | null, handling?: Handling) {
  const { corridor, forecast } = p;
  const steps: Step[] = [];
  const limits = new Set<string>();
  const unknown = new Set<string>();
  const base = { pathId: path.id, departure, waitingH: departure < p.now ? null : (departure - p.now) / 3_600_000, steps, ...(handling ? { strategy: handling.id } : {}) };
  const stop = (reason: string, edgeId?: string, at?: number) => ({
    ...base, estimate: null, failure: { reason, edgeId, at }, limits: [...limits], unknown: [...unknown,reason],
  });
  const edges: Edge[] = [];
  let point = corridor.origin;
  for (const id of path.edges) {
    const edge = corridor.edges.find(e => e.id === id);
    if (!edge || edge.eligibility !== "allowed") return stop(edge?.eligibility === "blocked" ? "blocked" : "unqualified", id);
    if (distanceM(point,edge.from)) return stop("disconnected",id);
    edges.push(edge);
    point = edge.to;
  }
  if (distanceM(point,corridor.destination)) return stop("wrong-destination");
  if (departure < p.now) return stop("departure-past");
  if (issue || !forecast) return stop(issue ?? "forecast-missing");

  let at = departure, distanceNm = 0, motorMinutes = 0, bothMinutes = 0;
  for (const edge of edges) {
    const rows = forecast.intervals.filter(r => r.segmentId === edge.id);
    const courseDeg = bearingDeg(edge.from,edge.to);
    let remaining = distanceM(edge.from,edge.to) / 1852;
    distanceNm += remaining;
    let start = edge.from;
    // Adapt voyage-planner.ts evaluateLeg: advance time by distance/SOG.
    // Uniform edge fields allow exact splits at changes instead of four samples.
    while (remaining > 0) {
      if (steps.length >= 24) return stop("encounter-bound",edge.id,at);
      const matches = rows.filter(r => r.from <= at && at < r.until);
      if (matches.length !== 1) return stop(matches.length ? "forecast-overlap" : "forecast-gap",edge.id,at);
      const row = matches[0]!;
      const change = handling && handling.at !== null ? TRANSITIONS.find(t => t.from === handling.from && t.to === handling.to)! : null;
      const done = change ? handling!.at! + change.minutes * minute : Infinity;
      const changing = !!change && at >= handling!.at! && at < done;
      const set = handling && (at >= done ? handling.to! : handling.from);
      const model = set ? { ...p.model, polar: CONFIGURATIONS[set].polar, propulsion: { kind: "sail-only" as const } } : p.model;
      const until = Math.min(...(change ? [handling!.at!,done].filter(t => t > at) : []), row.until, ...rows.filter(r => r.from > at).map(r => r.from));
      const motoring = handling?.motorKn === undefined ? null : atSpeed(courseDeg,model.current,handling.motorKn);
      const alone = motoring === null ? progress(courseDeg,row,model) : typeof motoring === "string" ? motoring :
        { ...motoring, propulsion: set === "down" ? "motor" as const : "steadied" as const };
      const track: Track | string = handling?.assist ? withEngine(courseDeg,alone as ReturnType<typeof progress>,model,handling.assist) : alone;
      // Before the speeds: outside their own range the sails have none, whatever the table could give.
      const range = changing ? change!.envelope : set ? CONFIGURATIONS[set].envelope : null;
      const course = typeof track === "string" ? courseDeg : track.headingDeg;
      if (range && row.windKn !== null && row.windFromDeg !== null && !within(range,row.windKn,Math.abs(turnDeg(course,row.windFromDeg)))) {
        const observed = inspect(p,path.id,row,at,1);
        observed.limits.forEach(l => limits.add(l));
        return stop("outside-sails",edge.id,at);
      }
      if (typeof track === "string") {
        const observed = inspect(p,path.id,row,at,1);
        observed.limits.forEach(l => limits.add(l));
        observed.unknown.forEach(u => unknown.add(u));
        return stop(track,edge.id,at);
      }
      const sails = set ? { sails: { set, to: changing ? handling!.to : null } } : {};
      if (changing) {
        // As in v0.1 no way is counted while the crew is at it. Only her heading is that of the sails she had.
        const minutes = (until - at) / minute;
        const encounter = inspect(p,path.id,row,at,minutes,track);
        encounter.limits.forEach(l => limits.add(l));
        encounter.unknown.forEach(u => unknown.add(u));
        steps.push({ ...encounter, ...track, stwKn: 0, sogKn: 0, courseDeg, distanceNm: 0, start, end: start,
          windFromDeg: row.windFromDeg, waveFromDeg: encounter.waveAngleDeg === null ? null : row.waveFromDeg, ...sails });
        at = encounter.until;
        continue;
      }
      const needed = Math.ceil(remaining * 60 / track.sogKn);
      const minutes = Math.min(needed,(until - at) / minute);
      if ((at - departure) / minute + minutes > horizon) return stop("duration-bound",edge.id,at);
      const encounter = inspect(p,path.id,row,at,minutes,track);
      encounter.limits.forEach(l => limits.add(l));
      encounter.unknown.forEach(u => unknown.add(u));
      const miles = minutes === needed ? remaining : track.sogKn * minutes / 60;
      const end: Place = minutes === needed ? edge.to : [
        start[0] + (edge.to[0] - start[0]) * miles / remaining,
        start[1] + (edge.to[1] - start[1]) * miles / remaining,
      ];
      steps.push({ ...encounter, ...track, courseDeg, distanceNm: miles, start, end,
        windFromDeg: row.windFromDeg, waveFromDeg: encounter.waveAngleDeg === null ? null : row.waveFromDeg, ...sails });
      if (track.propulsion === "motor") motorMinutes += minutes;
      if (track.propulsion === "assisted" || track.propulsion === "steadied") bothMinutes += minutes;
      at = encounter.until;
      start = end;
      remaining -= miles;
    }
  }
  const durationMinutes = (at - departure) / minute;
  return { ...base, failure: null, limits: [...limits], unknown: [...unknown],
    estimate: { distanceNm, arrival: at, durationH: durationMinutes / 60,
      // With the engine beside the sails an hour is in both.
      engineH: (motorMinutes + bothMinutes) / 60, sailH: (durationMinutes - motorMinutes) / 60 } };
}

/** First without a change. Only when that leaves the range of the sails is it worked out again, with the change done by then. */
function evaluateSails(p: Calculation, path: Path, departure: number, issue: string | null, asked: Strategy) {
  const plain = evaluate(p,path,departure,issue,{ ...asked, at: null });
  const waves = plain.steps[0]?.waveM;
  // Whether there are any decides what is set, so without knowing it nothing can be said of this way.
  if (asked.inWaves && waves === null) return { ...plain, estimate: null, failure: { reason: "waves-unknown", edgeId: undefined, at: undefined }, unknown: [...new Set([...plain.unknown,"waves-unknown"])] };
  const strategy = asked.inWaves && waves ? { ...asked, from: asked.inWaves } : asked;
  const first = strategy === asked ? plain : evaluate(p,path,departure,issue,{ ...strategy, at: null });
  const fail = (reason: string) => ({ ...first, estimate: null, failure: { reason, edgeId: undefined, at: undefined } , unknown: [...new Set([...first.unknown,reason])] });
  const aboard = (items: readonly string[]) => items.every(item => (p.sails!.equipment as readonly string[]).includes(item));
  if (![strategy.from,...(strategy.to ? [strategy.to] : [])].every(id => CONFIGURATIONS[id] && aboard(CONFIGURATIONS[id].equipment))) return fail("sails-not-aboard");
  const { failure } = first;
  if (!strategy.to || failure?.reason !== "outside-sails" || failure.at === undefined) return first;
  const change = TRANSITIONS.find(t => t.from === strategy.from && t.to === strategy.to && aboard(t.equipment));
  if (!change) return fail("unsupported-change");
  const at = failure.at - change.minutes * minute;
  if (at >= departure) return evaluate(p,path,departure,issue,{ ...strategy, at });
  // Time is not what is missing when the other sails have no speeds there either.
  const other = evaluate(p,path,departure,issue,{ ...strategy, from: strategy.to, to: null, at: null });
  return other.failure?.reason === "outside-sails" && other.failure.at === failure.at ? first : fail("no-time-to-change");
}

/** Only the experimental adapter supplies these bounded point estimates. No
 * simulated vintage, operational eligibility or synthetic issuance is created. */
export function estimatePaths(p: Experimental) {
  validate(p, false, true);
  const f = p.forecast;
  const bounded = (x: number | null, max: number) => x !== null && Number.isFinite(x) && x >= 0 && x <= max;
  if (p.model.current?.speedKn !== 0 || p.model.current.towardDeg !== 0 || f.expiresAt !== f.receivedAt + 6*3600000 ||
      f.kind !== "experimental-point-estimate" || f.routeEligible !== false ||
      f.routeRevision !== p.corridor.revision || !clock(f.receivedAt) || !clock(f.expiresAt) ||
      p.now < f.receivedAt || p.now >= f.expiresAt || !p.sails?.strategies.length || p.sails.strategies.length > 3 ||
      f.intervals.some(r => !clock(r.from) || !clock(r.until) || r.from % 3600000 || r.until - r.from !== 3600000 ||
        r.gustKn !== null || r.periodS !== null || !bounded(r.windKn,200) || !bounded(r.windFromDeg,360) || r.windFromDeg === 360 ||
        !bounded(r.waveM,40) || !bounded(r.waveFromDeg,360) || r.waveFromDeg === 360)) throw RangeError("Invalid experimental field");
  return p.departures.flatMap(at => p.corridor.paths.flatMap(path =>
    p.sails!.strategies.map(strategy => evaluateSails(p, path, at, null, strategy))));
}

/** Conditional fictional samples only. No ranking or operational ETA. */
export function comparePaths(p: Planning) {
  validate(p);
  return compare(p);
}

function compare(p: Planning) {
  const issue = unavailable(p.forecast,p.corridor.revision,p.now);
  const model = p.model.polar && validPolar(p.model.polar) ? p.model : { ...p.model, polar: null };
  const f = p.forecast;
  const vintage = issue || !f ? null : {
    kind: f.kind, revision: f.revision, model: f.model, source: f.source,
    issuedAt: f.issuedAt, receivedAt: f.receivedAt, expiresAt: f.expiresAt,
  };
  return {
    asOf: p.now, routeRevision: p.corridor.revision, model, criteria: p.criteria,
    vintage, forecastIssue: issue,
    unassessed: ["Real land, depth and clearance", p.sails ? "Tacks, gybes and delays" : "Manoeuvres and delays", "Comfort and motion", "Daylight and traffic"],
    samples: p.departures.flatMap(at => p.corridor.paths.flatMap(path => p.sails ? p.sails.strategies.map(strategy => evaluateSails({ ...p, model },path,at,issue,strategy)) : [evaluate({ ...p, model },path,at,issue)])),
  };
}

/** Search fictional edges, then use the same timed comparison as supplied paths.
 * Identify a choice by routeRevision, pathId and departure, independent of weather. */
export function searchPaths(input: SearchInput, extensionBudget?: number) {
  const corridor = { ...input.corridor, paths: [] };
  validate({ ...input, corridor },true);
  const search = discover(corridor,extensionBudget);
  const result = compare({ ...input, corridor: { ...corridor, paths: search.paths } });
  const status = search.truncated.length ? "partial" as const :
    search.paths.length ? "connected" as const : "no-eligible-path" as const;
  const byDeparture = input.departures.map(departure => ({
    departure, ...summarize(result.samples.filter(s => s.departure === departure)),
  }));
  return { ...result, search: { ...search, status }, byDeparture };
}
