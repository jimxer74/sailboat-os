import { searchPaths, type SearchInput } from "../passage-planning/index.js";
import { discover } from "../passage-planning/search.js";
import { distanceM } from "../angle.js";
import { area, credit, dataset, geographic, intersects, loadCoast, project, regionAt, regions, within,
  type Bounds, type Position, type Region } from "./coast.js";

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

/** The one region that holds the whole box. */
function regionOf([w,s,e,n]: Bounds) {
  const region = regionAt([w,s]);
  return region && within([e,n],region.area) ? region : null;
}

function validate(g: Geography) {
  const [w,s,e,n] = g.bounds;
  if (g.bounds.length !== 4 || !(w < e && s < n) || !regionOf(g.bounds) ||
      g.origin.length !== 2 || g.destination.length !== 2 ||
      !within(g.origin,g.bounds) || !within(g.destination,g.bounds))
    throw RangeError("Outside the supported study areas");
  if (!Number.isFinite(g.marginM) || g.marginM < 0 || g.marginM > 2000)
    throw RangeError("Explicit shore margin of 0–2000 metres required");
  const a = project(g.origin), b = project(g.destination);
  if (Math.hypot(b[0]-a[0],b[1]-a[1]) < 100) throw RangeError("Study endpoints too close");
}

// Adapt the perpendicular lanes in apps/web/src/voyage-corridor.ts.
// No endpoint adjustment. The convex box contains every straight segment
// whose two endpoints it contains. The edge key binds weather to both ends.
export function candidates(g: Geography) {
  validate(g);
  const a = project(g.origin), b = project(g.destination);
  const dx = b[0]-a[0], dy = b[1]-a[1], length = Math.hypot(dx,dy);
  const edge = (from: Position,to: Position) => ({ id: JSON.stringify([from,to]), from, to });
  const edges = [edge(g.origin,g.destination)];
  for (let i = 1; i <= 8; i++) for (const sign of [-1,1]) {
    const offset = sign * i * 1500 / length;
    const via = geographic([(a[0]+b[0])/2 - dy*offset,(a[1]+b[1])/2 + dx*offset]);
    if (within(via,g.bounds)) edges.push(edge(g.origin,via),edge(via,g.destination));
  }
  return edges;
}

type Coast = Awaited<ReturnType<typeof loadCoast>>;
function qualify(a: Position,b: Position,coast: Coast,pad: number,region: Region | null): "unknown" | "blocked" | "allowed" {
  if (!coast || !region) return "unknown";
  const { area } = region;
  if (!within(a,area,pad) || !within(b,area,pad)) return "unknown";
  return intersects(project(a),project(b),coast,pad) ? "blocked" : "allowed";
}

/** Optional in-memory asset must pass the same pin. Null means missing. */
export async function explore(input: Study, asset?: string | null, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { forecast, model, criteria, now, departures, sails } = input;
  const g = structuredClone(input.geography);
  const raw = candidates(g);
  if (forecast && (forecast.basis !== "synthetic-whole-edge" || forecast.kind !== "simulated-forecast"))
    throw RangeError("Only synthetic whole-edge forecasts are supported");
  const region = regionOf(g.bounds)!;
  const compatible = g.dataset === region.dataset;
  const coast = compatible ? await loadCoast(asset,region) : null;
  signal?.throwIfAborted();
  const { corridor, ...geometry } = assess(g,raw,coast,region);
  const comparison = searchPaths({ corridor, forecast, model, criteria, now, departures, ...(sails ? { sails } : {}) });
  return {
    kind: "offline-geography-experiment" as const, geography: g, ...geometry,
    weather: "Synthetic only, constant over each named WGS84 edge and validity interval",
    ...comparison,
    unassessed: [...comparison.unassessed, "Shoals, obstructions, exclusion zones, approaches and vessel calibration"],
  };
}

