import type { Quote, ReadResult, WeatherRequest } from "../../../web/src/voyage-weather-contract.js";
import type { Draft } from "../../src/passage-draft/index.js";
import { candidates, dataset } from "../../src/passage-geography/index.js";
import { area } from "../../src/passage-geography/coast.js";
import { qualify, type Snapshot } from "../../src/passage-weather/index.js";
export { inspectWeatherHour, type WeatherHour } from "../../src/passage-weather/projection.js";

// Only inject an already authorized local cache reader. Deliberately no
// acquire method, provider address, simulation clock or replay evidence.
export type CacheReader = {
  quote(body: WeatherRequest): Promise<Quote>;
  read(body: WeatherRequest & { selected: string }): Promise<ReadResult>;
};
export type Inquiry = Pick<Draft,"origin" | "destination" | "marginM"> & {
  mode: "actual-planning";
  first: number;
  last: number;
};

const hour = 3600000;
const valid = (t: number) => Number.isSafeInteger(t) && t > 0 && t <= 8.64e15;

function prepare({ mode, first, last, origin, destination, marginM }: Inquiry) {
  if (mode !== "actual-planning" || !valid(first) || !valid(last) || first % hour ||
      last % hour || first > last || last-first >= 120*hour)
    throw RangeError("Choose actual planning and 1–120 inclusive UTC hours");
  const edges = candidates({ origin,destination,marginM,dataset,bounds:area,revision:"diagnostic" });
  const vertices = new Map<string, WeatherRequest["points"][number]>();
  for (const edge of edges) for (const [longitude,latitude] of [edge.from,edge.to])
    vertices.set(JSON.stringify([longitude,latitude]),{ latitude,longitude });
  const points = [...vertices.values()];
  const request: WeatherRequest = { points,currents:true,ensemble:false,window:true };
  return { request, first,last, marginM, edges: edges.map(e => e.id) };
}

async function diagnose(plan: ReturnType<typeof prepare>, snapshot: Snapshot, now: number) {
  const { request: { points },first,last } = plan;
  const result = await qualify(snapshot,{ now,points,first,last });
  const reasons = [...result.reasons,"whole-edge-coverage-unverified"];
  if (!("basis" in result)) return { reasons, acquisition:null };
  if (result.basis !== "archive")
    return { reasons:[...reasons,"simulation-excluded"], acquisition:null };
  const { id,sha256,retrieved,expiresAt } = result;
  return { reasons, acquisition:{ id,sha256,retrieved,expiresAt } };
}

function scope(plan: ReturnType<typeof prepare>, now: number) {
  return { mode:"actual-planning" as const, now, first:plan.first, last:plan.last,
    vertexCount:plan.request.points.length, edgeCount:plan.edges.length,
    routeEligible:false as const, estimate:null };
}

/** Offline import of one disk row. No storage, clock substitution or aggregation. */
export async function inspectArchive(input: Inquiry, row: Required<Snapshot>) {
  const plan = prepare(input);
  const now = Date.now();
  if (row.version !== 1 || !row.sha256) throw RangeError("Expected a checksummed playback-v1 snapshot");
  return { ...scope(plan,now), ...await diagnose(plan,row,now) };
}

function spending(quote: Quote) {
  const { budget,now,cost } = quote;
  if (!budget || budget.units !== cost.units) return "budget-unavailable";
  if (budget.providerUntil !== null && budget.providerUntil > now) return "provider-backoff";
  if (budget.admissibleAt === null || budget.admissibleAt > now) return "local-limit";
  return "unqualified";
}

async function lookup(cache: CacheReader, plan: ReturnType<typeof prepare>, signal: AbortSignal) {
  const quote = await cache.quote(structuredClone(plan.request));
  signal.throwIfAborted();
  const { coverage,cost,budget,now } = quote;
  if (!valid(now)) throw RangeError("Invalid service clock");
  const preflight = { cost, budget, covered:coverage.covered, downloadBlockedBy:spending(quote) };
  const miss = (reason: string, at = now) => ({ ...scope(plan,at),preflight,
    cache:"miss" as const, reasons:[reason], acquisition:null });
  if (coverage.unavailable) return miss("cache-unavailable");
  const hit = coverage.hit;
  if (!hit || coverage.covered !== plan.request.points.length) return miss("cache-miss");
  // Select exactly the quoted acquisition. Never accept a silent replacement.
  const read = await cache.read({ ...structuredClone(plan.request),selected:hit.id });
  signal.throwIfAborted();
  if (!valid(read.now) || read.now < now) return miss("clock-changed");
  const row = read.snapshot;
  if (!row || row.id !== hit.id || row.retrieved !== hit.retrieved || !row.saved)
    return miss("snapshot-changed",read.now);
  const evidence = await diagnose(plan,row,read.now);
  signal.throwIfAborted();
  if (!evidence.acquisition || evidence.reasons.includes("spatial-gap") || evidence.reasons.includes("expired"))
    return { ...miss("snapshot-incompatible",read.now), reasons:evidence.reasons };
  return { ...scope(plan,read.now),preflight, ...evidence,
    cache:hit.projected ? "projected" as const : "exact" as const };
}

export type PlanningWeather = Awaited<ReturnType<typeof lookup>>;

/** Explicit owner action only. No spending capability until qualification. */
export function acquisitionDecision(view: PlanningWeather, action: "acquire" | "refresh", consent: boolean) {
  return { action, allowed:false as const,
    reason:consent === true ? view.preflight.downloadBlockedBy : "consent-required" };
}

/** One owner workspace. Identical concurrent inspections share one read.
 * Superseding an inspection discards its result even during digest validation. */
export function weatherSession(cache: CacheReader) {
  let active: { key:string; controller:AbortController; result:Promise<PlanningWeather> } | undefined;
  function cancel() {
    active?.controller.abort();
    active = undefined;
  }
  function inspect(input: Inquiry): Promise<PlanningWeather> {
    let plan;
    try { plan = prepare(input); }
    catch (error) { cancel(); return Promise.reject(error); }
    const key = JSON.stringify(plan);
    if (active?.key === key) return active.result;
    cancel();
    const controller = new AbortController();
    const aborted = new Promise<never>((_,reject) => {
      controller.signal.addEventListener("abort",() => reject(controller.signal.reason),{ once:true });
    });
    const result = Promise.race([lookup(cache,plan,controller.signal),aborted]).finally(() => {
      if (active?.controller === controller) active = undefined;
    });
    active = { key,controller,result };
    return result;
  }
  // An area has no route edges and asks only for the two descriptive layers.
  function inspectPoints(points: WeatherRequest["points"], first: number, last: number, signal: AbortSignal) {
    return lookup(cache, { request: { points, currents: false, ensemble: false, window: true },
      first, last, edges: [], marginM: 150 }, signal);
  }
  return { inspect, inspectPoints, cancel };
}
