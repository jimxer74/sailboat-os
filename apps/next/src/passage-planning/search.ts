import type { Place } from "../angle.js";
import type { Planning, comparePaths } from "./index.js";

type Graph = Omit<Planning["corridor"], "paths">;
export type SearchInput = Omit<Planning, "corridor"> & { corridor: Graph };
type Sample = ReturnType<typeof comparePaths>["samples"][number];

const same = (a: Place, b: Place) => a[0] === b[0] && a[1] === b[1];
const maxPaths = 12;
const maxExtensions = 512;
const maxLegs = 12;

// As in apps/web/src/voyage-planner.ts planTrip, grow a bounded frontier in
// layers. Here each state is a simple directed path, without coast/grid data.
// Count eligible simple extensions, including terminal edges, before enqueue.
export function discover(graph: Graph, budget = maxExtensions) {
  if (!Number.isInteger(budget) || budget < 1 || budget > maxExtensions)
    throw RangeError("Invalid extension budget");
  const edges = graph.edges.filter(e => e.eligibility === "allowed")
    .sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const queue = [{ visited: [graph.origin], ids: [] as string[] }];
  const paths: { id: string; edges: string[] }[] = [];
  const truncated = new Set<"depth" | "extensions" | "paths">();
  let extensions = 0;
  search: for (const { visited, ids } of queue) {
    for (const edge of edges) {
      if (!same(visited.at(-1)!,edge.from) || visited.some(p => same(p,edge.to))) continue;
      if (ids.length === maxLegs) {
        truncated.add("depth");
        continue;
      }
      if (extensions === budget) {
        truncated.add("extensions");
        break search;
      }
      extensions++;
      const next = [...ids,edge.id];
      if (same(edge.to,graph.destination)) {
        if (paths.length === maxPaths) {
          truncated.add("paths");
          break search;
        }
        // Each token is the index in the revision's canonical eligible edge
        // list. Even twelve two-digit tokens fit WINDOW-01's label bound.
        const id = next.map(id => edges.findIndex(e => e.id === id)).join(".");
        paths.push({ id, edges: next });
      } else {
        queue.push({ visited: [...visited,edge.to], ids: next });
      }
    }
  }
  const excluded = graph.edges.filter(e => e.eligibility !== "allowed")
    .map(({ id, eligibility }) => ({ id, eligibility })).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { paths, extensions, budget, truncated: [...truncated], excluded };
}

// Show distinct dimensions, never a combined score. Keep every trace,
// including ties, partial estimates and breaches, in the sample list.
export function summarize(samples: Sample[]) {
  const assessed = samples.filter(s => s.estimate && !s.unknown.length);
  const infeasible = samples.filter(s => s.failure?.reason === "cannot-sail-direct" ||
    s.failure?.reason === "track-infeasible").length;
  const constrained = assessed.filter(s => s.limits.length).length + infeasible;
  const assessedCount = assessed.length + infeasible;
  function minimum(value: (s: Sample) => number) {
    const low = Math.min(...assessed.map(value));
    return assessed.filter(s => value(s) === low).map(s => s.pathId);
  }
  return {
    assessed: assessedCount, constrained, infeasible, unassessed: samples.length - assessedCount,
    allAssessedConstrained: assessedCount > 0 && assessedCount === constrained,
    shortestDuration: minimum(s => s.estimate!.durationH),
    leastMotoring: minimum(s => s.estimate!.engineH),
    lowestPeakGust: minimum(s => Math.max(...s.steps.map(step => step.gustKn!))),
    lowestPeakWave: minimum(s => Math.max(...s.steps.map(step => step.waveM!))),
  };
}
