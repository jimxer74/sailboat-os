import { compareRoute, demoRoutes } from "./voyage";

function clock(minutes: number) {
  const total = Math.round(minutes);
  const day = Math.floor(total / 1440);
  const time = [Math.floor(total / 60) % 24, total % 60].map(n => String(n).padStart(2, "0")).join(":");
  return day ? time + "+" + day : time;
}

function elapsed(minutes: number) {
  if (minutes > 0 && minutes % 60 === 0) return `${minutes / 60}h`;
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function control(label: string, name: string, choices: number[], initial: number, unit: string) {
  const options = choices.map(value =>
    `<option value="${value}" ${value === initial ? "selected" : ""}>${unit ? value + " " + unit : clock(value)}</option>`);
  return `<label>${label}<select name="${name}">${options.join("")}</select></label>`;
}

export function renderVoyage(doc: Document = document) {
  const root = doc.createElement("section");
  root.className = "voyage";
  root.innerHTML = `
    <strong class="voyage-flag">Simulation only · Never use for navigation</strong>
    <h1>Preveza → Corfu</h1>
    <p>Arrival at Mandraki. Approximate itinerary distances, no stops. Simulated weather covers 06:00–21:00 UTC. All times are UTC.</p>
    <div class="voyage-controls">
      ${control("Departure UTC", "departure", [360, 420, 480, 540, 600, 660, 720, 780, 840, 900], 360, "")}
      ${control("Fixed speed", "speed", [4, 5, 6], 5, "kn")}
      ${control("Wind limit", "wind", [16, 20, 25], 20, "kn")}
      ${control("Wave limit", "wave", [0.8, 1, 1.5, 2], 1.5, "m")}
    </div>
    <div class="voyage-results" aria-live="polite"></div>
    <p>Time over either limit counts once, even when both are exceeded. This example ignores currents, sailing angles and vessel performance. Limits apply only to this demo.</p>`;
  const results = root.querySelector(".voyage-results")!;
  const read = (name: string) => Number(root.querySelector<HTMLSelectElement>(`[name="${name}"]`)!.value);
  function update() {
    const plan = { departure: read("departure"), speedKn: read("speed"), windLimitKn: read("wind"), waveLimitM: read("wave") };
    const routes = demoRoutes.map(route => compareRoute(route, plan));
    const [mainland, islands] = routes;
    const span = Math.max(...routes.map(r => r.duration));
    const rows = routes.map((route, index) => {
      let distance = 0;
      const via = demoRoutes[index].legs.slice(0, -1).map(leg => {
        distance += leg.nm;
        return leg.to + " " + clock(plan.departure + distance * 60 / plan.speedKn);
      }).join(" · ");
      const bar = route.segments.map(s =>
        `<i class="${s.status}" style="width:${100 * (s.end - s.start) / span}%"></i>`).join("");
      const intervals = route.segments.filter(s => s.status !== "within").map(s =>
        `${clock(s.start)}–${clock(s.end)} ${s.status === "over" ? "over limit" : "missing weather"}`).join(" · ");
      return `<div class="voyage-row">
        <div><b>${route.name} · ${route.distanceNm} NM</b><span>ETA ${clock(route.arrival)}</span></div>
        <small>Via ${via}</small>
        <div class="voyage-track" aria-hidden="true">${bar}</div>
        <small>${intervals || "Within both limits throughout"}</small>
      </div>`;
    });
    const peak = (n: number | null, unit: string) => n == null ? "Unknown" : `${n} ${unit}`;
    results.innerHTML = `
      <h2>Mainland arrives ${elapsed(islands.duration - mainland.duration)} earlier</h2>
      ${islands.arrival >= 1440 ? "<p>+1 means the following day.</p>" : ""}
      ${routes.some(r => r.incomplete) ? '<strong class="voyage-flag">Incomplete weather · Exposure may be higher</strong>' : ""}
      <div class="voyage-key"><span><i class="within"></i>Within limits</span><span><i class="over"></i>Over limit</span><span><i class="unknown"></i>Unknown</span></div>
      ${rows.join("")}
      <div class="voyage-axis">${[0, 1, 2, 3].map(i => `<span>${clock(plan.departure + i * span / 3)}</span>`).join("")}</div>
      <table>
        <thead><tr><th>Passage</th>${routes.map(r => `<th>${r.name}</th>`).join("")}</tr></thead>
        <tbody>
          <tr><th>Underway</th>${routes.map(r => `<td>${elapsed(r.duration)}</td>`).join("")}</tr>
          <tr><th>Peak wind</th>${routes.map(r => `<td>${peak(r.peakWind, "kn")}</td>`).join("")}</tr>
          <tr><th>Peak waves</th>${routes.map(r => `<td>${peak(r.peakWave, "m")}</td>`).join("")}</tr>
          <tr><th>Over limit</th>${routes.map(r => `<td>${r.incomplete && !r.overMinutes ? "Unknown" : (r.incomplete ? "≥ " : "") + elapsed(r.overMinutes)}</td>`).join("")}</tr>
        </tbody>
      </table>`;
  }
  root.addEventListener("change", update);
  update();
  return root;
}
