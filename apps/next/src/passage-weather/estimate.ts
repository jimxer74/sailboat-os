import { distanceM, type Place } from "../angle.js";
import { PASSAGE } from "../sail-configurations.js";
import { estimatePaths } from "../passage-planning/index.js";
import { estimateSchedule, type Constraints } from "../passage-timing/schedule.js";
import type { Conditions, Criteria } from "../weather-window/index.js";
import { hour, type Cohort, type Demand } from "./cohort.js";
import type { Point } from "./index.js";

type Position = readonly [number, number];
type Frame = { project(p: Position): Place; geographic(p: Place): Position };
type Path = { id: string; places: readonly Position[] };
type Edge = { id: string; from: Place; to: Place; eligibility: "allowed" };
const point = ([longitude,latitude]: Position): Point => ({ latitude, longitude });
const position = (p: Point): Position => [p.longitude,p.latitude];
const ceil = (t: number) => Math.ceil(t / hour) * hour;

/** Input paths have already passed the geographic search, including detours.
 * Split into short sampling spans, preserving every turn and occurrence. */
export function corridorOf(frame: Frame, revision: string, ways: readonly Path[]) {
  if (!ways.length || ways.length > 3) throw RangeError("Choose one to three checked paths");
  const edges: Edge[] = [];
  const first = ways[0]!.places;
  const origin = frame.project(first[0]!), destination = frame.project(first.at(-1)!);
  if (!distanceM(origin,destination)) throw RangeError("Choose distinct endpoints");
  const samples = [origin,destination];
  let longest = 0;
  let fixedCount = 0;
  const paths = ways.map(({ id,places }) => {
    const ids: string[] = [];
    let metres = 0;
    let a = frame.project(places[0]!);
    if (distanceM(a,origin) || places.length > 13) throw RangeError("Unsupported path");
    for (const p of places.slice(1)) {
      const b = frame.project(p), length = distanceM(a,b);
      const n = Math.ceil(length / 8000);
      if (!Number.isFinite(n) || !n || ids.length + n > 12) throw RangeError("This path needs more than 12 weather spans of up to 8 km. Try a shorter leg.");
      let from = a;
      for (let i=1; i<=n; i++) {
        const to: Place = i === n ? b : [a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n];
        const key = String(edges.length);
        edges.push({ id:key, from, to, eligibility:"allowed" });
        ids.push(key);
        if (!samples.some(other => distanceM(other,to) < 4000)) samples.push(to);
        from = to;
      }
      a = b;
      metres += length;
    }
    if (distanceM(a,destination)) throw RangeError("Inconsistent destination");
    longest = Math.max(longest,metres/1852);
    if (!fixedCount) fixedCount = samples.length;
    return { id, edges:ids };
  });
  const points = samples.map(p => point(frame.geographic(p).map(v => Number(v.toFixed(5))) as [number,number]));
  if (points.length > 16) throw RangeError("This route needs more than 16 forecast points. Try a shorter leg.");
  return { frame,revision,points,fixedCount,longest,edges,paths,origin,destination };
}
type Corridor = ReturnType<typeof corridorOf>;

/** Allow 2 kn for sizing only. The actual engine stops at missing coverage. */
export function demandForRoute(route: Corridor, now: number, bounds: Constraints, archive: string | null): Demand {
  const first = Math.max(ceil(now),bounds.earliestDeparture ?? 0);
  const latest = Math.min(bounds.latestDeparture ?? first + 12*hour, bounds.latestArrival ?? Infinity);
  if (latest < first || latest - first > 47*hour) throw RangeError("Choose up to 48 future departure hours");
  return { points:route.points, revision:route.revision, archive, first:Math.floor(first/hour)*hour,
    last:ceil(latest + (route.longest/2 + 1)*hour) };
}

