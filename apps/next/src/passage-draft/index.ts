import type { Evidence } from "../evidence.js";
import type { ResourceRules } from "../resources.js";
import { candidates, frameFor, ionian, orderedRoute, type Frame, type Position } from "../passage-geography/index.js";
import { comparePaths } from "../passage-planning/index.js";
import { area } from "../passage-geography/coast.js";
import { HELPED, MOTORING, PASSAGE, REEFING, type SailInput } from "../sail-configurations.js";
import { projectStudy } from "../passage-geography/projection.js";
import { example } from "../passage-planning/example.js";
import type { Model } from "../passage-planning/performance.js";
export { studyOverlay, type StudyProjection } from "../passage-geography/projection.js";
export { area } from "../passage-geography/coast.js";

type Entry = NonNullable<Evidence["geographicStudy"]>;
export type PracticeKind = "changing" | "building" | "light" | "swell" | "chop" | "whole";
/** Only these have sails in the calculation. */
const SAILS: Partial<Record<PracticeKind, SailInput>> = { building: REEFING, light: HELPED, swell: MOTORING, whole: PASSAGE };
const sailsOf = (weather?: PracticeKind) => { const sails = weather && SAILS[weather]; return sails ? { sails } : {}; };
export type Draft = {
  basis: { kind: "entered" } | { kind: "synthetic-practice"; start: number; /** Left out for the weather that turns once. */ weather?: PracticeKind };
  origin: Position;
  destination: Position;
  marginM: number;
  departures: readonly number[];
  criteria: Omit<Entry["criteria"],"revision">;
  current: Model["current"];
  propulsion: Model["propulsion"];
};

const hour = 3600000;
const bounded = (n: number,max: number) => Number.isFinite(n) && n >= 0 && n <= max;
const minute = (n: number) => bounded(n,8.64e15 - 14*24*hour) && n % 60000 === 0;

export function practiceCoverage(start: number) {
  if (!minute(start)) throw RangeError("Expected a simulation start on a UTC minute");
  return { area, start, turn: start+12*hour, until: start+48*hour,
    supplies: { expiresAt: start+48*hour, water: { usualLPerDay: 48, higherLPerDay: 72 },
      fuel: { engineHours: "modeled-motoring-only" as const, engineOffLPerDay: 0 } } };
}

export function practiceDraft(start: number): Draft {
  const { turn } = practiceCoverage(start);
  const { criteria: { revision, ...criteria }, model: { current, propulsion } } = example();
  return { basis: { kind: "synthetic-practice", start }, origin: [20.075,39.2],
    destination: [20.285,39.2], marginM: 150, departures: [start+2*hour,turn],
    criteria, current, propulsion };
}

export function enteredDraft(evidence: Evidence): Draft | null {
  const plan = evidence.geographicStudy;
  if (!plan || plan.enteredAt > evidence.now) return null;
  const { geography: { origin,destination,marginM }, departures, criteria: { revision,...criteria },
    model: { current,propulsion } } = plan;
  return structuredClone({ basis: { kind: "entered" as const }, origin,destination,marginM,
    departures,criteria,current,propulsion });
}

// Fixed-width, exact numeric keys, independent of property order and locale.
// Edited keys exceed the 40-character import limit and fit the engine's 100.
function key(values: number[]) {
  const bytes = new Uint8Array(values.length*8);
  const view = new DataView(bytes.buffer);
  values.forEach((v,i) => view.setFloat64(i*8,v || 0));
  return "draft-"+btoa(String.fromCharCode(...bytes));
}

function settings(d: Draft) {
  const { current:c, propulsion:p, criteria:w, departures } = d;
  if (!Array.isArray(departures) || !departures.length || departures.length > 48 ||
      !Array.from(departures).every((at,i) => minute(at) && (!i || at > departures[i-1]!)))
    throw RangeError("Expected 1–48 increasing UTC departure minutes");
  if (c !== null && (!bounded(c.speedKn,20) || !bounded(c.towardDeg,360) || c.towardDeg === 360))
    throw RangeError("Invalid fictional current");
  if (!(p.kind === "sail-only" && !("motorKn" in p) ||
        p.kind === "motor-fallback" && bounded(p.motorKn,10) && p.motorKn >= 2))
    throw RangeError("Invalid propulsion");
  if (!bounded(w.preferredWindMinKn,w.preferredWindMaxKn) || !bounded(w.preferredWindMaxKn,200) ||
      !bounded(w.preferredAngleMinDeg,w.preferredAngleMaxDeg) || !bounded(w.preferredAngleMaxDeg,180) ||
      !bounded(w.maxGustKn,250) || !bounded(w.maxWaveM,40) || !bounded(w.minPeriodS,60) || w.minPeriodS < .1)
    throw RangeError("Invalid crew limits or preferences");
  return {
    model: key([c?.speedKn ?? -1,c?.towardDeg ?? -1,p.kind === "sail-only" ? -1 : p.motorKn,d.basis.kind === "synthetic-practice" && d.basis.weather ? { changing: 2, building: 6, light: 4, swell: 5, chop: 7, whole: 8 }[d.basis.weather] : 1]),
    criteria: key([w.preferredWindMinKn,w.preferredWindMaxKn,w.preferredAngleMinDeg,
      w.preferredAngleMaxDeg,w.maxGustKn,w.maxWaveM,w.minPeriodS]),
  };
}

