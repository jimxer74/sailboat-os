import { runFiveDayGustReplay, type FiveDayReport, type FiveDayRow } from "./voyage-five-day-gust-replay";
import { reassessPassage, type Passage, type Revision } from "./voyage-reassessment";

type Ready = Extract<FiveDayReport, { status: "ready" }>;
export type RevisionRow = FiveDayRow & {
  /** Differences from the same scenario on the plan forecast. Absent unless both sides are complete. */
  change: { arrivalMin?: number; originalKn?: number; retimedKn?: number };
  /** Outcome on the plan forecast, when it differs. */
  planStatus?: FiveDayRow["status"];
};
export type RevisionReport =
  | { status: "unavailable"; reason: string }
  | (Omit<Ready, "rows"> & { rows: RevisionRow[] });

const difference = (from: number | undefined, to: number | undefined, scale = 1) =>
  from === undefined || to === undefined ? undefined : (to - from) / scale;

/**
 * Runs the unchanged five-day what-ifs on a later forecast already kept for this plan, on the same
 * route and departure. Without a revision it shows the plan forecast. Display only.
 */
export function replayRevision(passage: Passage, revision: Revision | undefined, now: number): RevisionReport {
  const plan = runFiveDayGustReplay(passage, now);
  if (!revision) return plan.status === "ready" ? { ...plan, rows: plan.rows.map(row => ({ ...row, change: {} })) } : plan;
  if (passage.route && passage.context) {
    // The forecast review also confirms that the revision is newer and uses the plan's cells.
    const checked = reassessPassage(passage, revision, now);
    if (!checked.next) return { status: "unavailable", reason: checked.reason };
  }
  const later = runFiveDayGustReplay({ ...passage, weather: { ...passage.weather, source: revision.source, forecasts: revision.forecasts } }, now);
  if (later.status !== "ready") return later;
  return { ...later, rows: later.rows.map(row => {
    const before = plan.status === "ready" ? plan.rows.find(candidate => candidate.id === row.id) : undefined;
    return { ...row, change: {
      arrivalMin: difference(before?.arrivalUtc, row.arrivalUtc, 60000),
      // peakKn exists only when every sampled cell-hour has a value.
      originalKn: difference(before?.original.peakKn, row.original.peakKn),
      retimedKn: difference(before?.retimed.peakKn, row.retimed.peakKn),
    }, ...(before && before.status !== row.status ? { planStatus: before.status } : {}) };
  }) };
}
