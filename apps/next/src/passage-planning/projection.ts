import type { Evidence } from "../evidence.js";
import type { PassagePlan } from "../scenario.js";
import { viewReserves } from "../passage-reserves.js";
import { viewResources, type ResourceRules } from "../resources.js";
import { searchPaths } from "./index.js";

/** Only simulation Evidence crosses this boundary. No access to Run or future scenario rows. */
export function projectRoutes(evidence: Evidence, rules: ResourceRules) {
  const { routePlanning: plan, now } = evidence;
  if (!plan || plan.enteredAt > now) return null;
  const { corridor, model, departures, criteria } = plan;
  // Import orders by issuance. Late delivery of an older run cannot replace a newer issue.
  const forecast = plan.forecasts.filter(f => f.receivedAt <= now).at(-1) ?? null;
  const result = searchPaths({ now, corridor, model, departures, criteria, forecast });
  return {
    ...result, method: "fictional-route-search" as const,
    ...routeResources(evidence,rules,plan,result),
    coordinates: "Local east/north metres only. No navigation clearance.",
    receivedRevision: forecast?.revision ?? null,
  };
}

/** Common reserve and identity adapter for an already evaluated search. */
export function routeResources(evidence: Evidence, rules: ResourceRules,
  plan: Pick<NonNullable<Evidence["routePlanning"]>, "enteredAt" | "supplies" | "model" | "criteria"> & { sails?: { burnLPerH?: number } },
  result: ReturnType<typeof searchPaths>) {
  const { model, criteria, supplies } = plan;
  const { now } = evidence;
  const { routeRevision } = result;
  const { water, fuel } = evidence.resources;
  const tanks = { ...evidence, resources: {
    energy: null, water: water && water.enteredAt <= now ? water : null,
    fuel: fuel && fuel.enteredAt <= now ? fuel : null,
  } };
  const current = viewResources(tanks,rules);
  const samples = result.samples.map(sample => {
    const id = JSON.stringify([routeRevision,model.revision,criteria.revision,sample.pathId,sample.departure,...("strategy" in sample && sample.strategy ? [sample.strategy] : [])]);
    const { estimate } = sample;
    if (!estimate || !supplies) return { ...sample, id, reserves: null };
    // This scenario explicitly assumes no additional engine use while waiting
    // or sailing. Null fuel assumptions never acquire an engine-hour estimate.
    const passage: PassagePlan = {
      enteredAt: plan.enteredAt, routeRevision, assumptionsRevision: model.revision, criteria,
      segments: sample.steps.map(s => ({
        id: s.segmentId, durationMinutes: (s.until - s.from) / 60_000, headingDeg: s.headingDeg,
        assumedSpeedKn: s.stwKn, propulsion: s.propulsion === "sail" ? "sail" as const : "motor" as const,
      })),
      supplies: {
        water: supplies.water, expiresAt: supplies.expiresAt,
        fuel: supplies.fuel?.engineHours === "modeled-motoring-only" ? {
          engineOffLPerDay: supplies.fuel.engineOffLPerDay,
          engineHoursUsual: estimate.engineH, engineHoursHigher: estimate.engineH,
        } : null,
      },
    };
    // The burn that came with the tank is for motoring. Beside the sails it is not known, so neither is what is left,
    // unless the strategies bring a figure of their own. It is never above the higher one that came with the tank.
    const { fuel: tank } = tanks.resources;
    const own = plan.sails?.burnLPerH;
    const engine = own === undefined ? null : { operatingPoint: "as the crew says, roughly", usualLPerH: own, higherLPerH: tank?.engine?.higherLPerH == null ? null : Math.max(own, tank.engine.higherLPerH) };
    const burning = tank && (own !== undefined || sample.steps.some(s => s.propulsion === "assisted")) ? { ...tanks, resources: { ...tanks.resources, fuel: { ...tank, engine } } } : tanks;
    return { ...sample, id, reserves: viewReserves(burning,passage,sample.departure,estimate.arrival,
      rules.staleAfterMs,estimate.engineH) };
  });
  return { samples, currentTanks: { water: current.water, fuel: current.fuel } };
}

export type RouteProjection = NonNullable<ReturnType<typeof projectRoutes>>;

/** Resolve both explicit choices in the same snapshot. Never substitute another departure. */
export function routePair(view: RouteProjection, leftId: string, rightId: string) {
  const find = (id: string) => view.samples.find(s => s.id === id) ?? null;
  return [find(leftId),find(rightId)] as const;
}
