import { fixture } from "./experiments/mvp-005b/example";
import { compareStrategies, strategyTiming } from "./experiments/mvp-005b/strategies";
import { formatDurationHours, type ResultCard } from "./voyage-wizard-results";

const unknown = "Unknown";
const hour = 3600000;

function timestamp(value: string) {
  if (typeof value !== "string" || value.length > 24 || !value.endsWith("Z")) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z") ? ms : NaN;
}

// Compare only contiguous forecast samples covering the entire planned clock.
// The hourly synthetic weather in the example never supplies missing route evidence.
function peak(card: ResultCard, start: number, end: number, key: "wind" | "wave") {
  const legs = card.exposureLegs;
  if (!card.weatherUsed || !Array.isArray(legs) || !legs.length || legs.length > 4096 ||
      !Number.isFinite(start) || !(end > start) || !Number.isFinite(legs[0]?.start)) return;
  let cursor = legs[0].start;
  const day = 24 * hour;
  const midnight = Math.round((start - cursor * hour) / day) * day;
  if (cursor < 0 || cursor > 60 * 24 || Math.abs(midnight + cursor * hour - start) > 1) return;
  let highest = -Infinity;
  for (const leg of legs) {
    if (!leg || !Number.isFinite(leg.start) || Math.abs(leg.start - cursor) > 1e-6 ||
        !Number.isFinite(leg.end) || leg.end <= leg.start || !Number.isFinite(leg[key]) ||
        leg[key] < 0 || leg[key] > (key === "wind" ? 200 : 40)) return;
    highest = Math.max(highest, leg[key]);
    cursor = leg.end;
  }
  return Math.abs(midnight + cursor * hour - end) <= 1 ? highest : undefined;
}

function duration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes < 0) return unknown;
  return minutes < 1 ? "<1 min" : formatDurationHours(minutes / 60);
}

export function avoidanceEvidence(cards: ResultCard[]) {
  const options = cards.map(card => {
    const start = timestamp(card.leaveUtc), end = timestamp(card.arriveUtc);
    return { start, end, wind: peak(card, start, end, "wind"), wave: peak(card, start, end, "wave") };
  });
  const earliest = options.reduce((min, option) => Math.min(min, option.start), Infinity);
  return options.map((option, index) => {
    const { waitMinutes, plannedElapsedMinutes } = strategyTiming(
      earliest / 60000, option.start / 60000, option.end / 60000);
    function change(metric: "wind" | "wave", unit: string) {
      const first = options[0][metric], sample = option[metric];
      if (first === undefined || sample === undefined) return unknown;
      if (!index) return "Reference";
      const delta = sample - first;
      if (!delta) return "Same peak";
      const magnitude = Math.abs(delta);
      return (magnitude < 0.1 ? "<0.1" : magnitude.toFixed(1)) + unit + (delta > 0 ? " higher" : " lower");
    }
    return {
      wait: waitMinutes === 0 ? "No wait" : duration(waitMinutes),
      elapsed: option.end > option.start ? duration(plannedElapsedMinutes) : unknown,
      wind: change("wind", " kn"), wave: change("wave", " m"),
    };
  });
}

export function renderContingencies(doc: Document) {
  const panel = doc.createElement("section");
  panel.className = "wz-contingency";
  panel.innerHTML =
    '<h3>Avoidance &amp; contingency</h3>' +
    '<p>Whether any option avoids vessel limits is <strong>Unknown</strong>. Compare waiting time and sampled peaks above. Tracks can differ, so changes cannot be attributed to timing alone.</p>' +
    '<p><strong>Readiness · Unknown</strong> for steering fallback, communications, refuge, conventional drogue, series drogue and sea anchor. No verified onboard prerequisites or procedures are recorded here. A fallback cannot cancel a breach.</p>';

  const example = doc.createElement("details");
  example.innerHTML =
    '<summary>Synthetic example · delayed departure and shared power failure</summary>' +
    '<p>Invented timings, weather, limits and contingency records. These figures do not describe your passage or the HR38. Positive margins provide no clearance.</p>';
  const result = compareStrategies(fixture);
  for (const scenario of result.scenarios) {
    const heading = doc.createElement("h4");
    heading.textContent = scenario.scenario.replace("synthetic", "Synthetic");
    const list = doc.createElement("ul");
    for (const option of scenario.options) {
      const row = doc.createElement("li");
      const margins = option.margins.map(m => {
        const name = { sustained: "wind", gust: "gust", hs: "waves" }[m.metric];
        const unit = m.metric === "hs" ? " m" : " kn";
        const value = m.sampledMinimum;
        if (value !== undefined && m.status === "exceeded")
          return name + " exceeded by " + Math.abs(value) + unit + (m.complete ? "" : " (partial)");
        if (!m.complete || value === undefined) return name + " Unknown";
        return name + (value === 0 ? " at limit" : " +" + value + unit);
      });
      row.textContent = (option.kind === "original" ? "Original" : "Delayed") +
        " · wait " + option.waitMinutes + " min · total " + option.plannedElapsedMinutes +
        " min · margins " + margins.join(", ");
      list.append(row);
    }
    example.append(heading, list);
  }
  const heading = doc.createElement("h4");
  heading.textContent = "Synthetic contingency readiness";
  const list = doc.createElement("ul");
  for (const record of result.contingencyReadiness) {
    const row = doc.createElement("li");
    const reasons = [...record.unavailableReasons, ...record.unknownReasons];
    row.textContent = [record.category.replaceAll("-", " "), record.status === "unknown" ? unknown : record.status,
      ...reasons.map(reason => reason.replace("unavailable: shared-power", "shared power failed"))].join(" · ");
    list.append(row);
  }
  example.append(heading, list);
  panel.append(example);
  return panel;
}