/** Made up so that the departures differ: calm, then building to more than the crew's limits, and easing again. */
const CHANGING = ([
  [0,4,7,20,10,.4,6], [4,8,11,300,14,.8,6], [8,12,15,290,18,1.3,6], [12,16,18,280,19,1.7,7],
  [16,25,25,280,32,2.6,7], [25,33,17,310,19,1.8,7], [33,48,11,330,14,1.1,6],
] as const).map(([from,until,windKn,windFromDeg,gustKn,waveM,periodS]) => ({ from,until,windKn,windFromDeg,gustKn,waveM,periodS }));
/** More wind soon after the first departures, then steady, and less the next day. */
const BUILDING: typeof CHANGING = ([
  [0,.75,11,285,14,.8,6], [.75,17,20,285,24,1.5,6], [17,48,12,300,15,1,6],
] as const).map(([from,until,windKn,windFromDeg,gustKn,waveM,periodS]) => ({ from,until,windKn,windFromDeg,gustKn,waveM,periodS })) as unknown as typeof CHANGING;
/** Too little wind to sail well, enough of it two hours later, and again too little in the night. It is before or near the
 * beam on both legs, where more speed also gives the sails more wind. From behind it would take it from them. */
const LIGHT: typeof CHANGING = ([
  [0,2,4,180,6,.3,6], [2,14,10,180,13,.6,6], [14,26,4,180,6,.3,6], [26,48,10,180,13,.6,6],
] as const).map(([from,until,windKn,windFromDeg,gustKn,waveM,periodS]) => ({ from,until,windKn,windFromDeg,gustKn,waveM,periodS })) as unknown as typeof CHANGING;
/** Hardly any wind, over swell from the side, then over flat water, and then over less of it. */
const SWELL: typeof CHANGING = ([
  [0,14,2,180,3,1,8], [14,26,1,180,2,0,8], [26,48,2,180,3,.5,8],
] as const).map(([from,until,windKn,windFromDeg,gustKn,waveM,periodS]) => ({ from,until,windKn,windFromDeg,gustKn,waveM,periodS })) as unknown as typeof CHANGING;
/** A steady wind from the side. Short waves from ahead come for an hour, and later for two half hours, and a long swell
 * from behind is there the rest of the time. In the later one both are a little lower. */
const CHOP: typeof CHANGING = ([
  [0,1,10,180,13,1.2,5.8], [1,4,10,180,13,1.2,9],
  [4,4.5,10,180,13,1,5.8], [4.5,5.25,10,180,13,1,9], [5.25,5.75,10,180,13,1,5.8], [5.75,6.5,10,180,13,1,9], [6.5,48,10,180,13,1.2,9],
] as const).map(([from,until,windKn,windFromDeg,gustKn,waveM,periodS]) => ({ from,until,windKn,windFromDeg,gustKn,waveM,periodS })) as unknown as typeof CHANGING;
/** A day and a night before a front. A fresh wind from the south soon after the first departures, with short waves, then
 * less of it as it turns to the southwest, and a gale the next morning. The waves are 20° behind the wind as it turns. */
const WHOLE: typeof CHANGING = ([
  [0,1,13,170,17,1.2,5.8], [1,5,20,175,23,1.5,5.8], [5,9,16,190,20,1.4,6.2], [9,14,14,210,18,1.1,6.5], [14,23,10,235,13,.7,7], [23,48,27,300,36,2.6,7],
] as const).map(([from,until,windKn,windFromDeg,gustKn,waveM,periodS]) => ({ from,until,windKn,windFromDeg,gustKn,waveM,periodS })) as unknown as typeof CHANGING;
/** Fictional like the others, and for more wind, because that weather has more. */
const WIDER: NonNullable<Model["polar"]> = { winds: [4,8,12,20,30], rows: [
  { angle: 45, speeds: [2,4,6,6.5,6] }, { angle: 90, speeds: [2.5,4,6,7.5,7.5] }, { angle: 180, speeds: [1.5,3,5,7,7.5] } ] };
