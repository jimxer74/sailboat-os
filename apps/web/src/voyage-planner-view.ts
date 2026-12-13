import { excluded, lanes, levels, passageTimeline, planTrip, position, weather, type Route, type Trip } from "./voyage-planner";
import { land } from "./voyage-land";

const clock = (value: number) => {
  const minutes = Math.round(value * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}${minutes >= 1440 ? " +" + Math.floor(minutes / 1440) : ""}`;
};
const hours = (value: number) => {
  const mins = Math.round(value * 60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
};
function timeline(route: Route) {
  const legs = passageTimeline(route);
  const peak = legs.reduce((a, b) => a.wave >= b.wave ? a : b);
  return `<h2>Selected passage · UTC</h2>
    <p>Highest sampled waves of ${peak.wave.toFixed(2)} m occur on the ${clock(peak.start)}–${clock(peak.end)} leg.</p>
    <details><summary>Weather through the passage</summary>
    <table><thead><tr><th>Leg</th><th>Peak wind</th><th>Peak waves</th></tr></thead>
    <tbody>${legs.map(l => `<tr><th>${clock(l.start)}–${clock(l.end)}</th><td>${l.wind.toFixed(1)} kn</td><td>${l.wave.toFixed(2)} m</td></tr>`).join("")}</tbody></table>
    </details>`;
}
const x = (lon: number) => (lon - 19.65) * 410 / 1.3;
const y = (lat: number) => 14 + (39.74 - lat) * 408;
function projected(row: number, lane: number) {
  const p = position(row, lane);
  return `${x(p.longitude)},${y(p.latitude)}`;
}
const field = (name: keyof Trip, label: string, value: number, min: number, max: number, step = 1) =>
  `<label>${label}<input name="planner-${name}" type="number" value="${value}" min="${min}" max="${max}" step="${step}" required></label>`;

function map(options: { label: string; route: Route }[], selected: number) {
  let grid = "";
  for (let row = 0; row <= levels; row++) for (let lane = 0; lane < lanes; lane++) {
    const wave = weather(row, lane, 14).wave;
    const corners = [[-.5,-.5],[-.5,.5],[.5,.5],[.5,-.5]].map(([r,l]) => projected(row+r, lane+l));
    grid += `<polygon points="${corners.join(" ")}" fill="${excluded(row, lane) ? "url(#voyage-hatch)" : "var(--warn)"}" opacity="${excluded(row, lane) ? 1 : wave / 4}"/>`;
  }
  const coast = land.map(ring => `<polygon points="${ring.map(([lon,lat]) => x(lon)+","+y(lat)).join(" ")}" fill="var(--line)" stroke="var(--muted)" stroke-width=".7"/>`).join("");
  const routes = options.map((o, i) => `<polyline points="${o.route.path.map((lane, row) => projected(row, lane)).join(" ")}"
    fill="none" stroke="${i === selected ? "var(--sail)" : "var(--muted)"}" stroke-width="${i === selected ? 4 : 1.5}" ${i === selected ? "" : 'stroke-dasharray="4 5"'}/>`);
  const ends = [0, levels].map(row => {
    const p = position(row, 4);
    return `<circle cx="${x(p.longitude)}" cy="${y(p.latitude)}" r="5" fill="var(--text)"/>
      <text x="${x(p.longitude)}" y="${y(p.latitude) + (row ? -13 : 22)}" text-anchor="middle" fill="var(--text)" stroke="var(--bg)" stroke-width="3" paint-order="stroke">${row ? "Corfu" : "Preveza"}</text>`;
  });
  return `<svg viewBox="0 0 410 405" role="img" aria-label="North-up Ionian bench map with example paths, coarse coastline and synthetic exclusions">
    <defs><pattern id="voyage-hatch" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke="var(--muted)"/></pattern></defs>
    ${grid}${coast}${routes.filter((_, i) => i !== selected).join("")}${routes[selected] ?? ""}${ends.join("")}</svg>
    <p>North up · Natural Earth coastline · Never use for navigation.<br>Hatching marks simulated exclusions. Amber shows simulated waves at 14:00 UTC. The solid line is selected.</p>`;
}

