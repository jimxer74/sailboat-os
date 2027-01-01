import type { Evidence } from "../evidence.js";
import type { ResourceRules } from "../resources.js";
import { routeResources } from "../passage-planning/projection.js";
import { explore } from "./index.js";

/** One entered study, one clock snapshot and at most one received field.
 * No pending results are retained. Pass a signal to cancel superseded reads. */
export async function projectStudy(evidence: Evidence, rules: ResourceRules,
    options: { signal?: AbortSignal; asset?: null } = {}) {
  const { signal, asset } = options;
  signal?.throwIfAborted();
  const { now, geographicStudy } = evidence;
  if (!geographicStudy || geographicStudy.enteredAt > now) return null;
  const { forecasts, ...entered } = geographicStudy;
  const received = forecasts.filter(f => f.receivedAt <= now).at(-1);
  // Only tank evidence is used by routeResources. Avoid copying tracks, other
  // simulation history or unrelated forecasts across the async boundary.
  const snapshot = structuredClone({
    plan: entered, received, rules, water: evidence.resources.water, fuel: evidence.resources.fuel,
  });
  const tanks = { ...evidence, resources: { energy: null, water: snapshot.water, fuel: snapshot.fuel } };
  const { geography, criteria, model, departures, weatherBasis, sails } = snapshot.plan;
  const forecast = snapshot.received ? { ...snapshot.received, basis: weatherBasis } : null;
  const result = await explore({ geography, criteria, model, departures, now, forecast, ...(sails ? { sails } : {}) },asset,signal);
  signal?.throwIfAborted();
  const { samples, currentTanks } = routeResources(tanks,snapshot.rules,snapshot.plan,result);
  const edges = new Map(result.edges.map(edge => [edge.id,edge]));
  const paths = new Map(result.search.paths.map(path =>
    [path.id,path.edges.map(id => edges.get(id)!)]));
  return {
    ...result, method: "geographic-study" as const, currentTanks,
    crs: geography.crs, coordinates: "WGS84 longitude, latitude in degrees. No navigation clearance.",
    weatherBasis, receivedRevision: forecast?.revision ?? null,
    // The synthetic rows that the steps were worked out from. None once the vintage cannot be used.
    field: forecast && !result.forecastIssue ? forecast.intervals : [],
    samples: samples.map(sample => ({
      ...sample,
      // Scope IDs to this study and bind the actual lane geometry as well as
      // the engine's compact edge indices. A new vintage keeps the same ID.
      id: JSON.stringify(["geographic-study",sample.id,geography.dataset,geography.marginM,
        paths.get(sample.pathId)!.map(edge => edge.id)]),
      path: paths.get(sample.pathId)!,
      steps: sample.steps.map(step => ({
        ...step, startWgs84: result.frame.geographic(step.start), endWgs84: result.frame.geographic(step.end),
      })),
    })),
  };
}

export type StudyProjection = NonNullable<Awaited<ReturnType<typeof projectStudy>>>;

/** At most two original edges and 24 timed steps. No partial or expired overlay. */
export function studyOverlay(view: StudyProjection, id: string) {
  if (view.method !== "geographic-study" || view.crs !== "OGC:CRS84" ||
      view.weatherBasis !== "synthetic-whole-edge" || !view.coverage.rings) return null;
  const sample = view.samples.find(s => s.id === id);
  if (!view.vintage || !sample?.estimate) return null;
  return {
    id, asOf: view.asOf, crs: view.crs, weatherBasis: view.weatherBasis,
    vintage: view.vintage, coverage: view.coverage, unassessed: view.unassessed,
    limits: sample.limits, unknown: sample.unknown,
    edges: sample.path,
    steps: sample.steps.map(({ start, end, ...wgs84 }) => wgs84),
  };
}