type Pair = Cohort["pairs"][number];
type Cell = Pair["wind"];
const value = (c: Cell, name: string, i: number) => c.fields.find(f => f.name === name)?.values[i] ?? null;
function average(cell: Cell, name: string, i: number, max: number) {
  const a = value(cell,name,i), b = value(cell,name,i+1);
  return a !== null && b !== null && a >= 0 && b >= 0 && a <= max && b <= max ? Number(((a+b)/2).toFixed(6)) : null;
}
function direction(cell: Cell, name: string, i: number) {
  const a = value(cell,name,i), b = value(cell,name,i+1);
  if (a === null || b === null || a < 0 || a > 360 || b < 0 || b > 360) return null;
  const delta = (b-a+540)%360-180;
  return Math.abs(delta) >= 120 ? null : (a+delta/2+360)%360;
}

/** One actual point pair for the entire span. No switching receipts, copying
 * a neighbouring hour across gaps, or assigning gust/period semantics. */
function intervals(pair: Pair, segmentId: string): Conditions[] {
  const { valid,wind,waves } = pair;
  return valid.flatMap((from,i) => {
    if (valid[i+1] !== from+hour) return [];
    const windKn = average(wind,"wind_speed_10m",i,200);
    const windFromDeg = direction(wind,"wind_direction_10m",i);
    const waveM = average(waves,"wave_height",i,40);
    const waveFromDeg = direction(waves,"wave_direction",i);
    if (windKn === null || windFromDeg === null || waveM === null || waveFromDeg === null) return [];
    return [{ segmentId,from,until:from+hour,windKn,windFromDeg,waveM,waveFromDeg,gustKn:null,periodS:null }];
  });
}

export type WaterCheck = (a: Position, b: Position) => boolean;
function support({ frame }: Corridor, edge: Edge, pairs: Pair[], water: WaterCheck, usable: Map<Pair,number>) {
  const ends = [edge.from,edge.to];
  const distance = (p: Point) => Math.max(...ends.map(e => distanceM(e,frame.project(position(p)))));
  const ranked = pairs.map(pair => {
    const wind = distance(pair.wind.returned), wave = distance(pair.waves.returned), request = distance(pair.requested);
    return { pair, wind, wave, request, score:Math.max(wind/12000, wave/24000, request/12000) };
  }).sort((a,b) => a.score-b.score);
  const mid: Place = [(edge.from[0]+edge.to[0])/2,(edge.from[1]+edge.to[1])/2];
  const matched = [...ranked].sort((a,b)=>usable.get(b.pair)!-usable.get(a.pair)!).find(({ pair, score }) => score <= 1 && [pair.wind.returned,pair.waves.returned,pair.requested].every(p =>
    [edge.from,mid,edge.to].every(q => water(frame.geographic(q),position(p)))));
  if (matched) return { pair:matched.pair, reason:null, distanceGap:false };
  const best = ranked[0];
  const km = (m:number) => (Math.ceil(m/100)/10) + " km";
  const reason = !best ? "No corresponding wind and wave points" : best.score <= 1 ?
    "A water connection to the forecast points could not be verified" :
    [best.wind > 12000 && "Wind point " + km(best.wind) + " away (maximum 12 km)",
     best.wave > 24000 && "Wave point " + km(best.wave) + " away (maximum 24 km)",
     best.request > 12000 && "Requested point " + km(best.request) + " away (maximum 12 km)"].filter(Boolean).join(", ");
  return { pair:null, reason, distanceGap:!!best && best.score > 1 };
}

