import { excluded, lanes, levels, planTrip, position, weather, type Route, type Trip } from "./voyage-planner";

const clock = (value: number) => {
  const minutes = Math.round(value * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}${minutes >= 1440 ? " +1" : ""}`;
};
const hours = (value: number) => `${Math.floor(value)}h ${Math.round((value % 1) * 60)}m`;
const x = (lane: number) => 45 + lane * 40;
const y = (row: number) => 485 - row * 35;
const field = (name: keyof Trip, label: string, value: number, min: number, max: number, step = 1) =>
  `<label>${label}<input name="planner-${name}" type="number" value="${value}" min="${min}" max="${max}" step="${step}" required></label>`;

function map(options: { label: string; route: Route }[], selected: number) {
  let grid = "";
  for (let row = 0; row <= levels; row++) for (let lane = 0; lane < lanes; lane++) {
    const wave = weather(row, lane, 14).wave;
    grid += `<rect x="${x(lane) - 19}" y="${y(row) - 17}" width="38" height="33" fill="${excluded(row, lane) ? "var(--line)" : "var(--warn)"}" opacity="${excluded(row, lane) ? 1 : wave / 4}"/>`;
  }
  const routes = options.map((o, i) => `<polyline points="${o.route.path.map((lane, row) => x(lane) + "," + y(row)).join(" ")}"
    fill="none" stroke="${i === selected ? "var(--sail)" : "var(--muted)"}" stroke-width="${i === selected ? 4 : 1.5}" ${i === selected ? "" : 'stroke-dasharray="4 5"'}/>`);
  const ends = [0, levels].map(row => {
    const p = position(row, 4);
    return `<circle cx="${x(4)}" cy="${y(row)}" r="5" fill="var(--text)"/>
      <text x="205" y="${row ? 28 : 525}" text-anchor="middle" fill="var(--text)">${row ? "Corfu" : "Preveza"} · ${p.latitude.toFixed(2)}° N, ${p.longitude.toFixed(2)}° E</text>`;
  });
  return `<svg viewBox="0 0 410 550" role="img" aria-label="Schematic search grid showing example paths and synthetic exclusion cells">
    ${grid}${routes.filter((_, i) => i !== selected).join("")}${routes[selected] ?? ""}${ends.join("")}</svg>
    <p>Schematic geographic grid · Not a chart.<br>Grey cells are synthetic exclusions. Amber shows simulated waves at 14:00 UTC. Solid line is the selected option.</p>`;
}

export function plannerView(doc: Document = document) {
  const root = doc.createElement("section");
  root.className = "voyage-planner";
  root.innerHTML = `<p class="voyage-flag">Planning workflow prototype · Simulated weather and exclusions</p>
    <h1>Plan Preveza → Corfu</h1>
    <p>Explore routes and departure times together. This example uses a synthetic day and assumes constant speed. No real coastline, depths or navigation restrictions are included.</p>
    <form>
      <div class="planner-inputs">
        ${field("earliest", "Leave from (UTC hour)", 6, 0, 23)}
        ${field("latest", "Leave by (UTC hour)", 12, 0, 23)}
        ${field("speed", "Cruising speed (kn)", 5, 2, 10, 0.5)}
        ${field("arriveBy", "Arrive by (UTC hour)", 23, 1, 48)}
        ${field("windLimit", "Maximum wind (kn)", 25, 1, 60)}
        ${field("waveLimit", "Maximum waves (m)", 2, 0.1, 5, 0.1)}
      </div>
      <p>Hours above 24 indicate the following day. Limits exclude candidates. Lower waves are used as a simple comfort preference.</p>
      <button type="submit">Find route options</button>
    </form>
    <p class="planner-status" role="status"></p>
    <div class="planner-results"></div>`;
  const form = root.querySelector("form")!;
  const results = root.querySelector(".planner-results")!;
  const status = root.querySelector(".planner-status")!;
  function calculate() {
    const inputs = Object.fromEntries(Array.from(form.querySelectorAll("input"), input => [input.name.replace("planner-", ""), Number(input.value)])) as Trip;
    try {
      const { options, evaluated, frontier } = planTrip(inputs);
      status.textContent = options.length ? `${options.length} distinct options from ${evaluated} candidates. ${frontier} have trade-offs across arrival, passage duration, wave exposure and course changes.` :
        "No option found within these limits and this search area. Try a wider departure window, a later arrival deadline or different limits.";
      let selected = 0;
      function paint() {
        results.innerHTML = `<div class="planner-map">${map(options, selected)}</div><div class="planner-options"></div>`;
        const cards = results.querySelector(".planner-options")!;
        options.forEach(({ label, route }, index) => {
          const item = doc.createElement("article");
          item.className = index === selected ? "selected" : "";
          const earliest = Math.min(...options.map(o => o.route.arrival));
          const leastDose = Math.min(...options.map(o => o.route.dose));
          item.innerHTML = `<h2>${label}</h2><p>Leave ${clock(route.departure)} · Arrive ${clock(route.arrival)} UTC</p>
            <dl><div><dt>Underway</dt><dd>${hours(route.arrival - route.departure)}</dd></div>
            <div><dt>Distance</dt><dd>${route.miles.toFixed(1)} NM</dd></div>
            <div><dt>Peak sampled waves</dt><dd>${route.peakWave.toFixed(1)} m</dd></div>
            <div><dt>Peak sampled wind</dt><dd>${route.peakWind.toFixed(1)} kn</dd></div></dl>
            <p>${route.arrival - earliest < 0.01 ? "Earliest arrival in this shortlist." : `Arrives ${hours(route.arrival - earliest)} after the earliest option.`}
            ${route.dose - leastDose < 0.001 ? "Lowest wave exposure in this shortlist." : `${Math.round((route.dose / leastDose - 1) * 100)}% more wave exposure than the lowest-exposure option.`}</p>
            <p>${route.turns} changes of grid direction. Wave exposure sums squared wave height over travel time. It is an experimental proxy, not a vessel-motion or crew-comfort prediction.</p>`;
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
