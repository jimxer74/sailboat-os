import type { FiveDayGust } from "./voyage-five-day-gust-replay";
import type { forecastHistory } from "./voyage-forecast-history";
import type { Passage, Revision } from "./voyage-reassessment";
import { replayRevision, type RevisionReport, type RevisionRow } from "./voyage-revision-gust-replay";

const utc = (ms: number, length = 16) => new Date(ms).toISOString().slice(0, length).replace("T", " ") + " UTC";

function age(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return minutes < 60 ? minutes + " min old" : Math.floor(minutes / 60) + " h " + minutes % 60 + " min old";
}

function outcome(row: RevisionRow) {
  if (row.arrivalUtc !== undefined) return "Completed · arrives " + utc(row.arrivalUtc);
  return (row.status === "failed" ? "Failed" : "Unknown") + " · " + row.reason +
    (row.tripRule ? " (your trip setting)" : "") + " · leg " + row.leg + " · arrival Unknown";
}

function gust({ peakKn, seenKn, covered, required, reason }: FiveDayGust) {
  const counts = required ? " · " + covered + "/" + required + " cell-hours" : "";
  if (peakKn !== undefined) return peakKn.toFixed(1) + " kn" + counts;
  return "Unknown · " + reason + counts + (seenKn === undefined ? "" : " · highest sampled " + seenKn.toFixed(1) + " kn (partial)");
}

function versus(change: number | undefined, digits: number, unit: string) {
  if (change === undefined) return "vs plan —";
  const rounded = +change.toFixed(digits);
  return "vs plan " + (rounded > 0 ? "+" : "") + rounded.toFixed(digits) + unit;
}

export function renderRevisionReport(doc: Document, body: HTMLElement, report: RevisionReport, isPlan: boolean, now: number) {
  body.replaceChildren();
  const add = (parent: Element, tag: string, text: string) => {
    const element = doc.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  };
  if (report.status === "unavailable") {
    add(body, "p", "Unknown · " + report.reason);
    return;
  }
  const table = doc.createElement("table");
  table.setAttribute("aria-label", "Sensitivity scenarios for the selected passage on the chosen forecast");
  const names = ["Scenario", "Result", "Gust peak, original times", "Gust peak, retimed"];
  const head = doc.createElement("tr");
  for (const name of names) add(head, "th", name).setAttribute("scope", "col");
  table.append(head);
  for (const row of report.rows) {
    const tr = doc.createElement("tr");
    tr.setAttribute("data-scenario", row.id);
    tr.setAttribute("data-status", row.status);
    add(tr, "th", row.label).setAttribute("scope", "row");
    const cell = (i: number, text: string, change: string) => {
      const td = add(tr, "td", text);
      td.setAttribute("data-label", names[i]);
      if (!isPlan) add(td, "span", change);
    };
    cell(1, outcome(row), versus(row.change.arrivalMin, 0, " min") + (row.planStatus ? " · " + row.planStatus + " on the plan forecast" : ""));
    cell(2, gust(row.original), versus(row.change.originalKn, 1, " kn"));
    cell(3, gust(row.retimed), versus(row.change.retimedKn, 1, " kn"));
    table.append(tr);
  }
  body.append(table);
  add(body, "p", "Source: Open-Meteo / DWD ICON Global wind and gusts, GWAM waves, CC BY 4.0. Retrieved " + utc(report.retrieved, 19) + ", " +
    age(now - report.retrieved) + " when calculated. Hourly values end " + utc(report.horizon) + ". Later hourly values may be interpolated. Model issue time unknown.");
  add(body, "small", "Experimental and advisory. What-if changes to a downloaded forecast, not predictions. Forecasts are kept for this session only. " +
    "Every forecast is replayed on the same route and departure, so passing time alone is not shown as a change. " +
    "Gusts are preceding-hour maxima at sampled points, and sampled coverage is not continuous. " +
    (report.currents ? "Weather 3 h earlier does not shift currents. " : "") +
    "Trip settings are not vessel limits, and no gust limit is checked. Nothing here is a passage clearance.");
}

