import { distanceM } from "../angle.js";
import { candidates, orderedRoute, type Position } from "../passage-geography/index.js";
import { bowM, intersects, landFrame, loadLand, within } from "../passage-geography/coast.js";
import { candidate } from "../passage-timing/index.js";
import type { Timed } from "../timing.js";
import type { SeaAt } from "../study.js";
import { boxOf } from "../study.js";
import { corridorOf } from "./estimate.js";
import { basisOf, assumptions, source, type Estimate, type Prepared } from "./panel.js";
import { hour } from "./cohort.js";

/** Only draw a forecast field at its own returned coordinate and valid hour.
 * A gust or period displayed here never enters the assessment. */
export function markers(result: Estimate): SeaAt[] {
  const rows = new Map<string, SeaAt>();
  for (const pair of new Set(result.used.values())) {
    for (const cell of [pair.wind,pair.waves]) {
      const { longitude,latitude } = cell.returned;
      const place: Position = [longitude,latitude];
      pair.valid.forEach((from,i) => {
        const key = JSON.stringify([place,from]);
        const field = (name:string) => cell.fields.find(f => f.name === name)?.values[i] ?? null;
        const row: SeaAt = rows.get(key) ?? { place,from,until:from+hour,windKn:null,windFromDeg:null,
          gustKn:null,waveM:null,waveFromDeg:null,periodS:null };
        const product = cell === pair.wind ? "wind" : "waves";
        row.product = row.product && row.product !== product ? "both" : product;
        if (cell === pair.wind) {
          row.windKn = field("wind_speed_10m");
          row.windFromDeg = field("wind_direction_10m");
          row.gustKn = field("wind_gusts_10m");
        } else {
          row.waveM = field("wave_height");
          row.waveFromDeg = field("wave_direction");
          row.periodS = field("wave_period");
        }
        rows.set(key,row);
      });
    }
  }
  return [...rows.values()];
}

export async function prepareRoute(points: readonly Position[], marginM: number,
    criteria: Prepared<Timed>["criteria"], signal: AbortSignal): Promise<Prepared<Timed>> {
  const g = await orderedRoute(points,marginM,{ signal });
  const { frame,route,revision } = g;
  if (!frame || !route) throw RangeError("No continuous route with known coastline. Check the points and margin.");
  const ways = [{ id:"fixed", places:[points[0]!,...route.edges.map(e => e.to)], nm:route.distanceNm }];
  let corridor = corridorOf(frame,revision,ways);
  const coast = await loadLand(frame,signal);
  if (!coast) throw RangeError("Coast unavailable.");
  const clear = (a:Position,b:Position) => {
    const pad = 2+marginM*(1+frame.stretch)+bowM(a,b);
    return within(a,frame.area,pad) && within(b,frame.area,pad) &&
      !intersects(frame.project(a),frame.project(b),coast.rings,pad);
  };
  if (points.length === 2 && !coast.missing.length) {
    const [a,b] = [points[0]!,points[1]!];
    const edges = candidates({ origin:a,destination:b,revision,marginM,dataset:frame.dataset,bounds:frame.area });
    for (let i=1;i<edges.length && ways.length<3;i+=2) {
      const mid = edges[i]!.to;
      if (JSON.stringify(ways[0]!.places[1]) === JSON.stringify(mid) || !clear(a,mid) || !clear(mid,b)) continue;
      const nm = (distanceM(frame.project(a),frame.project(mid))+distanceM(frame.project(mid),frame.project(b)))/1852;
      if (nm > 1.5*route.distanceNm) continue;
      const lane = { id:"lane-"+i,places:[a,mid,b],nm };
      // Optional lanes cannot disqualify an otherwise supported fixed route.
      try {
        corridor = corridorOf(frame,revision,[...ways,lane]);
        ways.push(lane);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
      }
    }
  }
  return {
    route:corridor, criteria,
    async water(signal) {
      const [w,s,e,n] = frame.area;
      const dx = .23 / Math.cos(Math.max(Math.abs(s),Math.abs(n))*Math.PI/180);
      const region = landFrame([w-dx,s-.23,e+dx,n+.23]);
      const land = region && await loadLand(region,signal);
      if (!land || !region || land.missing.length) throw RangeError("Incomplete coastal coverage around forecast points.");
      return (a,b) => within(a,region.area) && within(b,region.area) &&
        !intersects(region.project(a),region.project(b),land.rings,2+bowM(a,b));
    },
    project(result) {
      const { search, samples, criteria, model, routeRevision, asOf, cohort } = result;
      const basis = basisOf(cohort);
      const field = markers(result);
      const path = (id: string | null) => {
        const sample = samples.find(s => s.id === id);
        return ways.find(w => w.id === sample?.pathId)?.places.map(frame.project) ?? null;
      };
      return { state:"ready", way:revision, ordered:null, drawn:{ ways,states:g.eligibility,trouble:null },
        view:{ search,study:null,ordered:null,issue:null,actualCriteria:criteria,evaluated:search.searched,
          pathSearchTruncated:false,incomplete:true,
          candidates:samples.map(s => candidate(s,s.id,search.constraints.latestArrival)) },
        routes:{ samples, criteria, model, routeRevision, asOf, vintage:null, forecastIssue:null,
          actual:{ basis, chart(id,otherId) {
            const sample = samples.find(s => s.id === id);
            const route = path(id);
            if (!sample?.estimate || !route) return null;
            return { frame,land:coast.rings,known:boxOf(frame.area,frame),route,other:path(otherId),steps:sample.steps,field };
          } },
          names:Object.fromEntries(ways.map((w,i) => [w.id,i ? "Detour "+i : points.length>2 ? "Via waypoints" : "Shortest checked"])),
          notes:[basis,source,assumptions],unassessed:["Depth, clearance, tide, current, gusts, steepness, reserves and traffic"],
          receivedRevision:cohort.sha256,currentTanks:{water:null,fuel:null} },
      };
    },
  };
}
