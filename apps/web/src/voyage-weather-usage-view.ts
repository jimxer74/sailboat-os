import { readUsage, type Usage } from "./voyage-weather-usage";

const outcome = {
  cache: "Cache hit", miss: "Cache miss", retained: "Prior retained", denied: "Blocked",
  failed: "No usable forecast", cancelled: "Cancelled", download: "Forecast received", unknown: "Unknown",
};
const kind = { exact: "Passage", window: "Window", pair: "Replay pair", refresh: "Reassessment" };
const layers = { wind: "Wind", waves: "Waves", currents: "Currents", ensemble: "Ensemble",
  replayWind: "Replay wind", replayWaves: "Replay waves" };
const statuses = { ok: "2xx", limited: "429", network: "network error", http: "HTTP error",
  timeout: "timeout", cancelled: "cancelled" };

export function usagePanel(doc: Document, read = readUsage) {
  const panel = doc.createElement("details");
  panel.className = "weather-usage";
  panel.innerHTML = '<summary>Weather usage</summary><button type="button">Update totals</button>' +
    '<p role="status"></p><div></div>';
  const button = panel.querySelector("button")!;
  const status = panel.querySelector("p")!;
  const body = panel.querySelector("div")!;
  function paint(data: Usage) {
    const { recent } = data;
    let reserved = 0, unknown = 0, dispatched = 0, avoided = 0, hits = 0;
    const counts = { ok: 0, limited: 0, network: 0, http: 0, timeout: 0, cancelled: 0 };
    for (const row of recent) {
      reserved += row.reserved;
      if (row.outcome === "unknown") { unknown += row.reserved; continue; }
      dispatched += row.dispatched;
      if (row.outcome === "cache") { avoided += row.estimated; hits++; }
      for (const call of row.requests) counts[call.status]++;
    }
    const total = Object.values(counts).reduce((a,b) => a+b, 0);
    const missing = data.unavailable || (unknown > 0 && !total);
    const stats = doc.createElement("dl");
    for (const [label, value] of [
      ["Reserved units", reserved], ["Reported attempts", missing ? "Unknown" : total],
      ["Reported units · est.", missing ? "Unknown" : dispatched],
      ["Cache savings · est.", data.unavailable || (!hits && missing) ? "Unknown" : avoided + " units"],
    ]) {
      const term = doc.createElement("dt"), number = doc.createElement("dd");
      term.textContent = String(label); number.textContent = String(value); stats.append(term, number);
    }
    body.append(stats);
    function line(text: string) {
      const p = doc.createElement("p"); p.textContent = text; body.append(p);
    }
    line("Local units left · " + data.allowances.map(a => a.window + " " + a.remaining).join(" · "));
    if (data.providerUntil) line("Provider cooldown until " + new Date(data.providerUntil).toLocaleString());
    if (unknown) line(unknown + " reserved units have unknown request outcomes (older or unreported activity).");
    if (data.unavailable || data.truncated) line(data.unavailable ? "Activity log unavailable." : "Activity limited to the last 1,024 reports.");
    if (!data.unavailable && (total || hits))
      line("Reported only · " + hits + " cache hits · " + counts.ok + " HTTP 2xx · " + counts.limited +
        " rate limited · " + (counts.http + counts.network) + " other errors · " + counts.timeout +
        " timed out · " + counts.cancelled + " cancelled");
    line("Provider billing unknown. Attempts are weighted by layer and points. Cache savings assume a full download. Failed attempts keep their reservation.");
    if (!recent.length) return;
    const scroll = doc.createElement("div");
    scroll.className = "usage-scroll";
    scroll.innerHTML = "<table><thead><tr><th>Local time</th><th>Calculation</th><th>Estimate</th><th>Reserved</th>" +
      "<th>Attempted units</th><th>Result</th><th>Requests</th></tr></thead><tbody></tbody></table>";
    const rows = scroll.querySelector("tbody")!;
    for (const row of recent) {
      const tr = doc.createElement("tr");
      const known = row.outcome !== "unknown" ? row : undefined;
      const title = known ? [kind[known.kind], known.points + " points",
        known.kind !== "pair" && known.currents && "currents", known.kind !== "pair" && known.ensemble && "ensemble",
        known.kind !== "pair" && known.replay && "replay"].filter(Boolean).join(" · ") : "Unknown";
      for (const value of [new Date(row.at).toLocaleString(), title, known?.estimated, row.reserved,
        known?.dispatched, outcome[row.outcome], known ? known.requests.map(c => layers[c.layer] + " " + statuses[c.status]).join(", ") || "None" : undefined]) {
        const td = doc.createElement("td");
        td.textContent = String(value ?? "Unknown"); tr.append(td);
      }
      rows.append(tr);
    }
    body.append(scroll);
  }
  async function update() {
    if (button.disabled) return;
    button.disabled = true;
    body.replaceChildren();
    status.textContent = "Reading local activity…";
    try {
      const data = await read();
      paint(data);
      status.textContent = "Rolling 24 h + 25 s · updated " + new Date(data.now).toLocaleTimeString();
    } catch {
      body.replaceChildren();
      status.textContent = "Weather usage unavailable. Check the local service and clock.";
    } finally { button.disabled = false; }
  }
  button.addEventListener("click", update);
  panel.addEventListener("toggle", () => { if (panel.open) void update(); });
  return panel;
}
