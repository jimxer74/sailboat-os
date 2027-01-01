/**
 * Calculated routes on a real coastline, in the form that Compare and Inspect show.
 *
 * passage-geography works them out, and that takes a moment. A result is used only for the evidence it was made from:
 * anything newer cancels it. Nothing is worked out again here.
 */
import type { Place } from "./angle.js";
import type { Evidence } from "./evidence.js";
import { area, geographic, loadCoast, project, type Bounds, type Position } from "./passage-geography/coast.js";
export { area, geographic, project } from "./passage-geography/coast.js";
import { projectStudy, studyOverlay, type StudyProjection } from "./passage-geography/projection.js";
import type { TimingView } from "./passage-timing/index.js";
import type { ResourceRules } from "./resources.js";
import type { Routes } from "./routes.js";

export type Land = readonly (readonly Place[])[];
/** Everything the chart draws. Places are metres east and north, as the routes were worked out. */
export type ChartRoute = {
  land: Land;
  /** The coastline is known only inside this box. */
  known: Place[];
  route: Place[];
  /** The one it is compared with, when there is one. */
  other: Place[] | null;
  steps: { from: number; until: number; start: Place; end: Place; headingDeg: number; windFromDeg: number | null; waveM: number | null; waveFromDeg: number | null; propulsion: "sail" | "motor" }[];
  /** The made up weather of the stretches open to her, each in its middle and only for its own time. */
  field: SeaAt[];
};
export type SeaAt = { from: number; until: number; place: Position; windKn: number | null; gustKn: number | null; windFromDeg: number | null; waveM: number | null; waveFromDeg: number | null; periodS: number | null };
export type StudyRoutes = Routes & { study: StudyProjection; land: Land | null };

const NM = 1852;
type Path = StudyProjection["samples"][number]["path"];
const placesOf = (path: Path): Place[] => [project(path[0]!.from), ...path.map(({ to }) => project(to))];

/** The coastline by itself, to choose places on. Null when it cannot be checked. */
export const readLand = (): Promise<Land | null> => loadCoast().catch(() => null);
export const boxOf = ([west, south, east, north]: Bounds): Place[] => ([[west, south], [west, north], [east, north], [east, south]] as const).map(project);

const SIDES = ["Northern", "Northeastern", "Eastern", "Southeastern", "Southern", "Southwestern", "Western", "Northwestern"];
/** By the side of the straight line that it passes on, because the stretches have no names of their own, and how far from it. */
function nameOf(path: Path): { name: string; off: string } {
  if (path.length === 1) return { name: "Direct", off: "" };
  const places = placesOf(path);
  const [start, via, end] = [places[0]!, places[1]!, places.at(-1)!];
  const [east, north] = [via[0] - (start[0] + end[0]) / 2, via[1] - (start[1] + end[1]) / 2];
  const side = (Math.round((Math.atan2(east, north) * 4) / Math.PI) + 8) % 8;
  return { name: `${SIDES[side]} route`, off: `, ${(Math.hypot(east, north) / NM).toFixed(1)} NM off` };
}
/** How far off is said only where two would have the same name. */
export function namesOf(samples: StudyProjection["samples"]): Record<string, string> {
  const names = new Map(samples.map(({ pathId, path }) => [pathId, nameOf(path)]));
  const all = [...names.values()].map(({ name }) => name);
  return Object.fromEntries([...names].map(([id, { name, off }]) => [id, all.indexOf(name) === all.lastIndexOf(name) ? name : name + off]));
}

/** Why there is no route at all. Not known is never said to be blocked. */
function troubleOf({ coverage, endpoints }: StudyProjection): string | null {
  if (coverage.issue === "unverified-asset") return "The coastline could not be checked, so no route is worked out";
  if (coverage.issue === "unsupported-dataset") return "These routes are for a coastline that is not here";
  for (const [name, state] of [["start", endpoints.origin], ["destination", endpoints.destination]] as const) {
    if (state === "blocked") return `The ${name} is on land or too close to it`;
    if (state === "unknown") return `The ${name} is too near the edge of the known coastline`;
  }
  return null;
}

function notesOf({ edges, geography, coverage }: StudyProjection): string[] {
  const count = (state: string) => edges.filter(({ eligibility }) => eligibility === state).length;
  return [
    `Ways round a real coastline, at least ${geography.marginM} m from it, with the time each one takes at simulated speeds in simulated weather. None is recommended.`,
    "Each is named by how far it passes from the straight line, and on which side.",
    ...(count("blocked") ? [`${count("blocked")} of ${edges.length} stretches cross land or pass too close to it${edges[0]!.eligibility === "blocked" ? ", the straight line among them" : ""}.`] : []),
    ...(count("unknown") ? [`${count("unknown")} of ${edges.length} stretches could not be checked against the coastline, and are not used.`] : []),
    coverage.credit,
  ];
}

export const studyRoutesOf = (study: StudyProjection, land: Land | null): StudyRoutes => ({ ...study, study, land, names: namesOf(study.samples), trouble: troubleOf(study), unassessed: study.unassessed.map((text) => text.replace(/^Real land, d/, "D")), notes: notesOf(study) });

type Entry = { key: string; state: "working" | "ready" | "failed"; routes: StudyRoutes | null; request: AbortController };

