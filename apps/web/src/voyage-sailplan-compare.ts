import type { SailplanComparison, Strategy } from "./voyage-sailplan";
import { describeStrategy } from "./voyage-sailplan-view";
import type { CompareRow } from "./voyage-wizard-compare";

export const sailplanSection = "Sailplans · invented placeholder speeds";

/**
 * Rows for the Compare dialog, one cell per option in the order given. Text only: no bars, no
 * best mark and no ranking, because the speeds are placeholders. Undefined means still calculating.
 */
export function sailplanRows(options: readonly (SailplanComparison | undefined)[]): CompareRow[] {
  const cells = (text: (comparison: Extract<SailplanComparison, { status: "compared" }>) => string) => options.map(option => ({
    text: !option ? "Calculating…" : option.status === "unknown" ? "Unknown · " + option.reason : text(option) }));
  const sails = ({ steps }: Strategy) => steps ? steps.map(step => step.label).join(" → ") : "Unknown";
  const row = (id: string, label: string, text: Parameters<typeof cells>[0]): CompareRow => ({ kind: "metric", id, label, cells: cells(text) });
  return [
    { kind: "section", id: "sailplans", label: sailplanSection },
    row("sail-fastest", "Fastest sailplan checked", c => describeStrategy(c.fastest) +
      (c.unchecked && c.fastest.status === "complete" ? " · some plans could not be checked" : "")),
    row("sail-fastest-sails", "Sails in that plan", c => sails(c.fastest)),
    row("sail-least", "Least sail handling", c => describeStrategy(c.fewestChanges)),
    row("sail-least-sails", "Sails in that plan", c => sails(c.fewestChanges)),
    row("sail-engine", "Legs with engine", c => c.motoredLegs || c.partlyMotoredLegs
      ? [c.motoredLegs && c.motoredLegs + " fully, at the planned time", c.partlyMotoredLegs && c.partlyMotoredLegs + " partly, compared under sail"]
        .filter(Boolean).join(" · ") : "None"),
  ];
}