function assess(g: Geography, raw: ReturnType<typeof candidates>, coast: Coast, region: Region) {
  const { area, dataset } = region;
  // Conservative rounding allowance plus projection scale guard.
  const pad = 2 + g.marginM * 1.005;
  const edges = raw.map(edge => ({ ...edge, eligibility: qualify(edge.from,edge.to,coast,pad,region) }));
  const corridor: SearchInput["corridor"] = {
    kind: "fictional", revision: g.revision, origin: project(g.origin), destination: project(g.destination),
    edges: edges.map(e => ({ ...e, from: project(e.from), to: project(e.to) })),
  };
  const endpoints = { origin: qualify(g.origin,g.origin,coast,pad,region), destination: qualify(g.destination,g.destination,coast,pad,region) };
  return {
    corridor, edges, endpoints,
    coverage: { dataset, credit, area, effectiveMarginM: pad, rings: coast?.length ?? null,
      issue: g.dataset !== dataset ? "unsupported-dataset" : !coast ? "unverified-asset" :
        edges.some(e => e.eligibility === "unknown") ? "incomplete-margin-coverage" : null },
  };
}

export { area, dataset, geographic, project, regionAt, type Bounds, type Position };

export const maxRoutePoints = 8;

type Coasts = ReadonlyMap<Region, Coast>;
const coastAt = (coasts: Coasts, place: Position, pad: number) => {
  const region = regionAt(place);
  return qualify(place,place,region && (coasts.get(region) ?? null),pad,region);
};

function orderedLeg(origin: Position, destination: Position, marginM: number, coasts: Coasts) {
  const pad = 2 + marginM * 1.005;
  const endpoints = { origin: coastAt(coasts,origin,pad), destination: coastAt(coasts,destination,pad) };
  const region = regionAt(origin);
  // The coastline between two regions is not known, so a leg from one to the other has no route.
  if (!region || regionAt(destination) !== region)
    return { status:"outside-area" as const, endpoints, path:null };
  if (distanceM(project(origin),project(destination)) < 100)
    return { status:"too-close" as const, endpoints, path:null };
  const g = { origin,destination,marginM,dataset:region.dataset,bounds:region.area,revision:"ordered-leg" };
  const { corridor,edges,coverage } = assess(g,candidates(g),coasts.get(region) ?? null,region);
  const search = discover(corridor);
  const byId = new Map(edges.map(e => [e.id,e]));
  const choices = search.paths.map(candidate => {
    const path = candidate.edges.map(id => byId.get(id)!);
    const metres = path.reduce((m,e) => m + distanceM(project(e.from),project(e.to)),0);
    return { path,metres };
  });
  const best = choices.sort((a,b) => a.metres-b.metres)[0];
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
  const used = [...new Set(points.map(regionAt))].filter(region => region !== null);
  const { area,dataset } = used[0] ?? regions[0]!;
  const revision = JSON.stringify(["ordered-v1",used.length > 1 ? used.map(region => region.dataset) : dataset,marginM,points]);
  const coasts: Coasts = new Map(await Promise.all(used.map(async region => [region,await loadCoast(asset,region)] as const)));
  signal?.throwIfAborted();
  const legs: ReturnType<typeof orderedLeg>[] = [];
  for (let i=1; i<points.length; i++) {
    // Let pending pointer edits invalidate the rest of a long search.
    if (i > 1 && signal) await new Promise<void>(resolve => setTimeout(resolve,0));
    signal?.throwIfAborted();
    legs.push(orderedLeg(points[i-1]!,points[i]!,marginM,coasts));
  }
  const route = legs.length && legs.every(leg => leg.path !== null)
    ? { edges:legs.flatMap(leg => leg.path), distanceNm:legs.reduce((m,leg) => m + leg.metres,0)/1852 }
    : null;
  return { revision,points,marginM,legs,route,area,credit,dataset,
    eligibility:points.map(p => coastAt(coasts,p,2+marginM*1.005)),
    status: !legs.length ? "incomplete" as const : route ? "connected" as const : "failed" as const,
    method:"shortest-assessed-per-leg" as const, optimal:false as const };
}

export type OrderedRoute = Awaited<ReturnType<typeof orderedRoute>>;