/** `done` is called when a result that is still wanted has come. */
export function rememberStudy(done: () => void, work: (...given: [...Parameters<typeof projectStudy>, unknown]) => ReturnType<typeof projectStudy> = projectStudy) {
  let last: Entry | null = null;
  return {
    /** Null when there is no study. While it is worked out, `routes` are the earlier ones, for their names only. */
    read(evidence: Evidence, rules: ResourceRules, input: unknown = evidence.geographicStudy): Pick<Entry, "state" | "routes"> | null {
      if (!input) return null;
      const key = JSON.stringify([evidence.now, input, evidence.resources.water, evidence.resources.fuel, rules]);
      if (last?.key === key) return last;
      last?.request.abort();
      const entry: Entry = { key, state: "working", routes: last?.routes ?? null, request: new AbortController() };
      last = entry;
      Promise.all([work(evidence, rules, { signal: entry.request.signal }, input), loadCoast()]).then(
        ([study, land]) => {
          if (last !== entry) return;
          entry.state = study ? "ready" : "failed";
          entry.routes = study && studyRoutesOf(study, land);
          done();
        },
        () => {
          if (last !== entry) return;
          Object.assign(entry, { state: "failed", routes: null });
          done();
        },
      );
      return entry;
    },
    /** Nobody is looking. A result that is there stays for when they come back. */
    pause(): void {
      if (last?.state !== "working") return;
      last.request.abort();
      last = { ...last, key: "" };
    },
    /** Another scenario, or the same one from its start. */
    forget(): void {
      last?.request.abort();
      last = null;
    },
  };
}

/** The ways that keep clear of the land, shortest first, whatever the weather. */
export function openWays({ study }: StudyRoutes): { id: string; places: readonly Position[]; nm: number }[] {
  const ways = new Map(study.samples.filter(({ path }) => path.every(({ eligibility }) => eligibility === "allowed")).map(({ pathId, path }) => {
    const places = placesOf(path);
    const metres = places.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - places[index]![0], y - places[index]![1]), 0);
    return [pathId, { id: pathId, places: [path[0]!.from, ...path.map(({ to }) => to)], nm: metres / NM }] as const;
  }));
  return [...ways.values()].sort((a, b) => a.nm - b.nm);
}

/** Its own stretches first, and then others that leave room between them, so that the marks can be read. */
function fieldOf({ edges, field }: Pick<StudyProjection, "edges" | "field">, mine: Path): SeaAt[] {
  const open = [...mine, ...edges.filter((edge) => edge.eligibility === "allowed" && !mine.some(({ id }) => id === edge.id))];
  const middle = ({ from, to }: Path[number]): Place => { const [a, b] = [project(from), project(to)]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  const ends = placesOf(mine);
  const apart = Math.max(...ends.map((place) => Math.hypot(place[0] - ends[0]![0], place[1] - ends[0]![1]))) / 6;
  const kept: { id: string; at: Place }[] = [];
  for (const edge of open) {
    const at = middle(edge);
    if (kept.every((other) => Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) >= apart)) kept.push({ id: edge.id, at });
  }
  return kept.flatMap(({ id, at }) => field.filter((row) => row.segmentId === id).map(({ segmentId, ...row }) => ({ ...row, place: geographic(at) })));
}

export type OrderedMap = Pick<StudyProjection, "edges" | "field"> & { land: Land | null };

/** Ordered steps are already in chart metres. Use their occurrence IDs for the weather field. */
export function orderedRoutesOf(view: TimingView, land: Land | null): Routes | null {
  const ordered = view.ordered;
  if (!ordered?.comparison) return null;
  const { comparison, edges, field } = ordered;
  const samples = view.candidates.map(({ sample, id }) => ({ ...sample, id, reserves: null }));
  return {
    ...comparison, samples, names: { ordered: "Via waypoints" },
    currentTanks: { water: null, fuel: null }, receivedRevision: comparison.vintage?.revision ?? null,
    notes: ["One continuous passage through the points in order. Water, fuel and arrival reserves are unavailable."],
    ordered: { land, edges, field },
  };
}

/** Null when the route has no arrival now, and the chart is then taken away. */
export function chartOf(routes: Routes, id: string, otherId: string | null): ChartRoute | null {
  if (routes.ordered) {
    const { land, edges } = routes.ordered;
    const sample = routes.samples.find((each) => each.id === id);
    if (!land || !routes.vintage || !sample?.estimate) return null;
    return { land, known: boxOf(area), route: placesOf(edges), other: null,
      steps: sample.steps, field: fieldOf(routes.ordered, edges) };
  }
  if (!("study" in routes)) return null;
  const { study, land } = routes as StudyRoutes;
  const overlay = studyOverlay(study, id);
  if (!overlay || !land) return null;
  const other = study.samples.find((sample) => sample.id === otherId && sample.path !== overlay.edges);
  return {
    land,
    known: boxOf(overlay.coverage.area),
    route: placesOf(overlay.edges),
    other: other ? placesOf(other.path) : null,
    steps: overlay.steps.map(({ from, until, startWgs84, endWgs84, headingDeg, windFromDeg, waveM, waveFromDeg, propulsion }) => ({ from, until, start: project(startWgs84), end: project(endWgs84), headingDeg, windFromDeg, waveM, waveFromDeg, propulsion })),
    field: fieldOf(study, overlay.edges),
  };
}
