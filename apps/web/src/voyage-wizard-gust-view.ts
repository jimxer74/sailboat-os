import { hour } from "./ionian-forecast";
import type { GustReport, PlannerWeather, WindowGusts } from "./voyage-planner-weather";
import type { GustWindow, ScenarioRow } from "./voyage-gust-replay";
import { reasons } from "./voyage-robustness";

const unavailableText: Record<Extract<GustReport, { kind: "unavailable" }>["reason"], string> = {
  disabled: "Gust downloads are disabled.",
  missing: "No matching two-day gust data.",
  incompatible: "Gust data does not match this corridor, layers or schedule.",
  expired: "Refresh expired gust data.",
  "outside-window": "Outside the two-day gust window.",
  unsupported: "Replay requires an individual forecast passage with complete route data.",
  offline: "No offline gust fetch. Saved pair unavailable.",
};

function utcMinute(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export function renderWindowGusts(doc: Document, sample: WindowGusts) {
  const panel = doc.createElement("section");
  panel.className = "gust-advisory";
  const peak = sample.peakKn === undefined ? "Gusts unavailable" : "Sampled peak gust " + sample.peakKn.toFixed(1) + " kn";
  panel.textContent = peak + " · " + sample.coverage +
    (sample.lastIntervalEnd ? (sample.days === 5 ? ". Experimental five-day gust forecast ends " : ". Two-day gust forecast ends ") + utcMinute(sample.lastIntervalEnd) + "." : ".") +
    (sample.retrieved ? " Retrieved " + utcMinute(sample.retrieved) + "." : "") +
    (sample.peakKn === undefined ? "" : " Preceding-hour maxima along the planned track. Exact timing and conditions between samples are unknown. Gusts do not affect ranking or safety limits.");
  return panel;
}

function describe(window: GustWindow) {
  if (window.reason) return "unknown · " + window.reason;
  if (window.coverageBasis === "unavailable") return "unknown · unavailable";
  const peak = window.peakKn === undefined ? "unknown" : window.peakKn.toFixed(1) + " kn";
  const prefix = window.coverageBasis === "completed-prefix" ? " · completed prefix only" : "";
  const coverage = window.covered ? "partial route coverage" : "unknown route coverage";
  return peak + " · " + coverage + " · " + window.covered + "/" + window.required + " sampled cell-intervals" + prefix;
}

function outcome(row: ScenarioRow, midnight: number) {
  const failure = row.firstFailure;
  if (failure)
    return row.status + " · " + (reasons[failure.reason as keyof typeof reasons] ?? "unsupported") + " on leg " + failure.leg;
  if (row.arrival === undefined) return "unknown · outside gust horizon";
  return "completed · ETA " + new Date(midnight + row.arrival * hour).toISOString().slice(5, 16).replace("T", " ") + " UTC";
}

export function gustUnavailable(reason: Extract<GustReport, { kind: "unavailable" }>["reason"]) {
  return "Gusts unavailable · " + unavailableText[reason];
}

export function plannerWeatherNote(source: PlannerWeather["source"], fallback: string, gustsUsable = true) {
  if (source === "retained")
    return gustsUsable
      ? "Refresh incomplete · using previous paired forecast."
      : "Refresh incomplete · using previous downloaded forecast.";
  if (source === "cached") return gustsUsable ? "Saved paired forecast." : "Saved forecast.";
  if (source === "paired")
    return gustsUsable ? fallback + " Two-day gusts are paired with this forecast." : fallback;
  return fallback;
}

/** Presentation only. Ordinary MapLibre never labels this panel as simulated. */
export function renderGustReport(doc: Document, report: GustReport, now: number) {
  if (report.kind === "unavailable") {
    const note = doc.createElement("p");
    note.className = "gust-advisory";
    note.textContent = gustUnavailable(report.reason);
    return note;
  }
  const section = doc.createElement("section");
  section.className = "gust-advisory";
  const title = doc.createElement("h3");
  title.textContent = "Sampled gusts";
  const peak = doc.createElement("p");
  const baseline = report.rows[0]?.originalGust;
  peak.textContent = "Maximum " + (baseline ? describe(baseline) : "unknown · unavailable") +
    ". Preceding-hour maxima across sampled cells and leg times. " +
    "Coverage between samples and exact event times are unknown.";
  const meta = doc.createElement("p");
  meta.className = "gust-advisory-meta";
  const age = Number.isFinite(now) && Number.isFinite(report.retrieved)
    ? Math.max(0, Math.floor((now - report.retrieved) / 60000)) + " min ago"
    : "age unknown";
  meta.textContent = "Open-Meteo / DWD ICON Global · CC BY 4.0 · retrieved " + age +
    " at calculation · two-day window ends " + utcMinute(report.lastIntervalEnd) +
    ". Missing cells or intervals stay unknown. Model run identity, age and native resolution unverified. Missing evidence cannot establish clearance.";
  const details = doc.createElement("details");
  const summary = doc.createElement("summary");
  summary.textContent = "Weather tests · gust sensitivity";
  const limit = doc.createElement("p");
  limit.textContent = "Independent assumptions. Completion describes route replay only. Missing evidence cannot establish clearance.";
  const list = doc.createElement("ol");
  for (const row of report.rows) {
    const item = doc.createElement("li");
    const label = doc.createElement("b");
    label.textContent = row.scenario.label;
    item.append(label, doc.createTextNode(" · " + outcome(row, report.midnight)));
    const original = doc.createElement("p");
    original.textContent = "Original schedule " + describe(row.originalGust);
    const retimed = doc.createElement("p");
    retimed.textContent = "Retimed " + describe(row.retimedGust);
    item.append(original, retimed);
    list.append(item);
  }
  details.append(summary, limit, list);
  const attribution = doc.createElement("p");
  attribution.className = "gust-advisory-meta";
  const license = doc.createElement("a");
  license.href = "https://creativecommons.org/licenses/by/4.0/";
  license.textContent = "CC BY 4.0";
  attribution.append("Open-Meteo / DWD ICON Global · ", license);
  section.append(title, peak, meta, details, attribution);
  return section;
}
