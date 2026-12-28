import { hour } from "./ionian-forecast";
import { reassessPassage, unresolvedReasons, type History, type Passage, type Review, type Revision } from "./voyage-reassessment";

const utc = (ms: number) => Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "Unknown";
const stamp = (value?: number) => value === undefined ? "Unknown" : new Date(value).toISOString().slice(0, 19).replace("T", " ") + " UTC";

export function renderReview(doc: Document, panel: HTMLElement, passage: Passage, report: Review) {
  const { card } = passage;
  const { prior, next } = report;
  panel.replaceChildren();
  panel.hidden = false;
  panel.dataset.status = report.status;
  function line(tag: string, text: string) {
    const element = doc.createElement(tag);
    element.textContent = text;
    panel.append(element);
  }
  line("h3", "Forecast change · " + (report.status === "no-change" ? "No material change detected" :
    report.status === "review" ? "Review required" : "Not assessed · review required"));
  line("p", "Prior plan · " + card.label + " · " + card.miles.toFixed(1) + " NM · " +
    utc(Date.parse(card.leaveUtc)) + " → " + utc(Date.parse(card.arriveUtc)));
  line("p", report.reason);
  for (const issue of report.outstanding) line("p", "Unresolved · " + issue);
  const table = doc.createElement("table");
  table.setAttribute("aria-label", "Selected passage forecast comparison");
  function row(name: string, a: string, b: string, change = "—", header = false) {
    const tr = doc.createElement("tr");
    for (const [i, text] of [name, a, b, change].entries()) {
      const cell = doc.createElement(header || !i ? "th" : "td");
      cell.textContent = text;
      tr.append(cell);
    }
    table.append(tr);
  }
  row("Baseline scenario", "Plan forecast", "Refresh", "Change", true);
  row("Retrieved", stamp(report.retrieved), stamp(report.updated));
  const midnight = Math.floor(Date.parse(card.leaveUtc) / (24 * hour)) * 24 * hour;
  function metric(label: string, a?: number, b?: number, comparable = true, arrival = false) {
    const value = (n?: number) => n === undefined ? "Unknown" : arrival ? utc(midnight + Math.round(n * hour)) : n.toFixed(1);
    const delta = comparable && a !== undefined && b !== undefined ? (b - a) * (arrival ? 60 : 1) : undefined;
    row(label, value(a), value(b), delta === undefined ? "—" :
      (delta > 0 ? "+" : "") + delta.toFixed(arrival ? 0 : 1) + (arrival ? " min" : ""));
  }
  metric("Peak wind (kn)", prior?.peakSustainedKn, next?.peakSustainedKn);
  const gust = (r?: typeof prior) => r?.retimedPeakKn === undefined ? "Unknown" :
    r.retimedPeakKn.toFixed(1) + (r.complete ? "" : " (partial)");
  if (prior?.complete && next?.complete) metric("Sampled gust (kn)", prior.retimedPeakKn, next.retimedPeakKn);
  else row("Sampled gust (kn)", gust(prior), gust(next));
  metric("Peak waves (m)", prior?.peakHsM, next?.peakHsM);
  metric("Arrival", prior?.arrival, next?.arrival, true, true);
  const coverage = (r?: typeof prior) => r?.retimedRequired ? r.retimedCovered + "/" + r.retimedRequired : "Unknown";
  row("Gust cell-hours", coverage(prior), coverage(next));
  panel.append(table);
  line("small", "Map and options still show the prior plan. Go Back to recalculate with a new download. " +
    "Stress cases are hypothetical. Sampled coverage is not continuous. Model issue time unknown. No passage clearance.");
}

