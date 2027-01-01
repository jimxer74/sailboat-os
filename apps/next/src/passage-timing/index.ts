import type { Evidence } from "../evidence.js";
import type { ResourceRules } from "../resources.js";
import { draftSession, practiceCoverage, practiceRevision, waypointSession, type Draft, type StudyProjection } from "../passage-draft/index.js";
import { candidates, type Position } from "../passage-geography/index.js";
import { schedule, type Constraints, type Forecast } from "./schedule.js";
export { flexible, schedule, sampleLimit, type Constraints, type Forecast } from "./schedule.js";

type Ordered = Awaited<ReturnType<ReturnType<typeof waypointSession>["calculate"]>>;
type Sample = StudyProjection["samples"][number] | NonNullable<Ordered["comparison"]>["samples"][number];

export type TimingInput = {
  evidence: Evidence;
  rules: ResourceRules;
  draft: Draft;
  constraints?: Constraints;
  /** Supply only for mandatory-waypoint mode. Otherwise retain all study alternatives. */
  points?: readonly Position[];
};

// Departure coverage is a union over potential first edges, never an assertion
// that all paths or the rest of a passage have complete encounter data.
function field({ evidence,draft,points }: TimingInput): Forecast | null | "unsupported-ordered" {
  if (draft.basis.kind === "synthetic-practice") {
    const { start,until } = practiceCoverage(draft.basis.start);
    return { revision:practiceRevision(draft.basis.start,draft.basis.weather),issuedAt:start,receivedAt:start,expiresAt:until,
      intervals:[{ from:start,until }] };
  }
  const plan = evidence.geographicStudy;
  if (points) return "unsupported-ordered";
  if (!plan || plan.enteredAt > evidence.now) return null;
  const g = plan.geography;
  const same = (a:Position,b:Position) => a[0] === b[0] && a[1] === b[1];
  if (!same(g.origin,draft.origin) || !same(g.destination,draft.destination) || g.marginM !== draft.marginM)
    return null;
  // Match projectStudy. Scenario forecasts are ordered by issue, not receipt.
  const latest = plan.forecasts.filter(f => f.receivedAt <= evidence.now).at(-1);
  if (!latest || latest.routeRevision !== g.revision) return null;
  const first = new Set(candidates(g).filter(e => same(e.from,g.origin)).map(e => e.id));
  return { ...latest,intervals:latest.intervals.filter(row => first.has(row.segmentId)) };
}

export function candidate(sample:Sample, id:string, deadline:number|null) {
  const arrival = sample.estimate?.arrival ?? null;
  const marginMinutes = deadline === null || arrival === null ? null : (deadline-arrival)/60000;
  const deadlineState = deadline === null ? "unset" as const : marginMinutes === null ? "unknown" as const :
    marginMinutes >= 0 ? "met" as const : "missed" as const;
  return { id,pathId:sample.pathId,departure:sample.departure,arrival,marginMinutes,deadlineState,
    outsideRequirements:deadlineState === "unknown" ? null : deadlineState === "missed",
    limits:sample.limits,unknown:sample.unknown,
    failure:sample.failure,estimate:sample.estimate,reserves:"reserves" in sample ? sample.reserves : null,
    sample };
}

function project(search:ReturnType<typeof schedule>, study:StudyProjection|null, ordered:Ordered|null) {
  const deadline = search.constraints.latestArrival;
  const comparison = ordered?.comparison;
  const candidates = study ? study.samples.map(s => candidate(s,s.id,deadline)) :
    comparison ? comparison.samples.map(s => candidate(s,JSON.stringify([comparison.routeRevision,
      comparison.model.revision,comparison.criteria.revision,s.pathId,s.departure,...(s.strategy ? [s.strategy] : [])]),deadline)) : [];
  const issue = search.unavailable === "unsupported-ordered" ? "timing-unsupported" :
    ordered?.reason ?? (study && !study.samples.length ? "no-eligible-path" : null);
  return { search,study,ordered,issue,candidates,evaluated:candidates.length ? search.searched : null,
    pathSearchTruncated:study ? !!study.search.truncated.length :
      !!ordered?.geometry.legs.some(l => "truncated" in l && l.truncated.length > 0),
    incomplete:!candidates.length || candidates.some(c => c.arrival === null || c.unknown.length > 0) };
}

/** One per editor. Cancel also on reset, incomplete form entry or scenario switch. */
export function timingSession() {
  const studies = draftSession(), routes = waypointSession();
  let generation = 0;
  function cancel() {
    generation++;
    studies.cancel();
    routes.cancel();
  }
  return { cancel, async calculate(input: TimingInput) {
    cancel();
    const current = generation;
    const { evidence,rules,draft,points,constraints } = input;
    const search = schedule(evidence.now,field(input),constraints);
    const timed = { ...draft,departures:search.departures };
    const study = !points && timed.departures.length ? await studies.calculate(evidence,rules,timed) : null;
    const ordered = points ? await routes.calculate(points,draft.marginM,
      timed.departures.length ? { now:evidence.now,draft:timed } : undefined) : null;
    if (current !== generation) throw new DOMException("Superseded timing calculation","AbortError");
    return project(search,study,ordered);
  } };
}

export type TimingView = Awaited<ReturnType<ReturnType<typeof timingSession>["calculate"]>> & { actualCriteria?: import("../weather-window/index.js").Criteria };
export function selectedTiming(view:TimingView,id:string) {
  return view.candidates.find(c => c.id === id) ?? null;
}
