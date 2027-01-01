import { searchPaths, type SearchInput } from "../passage-planning/index.js";
import { discover } from "../passage-planning/search.js";
import { distanceM } from "../angle.js";
import { LANES, area, bowM, credit, dataset, frameFor, frameOf, intersects, ionian, laneM, loadLand, within,
  type Bounds, type Coast, type Frame, type Position } from "./coast.js";
import { supported } from "./land.js";
import { wayAround } from "./around.js";

export type Geography = {
  origin: Position;
  destination: Position;
  bounds: Bounds;
  marginM: number;
  dataset: string;
  revision: string;
};
type Field = NonNullable<SearchInput["forecast"]>;
export type Study = Omit<SearchInput,"corridor" | "forecast"> & {
  geography: Geography;
  forecast: (Field & { basis: "synthetic-whole-edge" }) | null;
};

function validate(g: Geography): Frame {
  const [w,s,e,n] = g.bounds;
  const frame = g.bounds.length === 4 && w < e && s < n ? frameOf(g) : null;
  if (!frame ||
      g.origin.length !== 2 || g.destination.length !== 2 ||
      !within(g.origin,g.bounds) || !within(g.destination,g.bounds))
    throw RangeError("Outside supported waters, or too large");
  if (!Number.isFinite(g.marginM) || g.marginM < 0 || g.marginM > 2000)
    throw RangeError("Explicit shore margin of 0–2000 metres required");
  const a = frame.project(g.origin), b = frame.project(g.destination);
  if (Math.hypot(b[0]-a[0],b[1]-a[1]) < 100) throw RangeError("Study endpoints too close");
  return frame;
}

// Adapt the perpendicular lanes in apps/web/src/voyage-corridor.ts.
// No endpoint adjustment. The convex box contains every straight segment
// whose two endpoints it contains. The edge key binds weather to both ends.
export function candidates(g: Geography) {
  const { project, geographic } = validate(g);
  const a = project(g.origin), b = project(g.destination);
  const dx = b[0]-a[0], dy = b[1]-a[1], length = Math.hypot(dx,dy);
  const edge = (from: Position,to: Position) => ({ id: JSON.stringify([from,to]), from, to });
  const edges = [edge(g.origin,g.destination)];
  for (let i = 1; i <= LANES; i++) for (const sign of [-1,1]) {
    const offset = sign * i * laneM(length) / length;
    const via = geographic([(a[0]+b[0])/2 - dy*offset,(a[1]+b[1])/2 + dx*offset]);
    if (within(via,g.bounds)) edges.push(edge(g.origin,via),edge(via,g.destination));
  }
  return edges;
}

/** Of the land, with what the flat map may be off. The bundled box is small enough for a fixed allowance. */
const padOf = (marginM: number,a: Position,b: Position,frame: Frame) =>
  2 + marginM * (1 + frame.stretch) + (frame === ionian ? 0 : bowM(a,b));
function qualify(a: Position,b: Position,coast: Coast | null,marginM: number,frame: Frame): "unknown" | "blocked" | "allowed" {
  const pad = padOf(marginM,a,b,frame);
  if (!coast || !within(a,frame.area,pad) || !within(b,frame.area,pad)) return "unknown";
  const [p,q] = [frame.project(a),frame.project(b)];
  if (intersects(p,q,coast.rings,pad)) return "blocked";
  // Not land as far as is known, and it comes near something that is not known.
  const near = ([w,s,e,n]: Bounds) => intersects(p,q,[([[w,s],[e,s],[e,n],[w,n],[w,s]] as const).map(frame.project)],pad);
  return coast.missing.some(near) ? "unknown" : "allowed";
}

/** Optional in-memory asset must pass the same pin. Null means missing. */
export async function explore(input: Study, asset?: string | null, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { forecast, model, criteria, now, departures, sails } = input;
  const g = structuredClone(input.geography);
  const raw = candidates(g);
  if (forecast && (forecast.basis !== "synthetic-whole-edge" || forecast.kind !== "simulated-forecast"))
    throw RangeError("Only synthetic whole-edge forecasts are supported");
  const frame = frameOf(g)!;
  const compatible = g.dataset === frame.dataset;
  const coast = compatible ? await loadLand(frame,signal,asset) : null;
  signal?.throwIfAborted();
  const { corridor, ...geometry } = assess(g,raw,coast,frame);
  const comparison = searchPaths({ corridor, forecast, model, criteria, now, departures, ...(sails ? { sails } : {}) });
  return {
    kind: "offline-geography-experiment" as const, geography: g, frame, ...geometry,
    weather: "Synthetic only, constant over each named WGS84 edge and validity interval",
    ...comparison,
    unassessed: [...comparison.unassessed, "Shoals, obstructions, exclusion zones, approaches and vessel calibration"],
  };
}

function assess(g: Geography, raw: ReturnType<typeof candidates>, coast: Coast | null, frame: Frame) {
  const { area, dataset, project } = frame;
  const { marginM } = g;
  // Conservative rounding allowance plus projection scale guard.
  const pad = padOf(marginM,g.origin,g.destination,frame);
  const edges = raw.map(edge => ({ ...edge, eligibility: qualify(edge.from,edge.to,coast,marginM,frame) }));
  const corridor: SearchInput["corridor"] = {
    kind: "fictional", revision: g.revision, origin: project(g.origin), destination: project(g.destination),
    edges: edges.map(e => ({ ...e, from: project(e.from), to: project(e.to) })),
  };
  const endpoints = { origin: qualify(g.origin,g.origin,coast,marginM,frame), destination: qualify(g.destination,g.destination,coast,marginM,frame) };
  return {
    corridor, edges, endpoints,
    coverage: { dataset, credit, area, effectiveMarginM: pad, rings: coast?.rings.length ?? null,
      issue: g.dataset !== dataset ? "unsupported-dataset" : !coast ? "unverified-asset" :
        edges.some(e => e.eligibility === "unknown") ? "incomplete-margin-coverage" : null },
  };
}