export function plannerView(doc: Document = document) {
  const root = doc.createElement("section");
  root.className = "voyage-planner";
  root.innerHTML = `<p class="voyage-flag">Planning workflow prototype · Simulated weather and exclusions</p>
    <h1>Plan Preveza → Corfu</h1>
    <p>Explore paths and departure times at constant speed. The coarse land check can miss islands and hazards. Depths and navigation restrictions are unavailable.</p>
    <form>
      <div class="planner-inputs">
        ${field("earliest", "Leave from (UTC hour)", 6, 0, 23)}
        ${field("latest", "Leave by (UTC hour)", 12, 0, 23)}
        ${field("speed", "Cruising speed (kn)", 5, 2, 10, 0.5)}
        ${field("arriveBy", "Arrive by (UTC hour)", 23, 1, 48)}
        ${field("windLimit", "Maximum wind (kn)", 25, 1, 60)}
        ${field("waveLimit", "Maximum waves (m)", 2, 0.1, 5, 0.1)}
      </div>
      <label>How much later could the crew arrive for less wave exposure?
        <input type="number" min="0" max="720" step="1" value="120" required name="planner-flex"> minutes after the earliest option
      </label>
      <p>Hours from 24 indicate the following day. The arrival deadline and weather limits always apply.</p>
      <button type="submit">Find route options</button>
      <p>Exposure adds squared wave height over time. This estimate does not predict crew comfort or vessel motion.</p>
    </form>
    <p class="planner-status" role="status"></p>
    <div class="planner-results"></div>`;
  const form = root.querySelector("form")!;
  const results = root.querySelector(".planner-results")!;
  const status = root.querySelector(".planner-status")!;
  function calculate() {
    const inputs = Object.fromEntries(Array.from(form.querySelectorAll("input"), input => [input.name.replace("planner-", ""), Number(input.value)])) as Trip & { flex: number };
    try {
      const { flex, ...trip } = inputs;
      const { options, preferred, evaluated, frontier } = planTrip(trip, flex);
      status.textContent = options.length ? `${options.length} distinct options from ${evaluated} candidates. ${frontier} have trade-offs across arrival, passage duration, wave exposure and course changes.` :
        "No option found within these limits and this search area. Try a wider departure window, a later arrival deadline or different limits.";
      let selected = options.findIndex(o => o.route === preferred);
      function paint() {
        results.innerHTML = `<div class="planner-map">${map(options, selected)}${options[selected] ? timeline(options[selected].route) : ""}</div><div class="planner-options"></div>`;
        const cards = results.querySelector(".planner-options")!;
        options.forEach(({ label, route }, index) => {
          const item = doc.createElement("article");
          item.className = index === selected ? "selected" : "";
          const earliest = Math.min(...options.map(o => o.route.arrival));
          const delay = Math.round(route.arrival * 60) - Math.round(earliest * 60);
          const leastDose = Math.min(...options.map(o => o.route.dose));
          item.innerHTML = `<h2>${label}</h2>
            ${route === preferred ? `<strong>Lowest exposure within your ${flex}-minute allowance</strong>` : ""}
            <p>Leave ${clock(route.departure)} · Arrive ${clock(route.arrival)} UTC</p>
            <dl><div><dt>Underway</dt><dd>${hours(route.arrival - route.departure)}</dd></div>
            <div><dt>Distance</dt><dd>${route.miles.toFixed(1)} NM</dd></div>
            <div><dt>Peak sampled waves</dt><dd>${route.peakWave.toFixed(1)} m</dd></div>
            <div><dt>Peak sampled wind</dt><dd>${route.peakWind.toFixed(1)} kn</dd></div></dl>
            <p>${delay === 0 ? "Earliest arrival in this shortlist." : `Arrives ${hours(delay / 60)} after the earliest option.`}
            ${route.dose - leastDose < 0.001 ? "Lowest wave exposure in this shortlist." : `${Math.round((route.dose / leastDose - 1) * 100)}% more wave exposure than the lowest-exposure option.`}</p>
            <p>${route.turns} changes of grid direction · Exposure ${route.dose.toFixed(2)} m²h</p>`;
          const button = doc.createElement("button");
          button.type = "button";
          button.textContent = index === selected ? "Selected on map" : "Show on map";
          button.setAttribute("aria-pressed", String(index === selected));
          button.addEventListener("click", () => { selected = index; paint(); results.querySelectorAll<HTMLButtonElement>(".planner-options button")[index].focus(); });
          item.append(button);
          cards.append(item);
        });
      }
      paint();
    } catch (error) {
      results.replaceChildren();
      status.textContent = error instanceof Error ? error.message : "Could not plan this example.";
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); calculate(); });
  form.addEventListener("input", () => {
    results.replaceChildren();
    status.textContent = "Inputs changed. Find route options to recalculate.";
  });
  calculate();
  return root;
}
