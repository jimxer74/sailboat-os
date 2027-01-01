/**
 * Calculated routes on a real coastline, in the form that Compare and Inspect show.
 *
 * passage-geography works them out, and that takes a moment. A result is used only for the evidence it was made from:
 * anything newer cancels it. Nothing is worked out again here.
 */
import type { Place } from "./angle.js";
import type { Evidence } from "./evidence.js";
import { frameFor, ionian, landFrame, loadCoast, loadLand, within, type Bounds, type Frame, type Position } from "./passage-geography/coast.js";
import { cellArea, landCell, namesAt } from "./passage-geography/land.js";
export { area, frameFor, ionian, type Frame } from "./passage-geography/coast.js";
export { landRevision, supported } from "./passage-geography/land.js";
import { projectStudy, studyOverlay, type StudyProjection } from "./passage-geography/projection.js";
import type { ResourceRules } from "./resources.js";
import type { Routes } from "./routes.js";

export type Land = readonly (readonly Place[])[];
/** Everything the chart draws. Places are metres east and north, as the routes were worked out. */
export type ChartRoute = {
  /** The flat map that the metres are of. */
  frame: Frame;
  land: Land;
  /** The coastline is known only inside this box. */
  known: Place[];
  route: Place[];
  /** The one it is compared with, when there is one. */
  other: Place[] | null;
  steps: { from: number; until: number; start: Place; end: Place; headingDeg: number; windFromDeg: number | null; waveM: number | null; waveFromDeg: number | null; propulsion: "sail" | "motor" | "assisted" | "steadied" }[];
  /** Simulated stretches or actual point markers, each only for its own time. */
  field: SeaAt[];
};
export type SeaAt = { product?: "wind" | "waves" | "both"; from: number; until: number; place: Position; windKn: number | null; gustKn: number | null; windFromDeg: number | null; waveM: number | null; waveFromDeg: number | null; periodS: number | null };
export type StudyRoutes = Routes & { study: StudyProjection; land: Land | null };

const NM = 1852;
type Path = StudyProjection["samples"][number]["path"];
const placesOf = (path: Path, { project }: Frame): Place[] => [project(path[0]!.from), ...path.map(({ to }) => project(to))];

/** The coastline by itself, in metres of the frame. Null when it cannot be read. With `whole` also when a part is missing. */
export const readLand = async (frame: Frame = ionian, whole = false): Promise<Land | null> => {
  const coast = await loadLand(frame).catch(() => null);
  return coast && !(whole && coast.missing.length) ? coast.rings : null;
};
/** As far around a place as directions are looked at. */
export function frameAround(place: Position): Frame | null {
  if (frameFor([place]) === ionian || within(place, ionian.area)) return ionian;
  const [lon, lat] = place.map((value) => Math.round(value * 10) / 10) as [number, number];
  return landFrame([lon - 0.7, lat - 0.5, lon + 0.7, lat + 0.5]);
}
export const showNames = namesAt;
/** One cell as the map draws it. Around the practice area the bundled coastline is there without the server. */
export async function showLand(x: number, y: number, signal: AbortSignal): Promise<{ area: Bounds; rings: readonly (readonly Position[])[] } | null> {
  const cell = await landCell(x, y, signal);
  if (cell) return { area: cellArea(x, y), rings: cell.outlines.map(({ points }) => points) };
  if (signal.aborted || x !== 20 || y !== 39) return null;
  const land = await loadCoast();
  return land && { area: ionian.area, rings: land.map((ring) => ring.map(ionian.geographic)) };
}
export const boxOf = ([west, south, east, north]: Bounds, { project }: Frame = ionian): Place[] => ([[west, south], [west, north], [east, north], [east, south]] as const).map(project);

const SIDES = ["Northern", "Northeastern", "Eastern", "Southeastern", "Southern", "Southwestern", "Western", "Northwestern"];
/** By the side of the straight line that it passes on, because the stretches have no names of their own, and how far from it. */
function nameOf(path: Path, frame: Frame): { name: string; off: string } {
  if (path.length === 1) return { name: "Direct", off: "" };
  const places = placesOf(path, frame);
  const [start, via, end] = [places[0]!, places[1]!, places.at(-1)!];
  const [east, north] = [via[0] - (start[0] + end[0]) / 2, via[1] - (start[1] + end[1]) / 2];
  const side = (Math.round((Math.atan2(east, north) * 4) / Math.PI) + 8) % 8;
  return { name: `${SIDES[side]} route`, off: `, ${(Math.hypot(east, north) / NM).toFixed(1)} NM off` };
}
/** How far off is said only where two would have the same name. */
export function namesOf(samples: StudyProjection["samples"], frame: Frame = ionian): Record<string, string> {
  const names = new Map(samples.map(({ pathId, path }) => [pathId, nameOf(path, frame)]));
  const all = [...names.values()].map(({ name }) => name);
  return Object.fromEntries([...names].map(([id, { name, off }]) => [id, all.indexOf(name) === all.lastIndexOf(name) ? name : name + off]));
}

