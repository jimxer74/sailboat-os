import { qualifyArchiveHour, type Point, type Snapshot } from "./index.js";

export const hour = 3600000;
export type Demand = { points: Point[]; first: number; last: number; archive: string | null; revision: string; local?: true; validityHours?: number };
export type Quote = { message: string; token: string | null; units: number; covered: number;
  first: number; last: number; until: number; cohort: Cohort | null; nearby?: Cohort[]; expired?: boolean };
export type Cohort = NonNullable<Awaited<ReturnType<typeof readCohort>>>;

/** Server only. Keep the receipt and actual returned coordinates, never join
 * receipts or upgrade source/issue/period/gust metadata. Only expose nearby
 * point pairs. Source URLs contain other private points and stay on disk. */
export async function readCohort(row: Required<Snapshot>, demand: Demand, now: number) {
  const historical = demand.archive !== null;
  if (!Number.isSafeInteger(now) || row.retrieved > now ||
      (historical ? demand.archive !== row.id : now >= row.retrieved + Math.min(6,demand.validityHours ?? 6) * hour)) return null;
  const midnight = Math.floor(row.retrieved / (24 * hour)) * 24 * hour;
  const checked = await qualifyArchiveHour(row, midnight);
  if (!("basis" in checked) || checked.basis !== "archive") return null;
  const [wind, waves] = checked.evidence;
  for (const layer of [wind, waves]) {
    if (!layer?.source || !layer.requestedModel || !layer.rows.length ||
        layer.problems.some(p => !["missing-run","missing-issue","returned-cell-offset","temporal-gap"].includes(p) &&
          !p.startsWith("missing:"))) return null;
    const seen = new Map<string,string>();
    for (const cell of layer.rows) {
      const key = JSON.stringify(cell.returned);
      const content = JSON.stringify([cell.valid,cell.fields]);
      if (seen.has(key) && seen.get(key) !== content) return null;
      seen.set(key,content);
    }
  }
  const pairs = [];
  for (const w of wind!.rows) {
    const m = waves!.rows.find(c => c.index === w.index);
    if (!m || JSON.stringify(w.valid) !== JSON.stringify(m.valid) ||
        !demand.points.some(p => Math.abs(p.latitude - w.requested.latitude) < .16 &&
          Math.abs(p.longitude - w.requested.longitude) < .30)) continue;
    const cells = [w,m].map(({ returned, fields, run }) => ({ returned, fields, run }));
    pairs.push({ requested:w.requested, valid:w.valid, wind:cells[0]!, waves:cells[1]! });
  }
  if (!pairs.length) return null;
  const { id, sha256, retrieved, expiresAt } = checked;
  return { id, sha256, retrieved, expiresAt, assessedAt: now, historical,
    issuedAt:null, routeEligible:false as const, pairs, basis:"experimental-point-estimate" as const };
}