export { area, dataset, frameFor, frameOf, ionian, type Bounds, type Frame, type Position };

export const maxRoutePoints = 8;

/** Round several islands, or null. Only for a leg that has no way with one turn, and every part passes the same land check. */
function around({ origin,destination,marginM }: Geography, coast: Coast, frame: Frame) {
  const { project,geographic,area:[w,s,e,n] } = frame;
  const clear = (from: Position,to: Position) => qualify(from,to,coast,marginM,frame) === "allowed";
  const boxOf = ([w,s,e,n]: Bounds) => ([[w,s],[e,s],[e,n],[w,n],[w,s]] as const).map(project);
  const found = wayAround(project(origin),project(destination),[project([w,s]),project([e,n])],coast.rings,coast.missing.map(boxOf),
    padOf(marginM,origin,destination,frame),(a,b) => clear(geographic(a),geographic(b)));
  if (!found) return null;
  const places = [origin,...found.slice(1,-1).map(geographic),destination];
  const path = places.slice(1).map((to,i) => ({ id:JSON.stringify([places[i]!,to]),from:places[i]!,to,eligibility:"allowed" as const }));
  // Looked at once more as they are given out, with the given ends.
  return path.every(({ from,to }) => clear(from,to)) ?
    { path,metres:path.reduce((m,e) => m + distanceM(project(e.from),project(e.to)),0) } : null;
}

function orderedLeg(origin: Position, destination: Position, marginM: number, coast: Coast | null, frame: Frame | null) {
  const at = (place: Position) => frame ? qualify(place,place,coast,marginM,frame) : "unknown" as const;
  const endpoints = { origin: at(origin), destination: at(destination) };
  // Not supported, or too far apart for one flat map.
  if (!frame)
    return { status:"outside-area" as const, endpoints, path:null };
  const { project } = frame;
  if (distanceM(project(origin),project(destination)) < 100)
    return { status:"too-close" as const, endpoints, path:null };
  const g = { origin,destination,marginM,dataset:frame.dataset,bounds:frame.area,revision:"ordered-leg" };
  const { corridor,edges,coverage } = assess(g,candidates(g),coast,frame);
  const search = discover(corridor);
  const byId = new Map(edges.map(e => [e.id,e]));
  const choices = search.paths.map(candidate => {
    const path = candidate.edges.map(id => byId.get(id)!);
    const metres = path.reduce((m,e) => m + distanceM(project(e.from),project(e.to)),0);
    return { path,metres };
  });
  const ends = endpoints.origin === "allowed" && endpoints.destination === "allowed";
  const best = choices.sort((a,b) => a.metres-b.metres)[0] ?? (ends && coast ? around(g,coast,frame) : null);
  const outcome = { endpoints,coverage,direct:edges[0]!.eligibility, assessed:choices.length,
    truncated:search.truncated };
  if (best) return { ...outcome,status:"connected" as const,...best };
  const status = endpoints.origin === "blocked" || endpoints.destination === "blocked" ? "blocked-endpoint" :
    coverage.issue ? "unknown-coverage" : "no-eligible-path";
  return { ...outcome,status,path:null };
}

/** Shortest assessed path per leg. No optimality or navigational clearance.
 * Only route is a complete line. Individual leg paths are diagnostics. */
export async function orderedRoute(input: readonly Position[], marginM: number,
    options: { signal?:AbortSignal; asset?:string|null } = {}) {
  const { signal,asset } = options;
  signal?.throwIfAborted();
  if (!Array.isArray(input) || input.length > maxRoutePoints ||
      !Number.isFinite(marginM) || marginM < 0 || marginM > 2000)
    throw RangeError("Expected at most eight points and a 0–2000 m margin");
  const points = Array.from(input,(p): Position => {
    if (!Array.isArray(p) || p.length !== 2 || !within([p[0],p[1]],[-180,-90,180,90]))
      throw RangeError("Expected WGS84 longitude, latitude");
    return [p[0],p[1]];
  });
  const frame = frameFor(points);
  const { area,dataset } = frame ?? ionian;
  const coast = frame && await loadLand(frame,signal,asset);
  // A cell that could not be read is part of what the route was worked out from.
  const revision = JSON.stringify(["ordered-v1",dataset,marginM,points,...(coast?.missing.length ? [coast.missing.map(([w,s]) => w+"_"+s)] : [])]);
  signal?.throwIfAborted();
  const legs: ReturnType<typeof orderedLeg>[] = [];
  for (let i=1; i<points.length; i++) {
    // Let pending pointer edits invalidate the rest of a long search.
    if (i > 1 && signal) await new Promise<void>(resolve => setTimeout(resolve,0));
    signal?.throwIfAborted();
    legs.push(orderedLeg(points[i-1]!,points[i]!,marginM,coast,frame));
  }
  const route = legs.length && legs.every(leg => leg.path !== null)
    ? { edges:legs.flatMap(leg => leg.path), distanceNm:legs.reduce((m,leg) => m + leg.metres,0)/1852 }
    : null;
  return { revision,points,marginM,legs,route,frame,area,credit,dataset,
    /** Every point is in waters that can be looked at, also when they are too far apart. */
    supported:points.every(supported),
    eligibility:points.map(p => frame ? qualify(p,p,coast,marginM,frame) : "unknown" as const),
    status: !legs.length ? "incomplete" as const : route ? "connected" as const : "failed" as const,
    method:"shortest-assessed-per-leg" as const, optimal:false as const };
}

export type OrderedRoute = Awaited<ReturnType<typeof orderedRoute>>;
