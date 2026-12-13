import { compareRoute, demoRoutes, type Comparison, type Passage } from "./voyage";
import { choices, defaults, edition, maxScenarios, readScenarios, samePlan, writeScenarios, type ScenarioStorage } from "./voyage-scenarios";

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

function exposure(r: Comparison) {
  return r.incomplete && !r.overMinutes ? "Unknown" : (r.incomplete ? "≥ " : "") + elapsed(r.overMinutes);
}

function weatherDetails() {
  const rows = demoRoutes[0].forecast.map((period, i) => {
    const values = demoRoutes.map(route => {
      const { windKn, waveM } = route.forecast[i];
      return `<td>${windKn} / ${waveM}</td>`;
    });
    return `<tr><th>${clock(period.start)}–${clock(period.end)}</th>${values.join("")}</tr>`;
  });
  return `<details><summary>Weather source · ${edition}</summary>
    <p>Built-in simulation for one example day. No live feed or issue date. Values apply across each corridor. Weather beyond 21:00 UTC is unknown.</p>
    <table><caption>Wind (kn) / waves (m)</caption>
      <thead><tr><th>UTC</th>${demoRoutes.map(r => `<th>${r.name}</th>`).join("")}</tr></thead>
      <tbody>${rows.join("")}</tbody>
    </table></details>`;
}

export function renderVoyage(doc: Document = document, storage?: ScenarioStorage) {
  const root = doc.createElement("section");
  root.className = "voyage";
  root.innerHTML = `
    <strong class="voyage-flag">Simulation only · Never use for navigation</strong>
    <h1>Preveza → Corfu</h1>
    <p>Arrival at Mandraki. Approximate itinerary distances, no stops. Simulated weather covers 06:00–21:00 UTC. All times are UTC.</p>
    <div class="voyage-controls">
      ${control("Departure UTC", "departure", choices.departure, defaults.departure, "")}
      ${control("Fixed speed", "speed", choices.speedKn, defaults.speedKn, "kn")}
      ${control("Wind limit", "wind", choices.windLimitKn, defaults.windLimitKn, "kn")}
      ${control("Wave limit", "wave", choices.waveLimitM, defaults.waveLimitM, "m")}
    </div>
    <div class="voyage-actions">
      <button type="button" class="voyage-save">Save scenario</button>
      <button type="button" class="voyage-reset">Reset inputs</button>
      <small role="status"></small>
    </div>
    <div class="voyage-results" aria-live="polite"></div>
    <section class="voyage-saved"></section>
    ${weatherDetails()}
    <p>Time over either limit counts once, even when both are exceeded. This example ignores currents, sailing angles and vessel performance. Limits apply only to this demo.</p>`;
  const results = root.querySelector(".voyage-results")!;
  const save = root.querySelector<HTMLButtonElement>(".voyage-save")!;
  const saved = root.querySelector(".voyage-saved")!;
  const status = root.querySelector('[role="status"]')!;
  const select = (name: string) => root.querySelector<HTMLSelectElement>(`[name="${name}"]`)!;
  const read = (name: string) => Number(select(name).value);
  const current = () => ({ departure: read("departure"), speedKn: read("speed"), windLimitKn: read("wind"), waveLimitM: read("wave") });
  let plans: Passage[] = [];
  try {
    storage ??= doc.defaultView?.localStorage;
    if (storage) plans = readScenarios(storage);
  } catch {
    storage = undefined;
  }
  function restore(plan: Passage) {
    for (const [name, value] of Object.entries({ departure: plan.departure, speed: plan.speedKn, wind: plan.windLimitKn, wave: plan.waveLimitM })) {
      select(name).querySelector<HTMLOptionElement>(`[value="${value}"]`)!.selected = true;
    }
    update();
  }
  function persist(next: Passage[]) {
    try {
      if (storage) writeScenarios(storage, next);
      plans = next;
    } catch {
      status.textContent = "Could not update browser storage. Saved scenarios are unchanged.";
      return;
    }
    renderSaved();
    update();
  }
  function renderSaved() {
    saved.replaceChildren();
    if (!plans.length) return;
    saved.innerHTML = "<h2>Saved scenarios</h2><p>Arrival UTC · Time over either limit</p>";
    for (const plan of plans) {
      const row = doc.createElement("div");
      const label = `${clock(plan.departure)} · ${plan.speedKn} kn · Limits ${plan.windLimitKn} kn / ${plan.waveLimitM} m`;
      const routes = demoRoutes.map(route => compareRoute(route, plan));
      row.innerHTML = `<b>${label}</b>
        ${routes.map(r => `<small>${r.name} ${clock(r.arrival)} · ${exposure(r)}${r.incomplete ? " (weather gap)" : ""}</small>`).join("")}`;
      const actions = doc.createElement("div");
      for (const action of ["Load", "Remove"]) {
        const button = doc.createElement("button");
        button.type = "button";
        button.textContent = action;
        button.setAttribute("aria-label", action + " " + label);
        button.addEventListener("click", () => {
          if (action === "Remove") persist(plans.filter(p => p !== plan));
          else {
            restore(plan);
            select("departure").focus();
          }
        });
        actions.append(button);
      }
      row.append(actions);
      saved.append(row);
    }
  }
  function update() {
    const plan = current();
    const exists = plans.some(p => samePlan(p, plan));
    save.disabled = exists || plans.length >= maxScenarios;
    save.textContent = exists ? "Scenario saved" : "Save scenario";
    status.textContent = !storage ? "Storage unavailable · This tab only" :
      plans.length >= maxScenarios ? "Remove a scenario to save another" : `${plans.length}/${maxScenarios} saved in this browser`;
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
          <tr><th>Over limit</th>${routes.map(r => `<td>${exposure(r)}</td>`).join("")}</tr>
        </tbody>
      </table>`;
  }
  root.addEventListener("change", update);
  save.addEventListener("click", () => {
    if (!save.disabled) persist([...plans, current()]);
  });
  root.querySelector(".voyage-reset")!.addEventListener("click", () => restore(defaults));
  renderSaved();
  update();
  return root;
}
