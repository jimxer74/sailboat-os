import { hour } from "./ionian-forecast";
import type { forecastHistory, HistoryReport } from "./voyage-forecast-history";
import type { Passage } from "./voyage-reassessment";

type Ready = Extract<HistoryReport, { status: "ready" }>;
type Row = Ready["plan"]["row"];

const utc = (ms: number, length = 16) => new Date(ms).toISOString().slice(0, length).replace("T", " ") + " UTC";
const sources = { primary: "new download", paired: "new download", cached: "saved forecast", retained: "saved forecast, refresh incomplete" };
const verdicts = { review: "Review required", "no-change": "No material change detected", "not-assessed": "Not assessed · review required" };

function age(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return minutes < 60 ? minutes + " min old" : Math.floor(minutes / 60) + " h " + minutes % 60 + " min old";
}

function change(from: number | undefined, to: number | undefined, digits: number, unit: string) {
  if (from === undefined || to === undefined) return "—";
  const delta = +(to - from).toFixed(digits);
  return (delta > 0 ? "+" : "") + delta.toFixed(digits) + unit;
}

const completeGust = (row: Row) => row?.complete ? row.retimedPeakKn : undefined;

function metrics(midnight: number) {
  return [
    { name: "Peak wind", digits: 1, unit: " kn", value: (row: Row) => row?.peakSustainedKn },
    // A partial sample is shown as such and never compared.
    { name: "Sampled gust", digits: 1, unit: " kn", value: completeGust,
      text: (row: Row) => row?.retimedPeakKn === undefined ? "Unknown" : row.retimedPeakKn.toFixed(1) + " kn" + (row.complete ? "" : " (partial)") },
    { name: "Peak waves", digits: 1, unit: " m", value: (row: Row) => row?.peakHsM },
    { name: "Arrival", digits: 0, unit: " min", value: (row: Row) => row?.arrival === undefined ? undefined : row.arrival * 60,
      text: (row: Row) => row?.arrival === undefined ? "Unknown" : utc(midnight + Math.round(row.arrival * hour)) },
  ];
}

export function renderForecastHistory(doc: Document, body: HTMLElement, passage: Passage, report: HistoryReport, now: number) {
  body.replaceChildren();
  const add = (parent: Element, tag: string, text: string) => {
    const element = doc.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  };
  add(body, "p", passage.card.label + " · leaves " + utc(Date.parse(passage.card.leaveUtc)));
  if (report.status !== "ready") add(body, "p", "Unknown · " + report.reason);
  for (const issue of report.outstanding) add(body, "p", "Unresolved · " + issue + " (your trip settings)").className = "desktop-history-breach";
  if (report.status !== "ready") return;

  if (!report.later.length) add(body, "p", "No later forecast kept yet. Use Refresh and compare forecast to add one.");
  if (report.dropped) add(body, "p", report.dropped + " older revision" + (report.dropped === 1 ? "" : "s") + " dropped to keep the latest " + report.later.length + ".");
  const columns = metrics(Math.floor(Date.parse(passage.card.leaveUtc) / (24 * hour)) * 24 * hour);
  const names = ["Forecast", ...columns.map(column => column.name), "Gust cell-hours", "Against the plan"];
  const table = doc.createElement("table");
  table.setAttribute("aria-label", "Forecast history for the selected passage, oldest first");
  const head = doc.createElement("tr");
  for (const name of names) add(head, "th", name).setAttribute("scope", "col");
  table.append(head);

  const entries = [report.plan, ...report.later];
  for (const [i, entry] of entries.entries()) {
    const tr = doc.createElement("tr");
    const { row } = entry;
    const cell = (text: string, name?: string, note?: string) => {
      const element = add(tr, name ? "td" : "th", text);
      element.setAttribute(name ? "data-label" : "scope", name ?? "row");
      if (note) add(element, "span", note);
    };
    cell(i ? "Revision " + (report.dropped + i) : "Plan forecast", undefined,
      "Retrieved " + utc(entry.retrieved, 19) + " · " + age(now - entry.retrieved) + " · " + sources[entry.source] +
      (entry.persistence ? " · " + entry.persistence : "") + (entry.acquisitionId ? " · " + entry.acquisitionId.slice(0, 8) : ""));
    // The revision before the oldest kept one is gone once any were dropped.
    const previous = i === 1 && report.dropped ? undefined : entries[i - 1]?.row;
    for (const { name, digits, unit, value, text } of columns) {
      const known = value(row);
      cell(text ? text(row) : known === undefined ? "Unknown" : known.toFixed(digits) + unit, name,
        i ? "vs plan " + change(value(report.plan.row), known, digits, unit) + " · vs previous " + change(value(previous), known, digits, unit) : undefined);
    }
    cell(row?.retimedRequired ? row.retimedCovered + "/" + row.retimedRequired : "Unknown", names[5]);
    if ("status" in entry) {
      const later = entry as Ready["later"][number];
      tr.setAttribute("data-status", later.status);
      cell(verdicts[later.status], names[6], later.reason);
    } else cell("Starting point", names[6], row?.limitation);
    table.append(tr);
  }
  body.append(table);

  if (report.notRetained.length) {
    add(body, "h4", "Refreshes not retained");
    const list = doc.createElement("ul");
    for (const { at, reason } of report.notRetained) add(list, "li", utc(at, 19) + " · not retained · " + reason);
    body.append(list);
    if (report.omitted) add(body, "p", report.omitted + " earlier not shown.");
  }
  add(body, "p", "Source: Open-Meteo / DWD ICON Global wind and gusts, GWAM waves, CC BY 4.0. Model issue time unknown. Ages as of " + utc(now) + ".");
  add(body, "small", "Experimental and advisory. Kept for this session only and not saved across restarts. Every forecast is replayed on the same route and departure, " +
    "so passing time alone is not shown as a change. Values are the unmodified forecast. The verdict also covers the what-if scenarios. " +
    "Sampled coverage is not continuous. Trip settings are not vessel limits. Nothing here is a passage clearance.");
}

function after(ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

/** Collapsed panel for the selected passage. Reads stored revisions and never downloads. */
export function forecastHistoryPanel(doc: Document, history: ReturnType<typeof forecastHistory>, selected: () => Passage | undefined,
    now: () => number, schedule = after) {
  const element = doc.createElement("details");
  element.className = "desktop-history";
  element.hidden = true;
  const summary = doc.createElement("summary");
  summary.textContent = "Forecast history · selected passage";
  const body = doc.createElement("div");
  element.append(summary, body);
  let shown: { passage: Passage; version: number; until: number } | undefined;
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
    history.reset();
    clear();
    element.open = false;
    element.hidden = true;
  }
  /** Ages, departure and expiry all move on while the page is hidden. */
  function recheck() {
    if (doc.hidden || !shown) return;
    clear();
    sync();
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
    const report = history.report(passage);
    renderForecastHistory(doc, body, passage, report, time);
    shown = { passage, version: history.version, until: report.status === "ready" ? report.until : Infinity };
    if (report.status !== "ready") return;
    stopTimer = schedule(Math.max(0, report.until - time), recheck);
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