function after(ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

// One plan forecast and at most one new revision for this results session.
export function reviewPanel(doc: Document, selected: () => Passage | undefined, now: () => number, schedule = after) {
  const element = doc.createElement("section");
  element.className = "desktop-review";
  element.setAttribute("aria-live", "polite");
  element.hidden = true;
  let request: AbortController | undefined;
  let plan: Passage["weather"] | undefined;
  let latest: Revision | undefined;
  let lastRetrieved = 0;
  let displayed: string | undefined;
  const unresolved = new Map<string, History>();
  let stopTimer: (() => void) | undefined;
  let departure: number | undefined;
  function stopWatching() {
    stopTimer?.();
    stopTimer = undefined;
    departure = undefined;
    doc.removeEventListener("visibilitychange", resume);
    doc.defaultView?.removeEventListener("pageshow", resume);
  }
  function resume() {
    if (!doc.hidden) sync();
  }
  function watch(leave: number) {
    stopWatching();
    if (!Number.isFinite(leave)) return;
    departure = leave;
    doc.addEventListener("visibilitychange", resume);
    doc.defaultView?.addEventListener("pageshow", resume);
    stopTimer = schedule(Math.max(0, leave - now() + 1), () => {
      if (now() <= leave) watch(leave);
      else sync();
    });
  }

  function reset() {
    stopWatching();
    request?.abort();
    request = undefined;
    plan = undefined;
    latest = undefined;
    displayed = undefined;
    lastRetrieved = 0;
    unresolved.clear();
    element.hidden = true;
    element.replaceChildren();
  }
  function show(passage: Passage, revision = latest) {
    const id = passage.card.id;
    const history = unresolved.get(id) ?? new Map<string, Set<string>>();
    unresolved.set(id, history);
    displayed = id;
    const time = now();
    const leave = Date.parse(passage.card.leaveUtc);
    const report = reassessPassage(passage, revision, time, history);
    if (leave >= time) watch(leave);
    else stopWatching();
    renderReview(doc, element, passage, report);
    return report;
  }
  function sync() {
    const passage = selected();
    if (!passage || passage.weather !== plan) reset();
    else if (!request && displayed && (displayed !== passage.card.id ||
        (departure !== undefined && now() > departure))) show(passage);
  }
  async function refresh() {
    const passage = selected();
    if (!passage?.weather.refreshForReview || request) return;
    plan = passage.weather;
    stopWatching();
    if (!passage.route || !passage.context || !(Date.parse(passage.card.leaveUtc) >= now())) {
      show(passage);
      return;
    }
    const controller = new AbortController();
    request = controller;
    element.hidden = false;
    element.dataset.status = "pending";
    element.textContent = "Refreshing the forecast for this track… The map still shows the prior plan.";
    latest = undefined;
    let candidate: Revision | undefined;
    try {
      const update = await passage.weather.refreshForReview(controller.signal);
      if (controller.signal.aborted) return;
      const retrieved = update.forecasts[0]?.retrieved;
      if (!update.forecasts.length) candidate = { source: update.source, forecasts: [], diagnostic: update.diagnostic };
      else if (retrieved > lastRetrieved && update.source !== "cached" && update.source !== "retained") {
        candidate = { source: update.source, forecasts: update.forecasts };
      }
    } catch { /* Missing updates are reported without reusing the last successful comparison. */ }
    if (controller.signal.aborted) return;
    request = undefined;
    const current = selected();
    if (!current || current.weather !== plan) return reset();
    const report = show(current, candidate);
    if (candidate && report.updated !== undefined && report.next) {
      // Retain only validated deterministic layers, without ensemble or loader closures.
      lastRetrieved = report.updated;
      latest = { source: candidate.source, forecasts: candidate.forecasts.map(
        ({ retrieved, wind, waves, current, gust }) => ({ retrieved, wind, waves, current, gust })) };
    }
  }
  function expire() {
    const passage = selected();
    const outstanding = passage && unresolved.get(passage.card.id);
    reset();
    if (passage) renderReview(doc, element, passage, { status: "not-assessed",
      reason: "Plan forecast expired. Download a new forecast and calculate again.",
      outstanding: outstanding ? unresolvedReasons(outstanding) : [] });
  }
  return { element, reset, expire, sync, refresh, get busy() { return !!request; } };
}
