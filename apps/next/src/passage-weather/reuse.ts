import { hour, type Cohort } from "./cohort.js";
import { estimate, type WaterCheck } from "./estimate.js";
import type { Constraints } from "../passage-timing/schedule.js";

type Result = ReturnType<typeof estimate>;
export const cutoff = (c: Cohort, hours: number) => Math.min(c.expiresAt,c.retrieved+hours*hour);
export function ageOf(retrieved:number, now:number) {
  const minutes = Math.floor((now-retrieved)/60000);
  if (minutes < 0) return "clock changed";
  if (minutes < 1) return "just now";
  return (minutes >= 60 ? Math.floor(minutes/60)+" h " : "") + minutes%60+" min ago";
}

/** Rank complete coverage ahead of a newer unrelated or incomplete download.
 * No run-equivalence assertion is available for ordinary playback receipts.
 * Only one actual acquisition can back the whole comparison, even if another
 * acquisition happens to fill exactly the missing spans or hours. */
export function resolveLocal(
  route: Parameters<typeof estimate>[0], rows:Cohort[], now:number, hours:number,
  constraints:Constraints, criteria:Parameters<typeof estimate>[4], water:WaterCheck,
) {
  let best:Result|null=null;
  let bestScore=-1;
  for (const c of [...rows].sort((a,b)=>b.retrieved-a.retrieved)) {
    if (c.historical || now < c.retrieved || now < c.assessedAt || now >= cutoff(c,hours)) continue;
    const trial=estimate(route,c,now,constraints,criteria,water);
    const complete=trial.samples.filter(s=>s.estimate);
    const starts=new Set(complete.map(s=>s.departure)).size;
    const score=starts*1000 + (route.edges.length-trial.missing);
    if (score>bestScore) { best=trial; bestScore=score; }
  }
  return best;
}

/** Recovery is an explicit new calculation. Turning the clock back or
 * increasing the setting must never revive an invalidated result. */
export function validity(c:Cohort, hours:number, now:number, previous:number, departure?:number) {
  if (c.historical) return null;
  if (now < previous || now < c.assessedAt || now < c.retrieved) return "Clock changed";
  if (now >= cutoff(c,hours)) return "Expired forecast";
  if (departure !== undefined && now >= departure) return "Departure passed";
  return null;
}
