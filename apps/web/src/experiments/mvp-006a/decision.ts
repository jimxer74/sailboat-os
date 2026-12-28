import type { ScenarioRow } from "../../voyage-gust-replay";
import type { Classification, MaterialThresholds, PlanStatus, SnapshotAssessment } from "./types";

type Assessment = Pick<SnapshotAssessment, "rows">;

type Row = SnapshotAssessment["rows"][number];

export function readings(row: Pick<Row, "peakSustainedKn" | "arrival" | "peakHsM"> & {
  retimedPeakKn?: number; retimedGust?: ScenarioRow["retimedGust"];
}) {
  return [["sustainedWindKn", row.peakSustainedKn], ["hsM", row.peakHsM],
    ["arrivalH", row.arrival], ["gustKn", row.retimedPeakKn ?? row.retimedGust?.peakKn]] as const;
}

export function classify(prior: Assessment | undefined, current: Assessment,
    thresholds: MaterialThresholds) {
  // A replay gap cannot clear a prior breach. Keep it separate from current observations.
  const unresolved = prior?.rows.flatMap(old => {
    const row = current.rows.find(candidate => candidate.scenario === old.scenario);
    return old.breaches.filter(b => !row?.breaches.includes(b) &&
      (row?.status !== "met" || (b === "gustKn" && !row.complete)))
      .map(b => old.scenario + " " + b);
  });
  function decision(classification: Classification, reason: string, row?: Row) {
    const summary = reason;
    if (unresolved?.length) reason += " Prior breach unresolved: " + unresolved.join(", ") + ".";
    const trigger = !!row;
    const plan: PlanStatus = !trigger ? "current" :
      classification === "unavailable-invalid-coverage" ? "outdated" : "superseded";
    return { classification, summary, reason, trigger, plan, affected: row && { scenario: row.scenario } };
  }
  let persistent: Row | undefined, incomplete: Row | undefined;
  let worse: Row | undefined, reduced: Row | undefined, improved: Row | undefined;
  for (const row of current.rows) {
    const old = prior?.rows.find(candidate => candidate.scenario === row.scenario);
    const fresh = row.breaches.find(b => !old?.breaches.includes(b));
    if (fresh) return decision("new-known-exceedance", row.scenario + " exceeds a constraint: " + fresh, row);
    if (row.breaches.length) persistent ??= row;
    if (!row.complete || (prior && (!old || old.coverageBasis !== row.coverageBasis || !old.complete))) incomplete ??= row;
    if (!old || old.status !== "met" || row.status !== "met") continue;
    const previous = new Map(readings(old));
    for (const [key, value] of readings(row)) {
      const before = previous.get(key);
      if (value === undefined || before === undefined || (key === "gustKn" && (!row.complete || !old.complete))) continue;
      const change = value - before;
      if (change > 0 && change >= thresholds[key]) worse ??= row;
      else if (change > 0) reduced ??= row;
      else if (change < 0 && -change >= thresholds[key]) improved ??= row;
    }
  }
  if (persistent) return decision("persistent-known-exceedance",
    persistent.scenario + " still exceeds " + persistent.breaches.join(", "), persistent);
  if (incomplete) return decision("unavailable-invalid-coverage",
    "Replay or sampled evidence is incomplete or incomparable. This is not a safety clearance.", incomplete);
  if (!prior) return decision("assessed-known-inputs", "Within sampled limits. This is not a safety clearance.");
  if (worse) return decision("material-deterioration", "Material deterioration in matched replay.", worse);
  if (reduced) return decision("reduced-margin", "A sampled margin narrowed below the material change threshold.", reduced);
  if (improved) return decision("material-improvement", "Material improvement requires review.", improved);
  return decision("unchanged-nonmaterial", "No adverse change in complete sampled evidence.");
}
