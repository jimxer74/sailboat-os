/**
 * The start time the crew chose to prepare for, seen with what is known now.
 *
 * It is a tentative choice from the passage idea, not a departure. It starts nothing, stops no alarm and changes no
 * advice. It is never moved to another time: when something it was chosen on has changed, it says so.
 */
import type { DepartureChoice, Evidence } from "./evidence.js";
import { summary, writeOver, type PassageHour, type PassageView } from "./passage.js";
import { writeArrival } from "./passage-reserves.js";

export type DepartureView = {
  choice: DepartureChoice | null;
  /** That start time as it is judged now, or null when it cannot be judged at all. */
  hour: PassageHour | null;
  /** unknown: it needs a review because something is missing, not because of something known. */
  status: "none" | "tentative" | "review" | "unknown";
  reasons: string[];
  /** Still possible, so the crew may stay with it after a look at what changed. */
  canKeep: boolean;
  earlier: PassageHour | null;
  later: PassageHour | null;
  /** What this start time asks for before leaving, from the evidence. */
  toSettle: string[];
};

const possible = ({ level }: PassageHour): boolean => level === "good" || level === "catch";
const hoursOf = (view: PassageView | null): PassageHour[] => view?.periods.flatMap(({ hours }) => hours) ?? [];

/** What the choice was based on, so that a later change in any of it can be told. */
export function chooseDeparture({ passage }: Evidence, view: PassageView, hour: PassageHour): DepartureChoice | null {
  if (!passage || !view.vintage || !possible(hour)) return null;
  const { routeRevision, assumptionsRevision, criteria } = view.plan;
  return { departure: hour.departure, candidateId: passage.id, routeRevision, assumptionsRevision, criteriaRevision: criteria.revision, forecastIssuedAt: view.vintage.issuedAt, result: summary(hour) };
}

export function viewDeparture({ passage, now }: Evidence, view: PassageView | null): DepartureView {
  const choice = passage?.chosen ?? null;
  if (!choice) return { choice, hour: null, status: "none", reasons: [], canKeep: false, earlier: null, later: null, toSettle: [] };

  const hours = hoursOf(view);
  const others = hours.filter(possible);
  const earlier = others.filter(({ departure }) => departure < choice.departure).at(-1) ?? null;
  const later = others.find(({ departure }) => departure > choice.departure) ?? null;
  const base = { choice, earlier, later };
  if (choice.departure < now) return { ...base, hour: null, status: "review", reasons: ["This time has passed"], canKeep: false, toSettle: [] };

  const reasons: string[] = [];
  if (view) {
    const { routeRevision, assumptionsRevision, criteria } = view.plan;
    if (choice.candidateId !== passage?.id) reasons.push("Chosen for another passage idea");
    if (choice.routeRevision !== routeRevision) reasons.push("The route has changed");
    if (choice.assumptionsRevision !== assumptionsRevision) reasons.push("What is assumed about speed or engine has changed");
    if (choice.criteriaRevision !== criteria.revision) reasons.push("Your limits have changed");
  }
  const hour = view?.vintage ? hours.find(({ departure }) => departure === choice.departure) ?? null : null;
  if (!hour) return { ...base, hour: null, status: "unknown", reasons: [...reasons, view?.vintage ? "The forecast does not reach this time" : view?.problem ?? "Not known"], canKeep: false, toSettle: [] };

  if (choice.forecastIssuedAt !== view!.vintage!.issuedAt) reasons.push("New forecast since you chose");
  if (hour.level === "none") reasons.push("Not possible any more", ...writeOver([hour]));
  else if (hour.level === "unknown") reasons.push(...hour.missing);
  else if (summary(hour) !== choice.result) reasons.push(`Changed: ${summary(hour).replace(/^(good|catch)(, )?/, "") || "within your limits, with room to spare"}`);
  const status = hour.level === "unknown" ? "unknown" : reasons.length ? "review" : "tentative";
  return { ...base, hour, status, reasons, canKeep: status === "review" && possible(hour), toSettle: hour.level === "none" ? [] : settle(hour) };
}

function settle({ reserves }: PassageHour): string[] {
  if (!reserves) return ["Water and fuel for the passage"];
  return (["water", "fuel"] as const).flatMap((name) => {
    const Name = name === "water" ? "Water" : "Fuel";
    if (writeArrival(reserves[name]).concern) return [`${Name}: where to refill, or how to use less`];
    return reserves[name].usual ? [] : [`${Name} on arrival`];
  });
}
