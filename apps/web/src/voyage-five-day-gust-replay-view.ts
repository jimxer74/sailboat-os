import { cacheAge } from "./ionian-forecast";
import { runFiveDayGustReplay, type FiveDayGust, type FiveDayReport, type FiveDayRow } from "./voyage-five-day-gust-replay";
import type { Passage } from "./voyage-reassessment";

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";

function outcome(row: FiveDayRow) {
  if (row.arrivalUtc !== undefined) return "Completed · arrives " + utc(row.arrivalUtc);
  return (row.status === "failed" ? "Failed" : "Unknown") + " · " + row.reason +
    (row.tripRule ? " (your trip setting)" : "") + " · leg " + row.leg + " · arrival Unknown";
}

function gust({ peakKn, seenKn, covered, required, reason }: FiveDayGust) {
  const counts = required ? " · " + covered + "/" + required + " cell-hours" : "";
  if (peakKn !== undefined) return peakKn.toFixed(1) + " kn" + counts;
  return "Unknown · " + reason + counts + (seenKn === undefined ? "" : " · highest sampled " + seenKn.toFixed(1) + " kn");
}

export function renderFiveDayReport(doc: Document, body: HTMLElement, passage: Passage, report: FiveDayReport, now: number) {
  body.replaceChildren();
  const line = (tag: string, text: string) => {
    const element = doc.createElement(tag);
    element.textContent = text;
    body.append(element);
    return element;
  };
  line("p", passage.card.label + " · leaves " + utc(Date.parse(passage.card.leaveUtc)));
  if (report.status === "unavailable") {
    line("p", "Unknown · " + report.reason);
    return;
  }
  line("p", "What-if changes to the downloaded forecast, not predictions. Each one replays the same track from the same departure.");
  const table = doc.createElement("table");
  table.setAttribute("aria-label", "Five-day sensitivity scenarios for the selected passage");
  const names = ["Scenario", "Result", "Gust peak, original times", "Gust peak, retimed"];
  const row = (texts: string[], header = false) => {
    const tr = doc.createElement("tr");
    for (const [i, text] of texts.entries()) {
      const cell = doc.createElement(header || !i ? "th" : "td");
      cell.setAttribute(header || !i ? "scope" : "data-label", header ? "col" : i ? names[i] : "row");
      cell.textContent = text;
      tr.append(cell);
    }
    table.append(tr);
    return tr;
  };
  row(names, true);
  for (const scenario of report.rows) {
    const tr = row([scenario.label, outcome(scenario), gust(scenario.original), gust(scenario.retimed)]);
    tr.setAttribute("data-scenario", scenario.id);
    tr.setAttribute("data-status", scenario.status);
  }
  body.append(table);
  line("p", "Source: Open-Meteo / DWD ICON Global wind and gusts, GWAM waves, CC BY 4.0. Retrieved " + utc(report.retrieved) + ", " +
    Math.max(0, Math.floor((now - report.retrieved) / 60000)) + " min old when calculated. Hourly values end " + utc(report.horizon) +
    ". Later hourly values may be interpolated. Model issue time unknown.");
  line("small", "Uses this plan's forecast, not a later refresh. Gusts are preceding-hour maxima at sampled points. Conditions between samples are unknown. " +
    (report.currents ? "Currents are not changed or shifted in any scenario. " : "") +
    "Trip settings are not vessel limits, and no gust limit is checked. Completed does not mean safe. Route options and their order are not affected.");
}

function after(ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

/** Collapsed panel for the selected passage. Calculated only while open, and never downloads. */
export function fiveDayGustPanel(doc: Document, selected: () => Passage | undefined, now: () => number, schedule = after) {
  const element = doc.createElement("details");
  element.className = "desktop-gust-replay";
  element.hidden = true;
  const summary = doc.createElement("summary");
  summary.textContent = "Weather what-ifs · experimental five-day forecast sensitivity";
  const body = doc.createElement("div");
  element.append(summary, body);
  let shown: Passage | undefined;
  let stopTimer: (() => void) | undefined;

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
    element.open = false;
    element.hidden = true;
  }
  /** Departure and forecast expiry both end a result, including after the computer slept. */
  function recheck() {
    if (doc.hidden || !shown) return;
    clear();
    sync();
  }
  function sync() {
    const passage = selected();
    if (!passage) return reset();
    element.hidden = false;
    if (shown && shown.route === passage.route && shown.context === passage.context && shown.weather === passage.weather &&
        shown.card.id === passage.card.id && shown.card.leaveUtc === passage.card.leaveUtc) return;
    clear();
    if (!element.open) return;
    const time = now();
    const report = runFiveDayGustReplay(passage, time);
    shown = passage;
    renderFiveDayReport(doc, body, passage, report, time);
    if (report.status !== "ready") return;
    const until = Math.min(Date.parse(passage.card.leaveUtc) + 1, report.retrieved + cacheAge);
    stopTimer = schedule(Math.max(0, until - time), recheck);
    doc.addEventListener("visibilitychange", recheck);
    doc.defaultView?.addEventListener("pageshow", recheck);
  }
  element.addEventListener("toggle", () => {
    if (element.open) sync();
    else clear();
  });
  return { element, sync, reset };
}