const polarOf = (weather?: PracticeKind) => weather === "changing" ? WIDER : example().model.polar!;
export const practiceRevision = (start: number, weather?: PracticeKind) => ({ changing: "practice-2-", building: "practice-6-", light: "practice-4-", swell: "practice-5-", chop: "practice-7-", whole: "practice-8-", once: "practice-1-" })[weather ?? "once"]+start;
/** East of this it is sheltered, and wind, gusts and waves are this part of those in the open. */
export const SHELTER = { eastOfDeg: 20.18, part: .6 };
/** South of this the weather that turns once has more gusts and waves. */
export const ROUGHER_SOUTH_OF = 39.19;
/** Where the made up weather has its two lines. Away from the practice box they go through the middle of the route. */
const linesOf = (frame: Frame) => frame === ionian ? { eastOfDeg: SHELTER.eastOfDeg, southOfDeg: ROUGHER_SOUTH_OF } : { eastOfDeg: frame.centre[0], southOfDeg: frame.centre[1] };
export const changingWeather = (start: number, lonDeg: number, weather: PracticeKind, eastOfDeg = SHELTER.eastOfDeg) => {
  const part = weather === "changing" && lonDeg > eastOfDeg ? SHELTER.part : 1;
  return ({ changing: CHANGING, building: BUILDING, light: LIGHT, swell: SWELL, chop: CHOP, whole: WHOLE })[weather].map(step => ({ ...step, from: start+step.from*hour, until: start+step.until*hour, waveFromDeg: weather === "whole" ? step.windFromDeg-20 : weather === "chop" ? (step.periodS < 6 ? 90 : 270) : step.windFromDeg,
    windKn: Math.round(step.windKn*part), gustKn: Math.round(step.gustKn*part), waveM: Math.round(step.waveM*part*10)/10 }));
};

/** The weather of the practice field at one place and time. Null outside the time it was made for. */
export function practiceWeather(start: number, at: number, latDeg: number, southOfDeg = ROUGHER_SOUTH_OF) {
  const { turn,until } = practiceCoverage(start);
  if (!(at >= start && at < until)) return null;
  const south = latDeg < southOfDeg;
  return { windKn: 10, gustKn: south ? 23 : 15, waveM: south ? 1.5 : 1, waveFromDeg: 90, periodS: 7,
    windFromDeg: at < turn ? 0 : 90, until: at < turn ? turn : until };
}

/** The boat's fictional speeds, without an engine. */
export const practiceSailing = (start: number): Model => ({ revision: "practice-sailing-1",
  polar: example().model.polar, current: practiceDraft(start).current, propulsion: { kind: "sail-only" } });

function practiceField(routeRevision: string, edges: ReturnType<typeof candidates>, start: number, weather: PracticeKind | undefined, frame: Frame): Entry["forecasts"][number] {
  const { turn,until } = practiceCoverage(start);
  const { eastOfDeg,southOfDeg } = linesOf(frame);
  return { kind: "simulated-forecast", source: "synthetic", model: "Practice 1 · whole edge",
    revision: practiceRevision(start,weather), routeRevision,
    issuedAt: start, receivedAt: start, expiresAt: until,
    intervals: edges.flatMap(({id,from,to}) => {
      if (weather) return changingWeather(start,(from[0]+to[0])/2,weather,eastOfDeg).map(step => ({ segmentId: id, ...step }));
      return [start,turn].map(at => ({ segmentId: id, from: at, ...practiceWeather(start,at,Math.min(from[1],to[1]),southOfDeg)! }));
    }) };
}

