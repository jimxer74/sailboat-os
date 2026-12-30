import { searchPaths, type SearchInput } from "../passage-planning/index.js";
import { area, credit, dataset, geographic, intersects, loadCoast, project, within,
  type Bounds, type Position } from "./coast.js";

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

function validate(g: Geography) {
  const [w,s,e,n] = g.bounds;
  if (g.bounds.length !== 4 || !(w < e && s < n) || !within([w,s],area) || !within([e,n],area) ||
      g.origin.length !== 2 || g.destination.length !== 2 ||
      !within(g.origin,g.bounds) || !within(g.destination,g.bounds))
    throw RangeError("Outside supported Ionian study bounds");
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
function qualify(a: Position,b: Position,coast: Coast,pad: number): "unknown" | "blocked" | "allowed" {
  if (!coast) return "unknown";
  if (!within(a,area,pad) || !within(b,area,pad)) return "unknown";
  return intersects(project(a),project(b),coast,pad) ? "blocked" : "allowed";
}

/** Optional in-memory asset must pass the same pin. Null means missing. */
export async function explore(input: Study, asset?: string | null, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { forecast, model, criteria, now, departures } = input;
  const g = structuredClone(input.geography);
  const raw = candidates(g);
  if (forecast && (forecast.basis !== "synthetic-whole-edge" || forecast.kind !== "simulated-forecast"))
    throw RangeError("Only synthetic whole-edge forecasts are supported");
  const compatible = g.dataset === dataset;
  const coast = compatible ? await loadCoast(asset) : null;
  signal?.throwIfAborted();
  // Conservative rounding allowance plus projection scale guard.
  const pad = 2 + g.marginM * 1.005;
  const edges = raw.map(edge => ({ ...edge, eligibility: qualify(edge.from,edge.to,coast,pad) }));
  const corridor: SearchInput["corridor"] = {
    kind: "fictional", revision: g.revision, origin: project(g.origin), destination: project(g.destination),
    edges: edges.map(e => ({ ...e, from: project(e.from), to: project(e.to) })),
  };
  const comparison = searchPaths({ corridor, forecast, model, criteria, now, departures });
  const endpoints = { origin: qualify(g.origin,g.origin,coast,pad), destination: qualify(g.destination,g.destination,coast,pad) };
  return {
    kind: "offline-geography-experiment" as const, geography: g, edges, endpoints,
    coverage: { dataset, credit, area, effectiveMarginM: pad, rings: coast?.length ?? null,
      issue: !compatible ? "unsupported-dataset" : !coast ? "unverified-asset" :
        edges.some(e => e.eligibility === "unknown") ? "incomplete-margin-coverage" : null },
    weather: "Synthetic only, constant over each named WGS84 edge and validity interval",
    ...comparison,
    unassessed: [...comparison.unassessed, "Shoals, obstructions, exclusion zones, approaches and vessel calibration"],
  };
}

export { dataset, geographic, project, type Bounds, type Position };