/** Why there is no route at all. Not known is never said to be blocked. */
function troubleOf({ coverage, endpoints, frame }: StudyProjection): string | null {
  if (coverage.issue === "unverified-asset") return "The coastline could not be read here, so no route is worked out";
  if (coverage.issue === "unsupported-dataset") return "These routes are for a coastline that is not here";
  for (const [name, state] of [["start", endpoints.origin], ["destination", endpoints.destination]] as const) {
    if (state === "blocked") return `The ${name} is on land or too close to it`;
    if (state === "unknown") return `The ${name} is ${frame === ionian ? "too near the edge of the known coastline" : "where the coastline could not be read"}`;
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

export const studyRoutesOf = (study: StudyProjection, land: Land | null): StudyRoutes => ({ ...study, study, land, names: namesOf(study.samples, study.frame), trouble: troubleOf(study), unassessed: study.unassessed.map((text) => text.replace(/^Real land, d/, "D")), notes: notesOf(study) });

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
      work(evidence, rules, { signal: entry.request.signal }, input).then(async (study) => [study, await readLand(study?.frame)] as const).then(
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
export function openWays({ study, study: { frame } }: StudyRoutes): { id: string; places: readonly Position[]; nm: number }[] {
  const ways = new Map(study.samples.filter(({ path }) => path.every(({ eligibility }) => eligibility === "allowed")).map(({ pathId, path }) => {
    const places = placesOf(path, frame);
    const metres = places.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - places[index]![0], y - places[index]![1]), 0);
    return [pathId, { id: pathId, places: [path[0]!.from, ...path.map(({ to }) => to)], nm: metres / NM }] as const;
  }));
  return [...ways.values()].sort((a, b) => a.nm - b.nm);
}

/** Its own stretches first, and then others that leave room between them, so that the marks can be read. */
function fieldOf({ edges, field }: Pick<StudyProjection, "edges" | "field">, mine: Path, frame: Frame): SeaAt[] {
  const { project, geographic } = frame;
  const open = [...mine, ...edges.filter((edge) => edge.eligibility === "allowed" && !mine.some(({ id }) => id === edge.id))];
  const middle = ({ from, to }: Path[number]): Place => { const [a, b] = [project(from), project(to)]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  const ends = placesOf(mine, frame);
  const apart = Math.max(...ends.map((place) => Math.hypot(place[0] - ends[0]![0], place[1] - ends[0]![1]))) / 6;
  const kept: { id: string; at: Place }[] = [];
  for (const edge of open) {
    const at = middle(edge);
    if (kept.every((other) => Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) >= apart)) kept.push({ id: edge.id, at });
  }
  return kept.flatMap(({ id, at }) => field.filter((row) => row.segmentId === id).map(({ segmentId, ...row }) => ({ ...row, place: geographic(at) })));
}

export type OrderedMap = Pick<StudyProjection, "edges" | "field"> & { land: Land | null; frame: Frame };

/** Null when the route has no arrival now, and the chart is then taken away. */
export function chartOf(routes: Routes, id: string, otherId: string | null): ChartRoute | null {
  if (routes.actual) return routes.actual.chart(id,otherId);
  if (routes.ordered) {
    const { land, edges, frame } = routes.ordered;
    const sample = routes.samples.find((each) => each.id === id);
    if (!land || !routes.vintage || !sample?.estimate) return null;
    return { frame, land, known: boxOf(frame.area, frame), route: placesOf(edges, frame), other: null,
      steps: sample.steps, field: fieldOf(routes.ordered, edges, frame) };
  }
  if (!("study" in routes)) return null;
  const { study, land } = routes as StudyRoutes;
  const overlay = studyOverlay(study, id);
  if (!overlay || !land) return null;
  const { frame } = study, { project } = frame;
  const other = study.samples.find((sample) => sample.id === otherId && sample.path !== overlay.edges);
  return {
    frame, land,
    known: boxOf(overlay.coverage.area, frame),
    route: placesOf(overlay.edges, frame),
    other: other ? placesOf(other.path, frame) : null,
    steps: overlay.steps.map(({ from, until, startWgs84, endWgs84, headingDeg, windFromDeg, waveM, waveFromDeg, propulsion }) => ({ from, until, start: project(startWgs84), end: project(endWgs84), headingDeg, windFromDeg, waveM, waveFromDeg, propulsion })),
    field: fieldOf(study, overlay.edges, frame),
  };
}