function after(ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

/** Collapsed panel for the selected passage. Reads the kept forecasts and never downloads. */
export function revisionGustPanel(doc: Document, history: Pick<ReturnType<typeof forecastHistory>, "report" | "revisions" | "onChange" | "version">,
    selected: () => Passage | undefined, now: () => number, schedule = after) {
  const element = doc.createElement("details");
  element.className = "desktop-revision-replay";
  element.hidden = true;
  const summary = doc.createElement("summary");
  summary.textContent = "Weather what-ifs · later forecasts";
  const body = doc.createElement("div");
  element.append(summary, body);
  let shown: { passage: Passage; version: number; until: number } | undefined;
  let stopTimer: (() => void) | undefined;
  /** The skipper's choice by retrieval time, for one plan. Without one, the newest forecast shows. */
  let choice: { plan: Passage["weather"]; retrieved: number } | undefined;

  function clear() {
    stopTimer?.();
    stopTimer = undefined;
    shown = undefined;
    body.replaceChildren();
    doc.removeEventListener("visibilitychange", recheck);
    doc.defaultView?.removeEventListener("pageshow", recheck);
  }
  function reset() {
    clear();
    choice = undefined;
    element.open = false;
    element.hidden = true;
  }
  /** Ages, departure and expiry all move on while the page is hidden. */
  function recheck() {
    if (doc.hidden || !shown) return;
    clear();
    sync();
  }

  function render(passage: Passage, time: number) {
    const line = (text: string, className = "") => {
      const p = doc.createElement("p");
      p.textContent = text;
      if (className) p.className = className;
      body.append(p);
    };
    line(passage.card.label + " · leaves " + passage.card.leaveUtc.slice(0, 16).replace("T", " ") + " UTC");
    // The history decides what is still valid, and clears itself on expiry or departure.
    const state = history.report(passage);
    if (state.status !== "ready") line("Unknown · " + state.reason);
    for (const issue of state.outstanding) line("Unresolved · " + issue + " (your trip settings)", "desktop-revision-breach");
    if (state.status !== "ready") return Infinity;

    const { revisions, dropped } = history.revisions(passage);
    const options: { retrieved: number; name: string; revision?: Revision }[] = revisions.map((revision, i) => (
      { retrieved: revision.retrieved, name: "Revision " + (dropped + i + 1), revision })).reverse();
    options.push({ retrieved: state.plan.retrieved, name: "Plan forecast" });
    if (choice && choice.plan !== passage.weather) choice = undefined;
    const chosen = options.find(option => option.retrieved === choice?.retrieved) ?? options[0];
    const group = doc.createElement("div");
    group.className = "desktop-revision-choices";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Forecast to replay, newest first");
    for (const option of options) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = option.name + " · retrieved " + utc(option.retrieved, 19) + " · " + age(time - option.retrieved);
      button.setAttribute("data-retrieved", String(option.retrieved));
      button.setAttribute("aria-pressed", String(option === chosen));
      button.addEventListener("click", () => {
        choice = { plan: passage.weather, retrieved: option.retrieved };
        clear();
        sync();
        body.querySelector<HTMLElement>("[data-retrieved='" + option.retrieved + "']")?.focus();
      });
      group.append(button);
    }
    body.append(group);
    if (!revisions.length) line("No later forecast kept yet. Use Refresh and compare forecast to add one.");
    if (dropped) line(dropped + " older revision" + (dropped === 1 ? " is" : "s are") + " no longer kept.");
    const results = doc.createElement("div");
    body.append(results);
    renderRevisionReport(doc, results, replayRevision(passage, chosen.revision, time), !chosen.revision, time);
    return state.until;
  }

  function sync() {
    const passage = selected();
    if (!passage) return reset();
    element.hidden = false;
    const time = now();
    if (shown && shown.version === history.version && time < shown.until && shown.passage.route === passage.route &&
        shown.passage.context === passage.context && shown.passage.weather === passage.weather &&
        shown.passage.card.id === passage.card.id && shown.passage.card.leaveUtc === passage.card.leaveUtc) return;
    clear();
    if (!element.open) return;
    const until = render(passage, time);
    shown = { passage, version: history.version, until };
    if (until === Infinity) return;
    stopTimer = schedule(Math.max(0, until - time), recheck);
    doc.addEventListener("visibilitychange", recheck);
    doc.defaultView?.addEventListener("pageshow", recheck);
  }
  history.onChange(sync);
  element.addEventListener("toggle", () => {
    if (element.open) sync();
    else clear();
  });
  return { element, sync, reset };
}