// Rebuild against the current simulation snapshot. Never install this in Run.
function hypothetical(evidence: Evidence, d: Draft): NonNullable<Evidence["geographicStudy"]> {
  const edits = settings(d);
  const { origin,destination,marginM,departures,criteria,current,propulsion,basis } = d;
  if (!Array.isArray(origin) || !Array.isArray(destination) || origin.length !== 2 || destination.length !== 2)
    throw RangeError("Expected longitude, latitude pairs");
  const coordinates = [...origin,...destination,marginM];
  const entry = evidence.geographicStudy;
  if (basis.kind === "entered") {
    const initial = enteredDraft(evidence);
    if (!initial || !entry) throw RangeError("No entered study");
    const original = settings(initial);
    const g = entry.geography;
    const base = [...g.origin,...g.destination,g.marginM];
    const changed = coordinates.some((v,i) => v !== base[i]);
    return { ...entry, departures: [...departures],
      geography: { ...g,origin,destination,marginM,revision: changed ? key(coordinates) : g.revision },
      forecasts: changed ? [] : entry.forecasts,
      criteria: { ...criteria, revision: edits.criteria === original.criteria ? entry.criteria.revision : edits.criteria },
      model: { ...entry.model,current,propulsion,
        revision: edits.model === original.model ? entry.model.revision : edits.model } };
  }
  if (basis.kind !== "synthetic-practice") throw RangeError("Unsupported weather basis");
  const { start,weather } = basis;
  const { supplies } = practiceCoverage(start);
  const frame = frameFor([origin,destination]);
  if (!frame) throw RangeError("Outside supported waters, or too far apart");
  // A scenario file may only have the bundled box. What is drawn here goes as far as the coastline does.
  const geography: Entry["geography"] = { origin,destination,marginM, bounds: frame.area, dataset: frame.dataset as Entry["geography"]["dataset"],
    crs: "OGC:CRS84", revision: key([...coordinates,start]) };
  const polar = polarOf(weather);
  return { enteredAt: start, geography, weatherBasis: "synthetic-whole-edge", supplies,
    ...sailsOf(weather),
    departures: [...departures], forecasts: [practiceField(geography.revision,candidates(geography),start,weather,frame)],
    criteria: { ...criteria,revision: edits.criteria },
    model: { current,propulsion,revision: edits.model,
      polar: { winds: [...polar.winds], rows: polar.rows.map(r => ({ angle:r.angle,speeds:[...r.speeds] })) } } };
}

/** One per Plan workspace. Cancel on reset, incomplete input or scenario change.
 * A superseded call rejects with AbortError. No draft choice is persisted. */
export function draftSession() {
  let pending: AbortController | undefined;
  const cancel = () => pending?.abort();
  return { cancel, async calculate(evidence: Evidence, rules: ResourceRules, draft: Draft) {
    cancel();
    const { signal } = pending = new AbortController();
    const geographicStudy = hypothetical(evidence,draft);
    const result = await projectStudy({ ...evidence,geographicStudy },rules,{ signal });
    signal.throwIfAborted();
    return result;
  } };
}

/** Points supply both endpoints. Omit timing to calculate geometry without weather. */
export function waypointSession() {
  let pending: AbortController | undefined;
  const cancel = () => pending?.abort();
  return { cancel, async calculate(points: readonly Position[], marginM: number,
      timing?: { now:number; draft:Draft }) {
    cancel();
    const { signal } = pending = new AbortController();
    const practice = timing?.draft.basis.kind === "synthetic-practice" ? structuredClone(timing) : null;
    const geometry = await orderedRoute(points,marginM,{ signal });
    signal.throwIfAborted();
    const { route } = geometry;
    if (!route) return { geometry,comparison:null,reason:"no-route" };
    if (!practice || practice.draft.basis.kind !== "synthetic-practice")
      return { geometry,comparison:null,reason:"geometry-only" };
    if (route.edges.length > 12) return { geometry,comparison:null,reason:"edge-bound" };
    const { now,draft } = practice;
    const { start,weather } = practice.draft.basis;
    const revisions = settings(draft);
    if (now < start) return { geometry,comparison:null,reason:"practice-not-started" };
    // Occurrence IDs distinguish repeated traversals of a directed edge.
    const identity = JSON.stringify([geometry.revision,route.edges.map(e => e.id),start,...(weather ? [weather] : [])]);
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(identity));
    signal.throwIfAborted();
    const revision = "ordered-"+Array.from(new Uint8Array(digest),n => n.toString(16).padStart(2,"0")).join("");
    const edges = route.edges.map((edge,i) => ({ ...edge,id:String(i) }));
    const forecast = practiceField(revision,edges,start,weather,geometry.frame!);
    const { project } = geometry.frame!;
    const comparison = comparePaths({ now,...sailsOf(weather),departures:draft.departures,
      criteria:{ ...draft.criteria,revision:revisions.criteria },
      model:{ revision:revisions.model,polar:polarOf(weather),current:draft.current,propulsion:draft.propulsion },
      forecast,
      corridor:{ kind:"fictional", revision, origin:project(edges[0]!.from),destination:project(edges.at(-1)!.to),
        edges:edges.map(e => ({ ...e,from:project(e.from),to:project(e.to) })),
        paths:[{ id:"ordered",edges:edges.map(e => e.id) }] } });
    return { geometry,comparison,edges,field:comparison.forecastIssue ? [] : forecast.intervals,reason:null };
  } };
}