export function estimate(route: Corridor, cohort: Cohort, now: number, constraints: Constraints,
    criteriaInput: Omit<Criteria,"revision">, water: WaterCheck) {
  const { id, sha256, retrieved, expiresAt, historical } = cohort;
  if (cohort.basis !== "experimental-point-estimate" || cohort.routeEligible !== false || !/^[0-9a-f]{64}$/.test(sha256) ||
      typeof historical !== "boolean" || !Number.isSafeInteger(retrieved) || !Number.isSafeInteger(now) || retrieved > now || expiresAt !== retrieved+6*hour || !historical && now >= expiresAt)
    throw RangeError("Forecast not current or invalid");
  const asOf = historical ? retrieved : now;
  const demand = demandForRoute(route,asOf,constraints,historical ? id : null);
  // Prefer complete hourly evidence among spatially eligible cells only.
  const usable = new Map(cohort.pairs.map(pair => [pair, intervals(pair,"")
    .filter(t=>t.from>=demand.first && t.until<=demand.last).length]));
  const used = new Map<string,Pair>();
  const gaps: string[] = [];
  // A single cell need not cover both ends if two water-connected cells
  // overlap ON the track. Never substitute one cell across an unsupported gap.
  // Keep the original request, path, time checks and twelve-span engine cap.
  const edges: Edge[] = [];
  const paths = route.paths.map(path => ({...path,edges:[...path.edges]}));
  for (const edge of route.edges) {
    const { pair,reason,distanceGap } = support(route,edge,cohort.pairs,water,usable);
    if (pair) {
      edges.push(edge);
      used.set(edge.id,pair);
      continue;
    }
    const owner = paths.find(p=>p.edges.includes(edge.id))!;
    if (owner.edges.length < 12 && distanceGap) {
      // Prefer balanced cuts. Split once, only when BOTH pieces pass independently.
      for (const part of [4,3,5,2,6,1,7]) {
        const mid: Place = [edge.from[0]+(edge.to[0]-edge.from[0])*part/8,
          edge.from[1]+(edge.to[1]-edge.from[1])*part/8];
        const left = {...edge,to:mid}, right = {...edge,id:edge.id+"b",from:mid};
        const a = support(route,left,cohort.pairs,water,usable).pair;
        if (!a) continue;
        const b = support(route,right,cohort.pairs,water,usable).pair;
        if (!b || a === b) continue;
        owner.edges.splice(owner.edges.indexOf(edge.id),1,left.id,right.id);
        edges.push(left,right);
        used.set(left.id,a);
        used.set(right.id,b);
        break;
      }
    }
    if (!used.has(edge.id)) {
      edges.push(edge);
      const path = route.paths.find(p => p.edges.includes(edge.id))!;
      const index = route.paths.indexOf(path);
      const [lon,lat] = route.frame.geographic(edge.to);
      gaps.push((index ? "Detour " + index : "Fixed route") + ", span " + (path.edges.indexOf(edge.id)+1) +
        " ending at " + lat.toFixed(3) + ", " + lon.toFixed(3) + ". " + reason + ".");
    }
  }
  const field = [...used].flatMap(([id,pair]) => intervals(pair,id));
  const starts = new Set(route.paths.map(path => path.edges[0]!));
  const times = [...new Set(field.filter(row => starts.has(row.segmentId)).map(row => row.from))].sort((a,b) => a-b);
  const search = estimateSchedule(asOf,{ revision:sha256, receivedAt:retrieved,expiresAt,
    intervals:times.map(from => ({ from,until:from+hour })) },
    { ...constraints, earliestDeparture:Math.max(demand.first,constraints.earliestDeparture ?? 0), latestDeparture:constraints.latestDeparture ?? Math.max(demand.first,constraints.earliestDeparture ?? 0)+12*hour });
  const model = { revision:"provisional-B-D-motor6-v1", current:{ speedKn:0,towardDeg:0 },
    propulsion:{ kind:"sail-only" as const }, polar:null };
  const criteria = { ...criteriaInput, revision:"experimental-limits" };
  const { origin,destination } = route;
  const identity = JSON.stringify([route.revision,edges,paths,criteria,model.revision,id,sha256,retrieved,historical,constraints]);
  const revision = "points-"+sha256;
  const samples = !search.departures.length ? [] : estimatePaths({
    now:asOf, departures:search.departures, model, criteria, sails:PASSAGE,
    forecast:{ kind:"experimental-point-estimate", routeEligible:false, routeRevision:revision,
      receivedAt:retrieved,expiresAt,intervals:field },
    corridor:{ kind:"checked-geography",revision,origin,destination,edges,paths },
  }).map(s => ({ ...s, id:JSON.stringify([identity,s.pathId,s.departure,s.strategy]), reserves:null }));
  return { samples,search,model,criteria,used,field,cohort,asOf,routeRevision:identity,
    gaps, missing:gaps.length, splits:edges.length-route.edges.length, routeEligible:false as const };
}
