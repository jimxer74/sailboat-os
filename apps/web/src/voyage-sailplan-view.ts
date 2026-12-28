import { sailInventory, sailplanComparison, type PlanResult, type SailplanComparison, type SailplanLeg, type WindAt } from "./voyage-sailplan";
import type { ResultCard } from "./voyage-wizard-results";

const reasons: Record<string, string> = {
  "configuration envelope": "wind outside the placeholder range",
  "transition envelope": "wind outside the placeholder range during a change",
  "missing sailing weather": "forecast missing",
  "missing transition weather": "forecast missing during a change",
  "unsupported polar conditions": "wind not covered by the placeholder table",
  "fixture horizon ended": "passage longer than 48 hours",
  "no modeled progress": "no speed in the placeholder table",
  "search budget exhausted": "too many combinations to check",
};

const duration = (minutes: number) => Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";
const stamp = (utcMs: number) => new Date(utcMs).toISOString().slice(5, 16).replace("T", " ") + " UTC";

function describe(result: PlanResult) {
  if (result.status !== "complete")
    return (result.status === "unknown" ? "Unknown" : "Not usable for the whole passage") + " · " + (reasons[result.reason] ?? result.reason);
  return duration(result.minutes) + (result.changes
    ? " · " + result.changes + " sail change" + (result.changes === 1 ? "" : "s") + ", " + result.changeMinutes + " min" : "");
}

/** Repaints are frequent, so each route is compared once per forecast. */
const memo = new WeakMap<SailplanLeg[], { windAt: WindAt | undefined; comparison: SailplanComparison }>();
let expanded = false;

/** Collapsed panel under the selected route. Compared only once opened. Advisory only. */
export function renderSailplans(doc: Document, card: ResultCard, windAt: WindAt | undefined): HTMLElement {
  const root = doc.createElement("details");
  root.className = "wz-sailplan";
  const add = (tag: string, text: string, parent: Element = root) => {
    const el = doc.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  add("summary", "Sailplans · placeholder speeds, not HR38 data");
  const body = doc.createElement("div");
  root.append(body);

  function fill() {
    if (body.childElementCount) return;
    add("p", "Boat speeds, wind ranges and sail-change times here are invented placeholders. This shows how the comparison works. Do not use it to choose sails.", body).className = "wz-sailplan-warning";
    add("h4", "Sails aboard", body);
    const inventory = doc.createElement("ul");
    for (const item of sailInventory) add("li", item, inventory);
    body.append(inventory);

    const legs = card.sailplanLegs!;
    let entry = memo.get(legs);
    if (!entry || entry.windAt !== windAt)
      memo.set(legs, entry = { windAt, comparison: sailplanComparison({ legs, positions: card.positions, leaveUtc: card.leaveUtc }, windAt) });
    const { comparison } = entry;
    add("h4", "Time for this whole route", body);
    if (comparison.status === "unknown") {
      add("p", "Unknown · " + comparison.reason, body);
      return;
    }
    const table = doc.createElement("table");
    const row = (label: string, text: string) => {
      const tr = doc.createElement("tr");
      const th = add("th", label, tr);
      th.setAttribute("scope", "row");
      add("td", text, tr);
      table.append(tr);
    };
    for (const { label, result } of comparison.held) row(label + ", throughout", describe(result));
    row("Fastest plan checked", describe(comparison.fastest));
    row("Least sail handling", describe(comparison.fewestChanges));
    body.append(table);
    const { steps } = comparison.fastest;
    if (steps && steps.length > 1) {
      add("h4", "Changes in the fastest plan checked", body);
      const list = doc.createElement("ol");
      for (const step of steps) add("li", stamp(step.utcMs) + " · " + step.label +
        (step.changeMinutes ? " · " + step.changeMinutes + " min change" : " at departure"), list);
      body.append(list);
    }
    if (comparison.unchecked) add("p", "Some alternatives could not be checked, so a faster plan may exist.", body);
    if (comparison.motoredLegs) add("p", comparison.motoredLegs + " leg" + (comparison.motoredLegs === 1 ? " is" : "s are") +
      " planned with the engine and take" + (comparison.motoredLegs === 1 ? "s" : "") + " the same time in every row. Sails are not assessed there.", body);
    if (comparison.partlyMotoredLegs) add("p", comparison.partlyMotoredLegs + " leg" + (comparison.partlyMotoredLegs === 1 ? " uses" : "s use") +
      " the engine for part of the time in the route plan. Here they are compared under sail for the whole leg.", body);
    add("p", "Assumes a clear foredeck and all sails ready to use. Uses one wind position per leg, at its midpoint. Leaves out currents, waves, gusts, tacks and gybes. Route options and their order are not affected.", body);
  }

  root.addEventListener("toggle", () => {
    expanded = root.open;
    if (root.open) fill();
  });
  if (expanded) {
    root.open = true;
    fill();
  }
  return root;
}