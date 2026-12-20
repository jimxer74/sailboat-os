import { forecastView } from "./forecast-view";
import type { VoyageBench } from "./voyage-gust-advisory";
import { plannerView } from "./voyage-planner-view";
import { compareRoute, demoRoutes, revisedRoutes, type Candidate, type Comparison, type Passage } from "./voyage";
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

function intervals(route: Comparison) {
  return route.segments.filter(s => s.status !== "within").map(s => {
    const cause = [s.windOver && "wind", s.waveOver && "waves"].filter(Boolean).join(" and ");
    const description = cause ? "over limit · " + cause : "missing weather";
    return `${clock(s.start)}–${clock(s.end)} ${description}`;
  }).join(" · ") || "Within both limits throughout";
}

function weatherTable(routes: Candidate[], title: string) {
  const rows = routes[0].forecast.map((period, i) => {
    const values = routes.map(route => {
      const { windKn, waveM } = route.forecast[i];
      return `<td>${windKn} / ${waveM}</td>`;
    });
    return `<tr><th>${clock(period.start)}–${clock(period.end)}</th>${values.join("")}</tr>`;
  });
  return `<table><caption>${title} · Wind (kn) / waves (m)</caption>
      <thead><tr><th>UTC</th>${routes.map(r => `<th>${r.name}</th>`).join("")}</tr></thead>
      <tbody>${rows.join("")}</tbody>
    </table>`;
}

function forecastChange(plan: Passage, baseline: Comparison[]) {
  const revised = revisedRoutes.map(route => compareRoute(route, plan));
  const rows = revised.map((route, i) => {
    const before = baseline[i];
    const delta = route.overMinutes - before.overMinutes;
    const change = before.incomplete || route.incomplete ? "Unknown" :
      delta === 0 ? "Same" : elapsed(Math.abs(delta)) + (delta > 0 ? " more" : " less");
    return `<tr><th>${route.name}</th><td>${exposure(before)}</td><td>${exposure(route)}</td><td>${change}</td></tr>`;
  });
  return `<p>Time over either limit for the same departure, speed and limits. Only the simulated weather changes.</p>
    <table><thead><tr><th>Route</th><th>Original</th><th>Revised</th><th>Change</th></tr></thead>
      <tbody>${rows.join("")}</tbody></table>
    ${revised.map(route => `<p><b>${route.name} revised</b> · ${intervals(route)}</p>`).join("")}
    ${revised.some(r => r.incomplete) ? "<p>Weather gaps prevent a full comparison. ≥ marks confirmed exposure only.</p>" : ""}`;
}

export function renderVoyage(doc: Document = document, storage?: ScenarioStorage, bench?: VoyageBench) {
  const root = doc.createElement("section");
  root.className = "voyage";
  root.innerHTML = `
    <nav class="voyage-jump" aria-label="Voyage sections">
      <button type="button" data-jump=".voyage-planner">Active passage</button>
      <button type="button" data-jump=".voyage-experiments">Comparison experiments</button>
      <a class="voyage-new-link" href="#voyage/new">Try the new step-by-step planner ↗</a>
    </nav>
    <section class="voyage-experiments" aria-labelledby="voyage-experiments-title">
    <p class="experiments-label">Comparison experiments · Separate from the active passage above. Nothing here changes your planned passage.</p>
    <strong class="voyage-flag">Simulation only · Never use for navigation</strong>
    <h2 class="experiments-title" id="voyage-experiments-title" tabindex="-1">Preveza → Corfu · Fixed itinerary comparison</h2>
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
    <details class="voyage-change"><summary>Compare a revised forecast</summary>
      <div aria-live="polite"></div>
    </details>
    <nav class="voyage-windy" aria-label="Windy.com weather maps">
      <h2>Check the passage on Windy.com</h2>
      <p>Opens the Ionian Sea in a new tab. Choose the forecast time on Windy. The demo keeps using simulated weather.</p>
      <div>
        <a href="https://www.windy.com/?wind,39.27,20.33,8" target="_blank" rel="noopener noreferrer">Wind ↗</a>
        <a href="https://www.windy.com/?gust,39.27,20.33,8" target="_blank" rel="noopener noreferrer">Gusts ↗</a>
        <a href="https://www.windy.com/?waves,39.27,20.33,8" target="_blank" rel="noopener noreferrer">Waves ↗</a>
      </div>
    </nav>
    <section class="voyage-saved"></section>
    <details class="voyage-weather-source"><summary>Weather source · ${edition}</summary>
      <p>Two built-in simulations for one example day. No live feed or issue date. Main results and saved summaries use the original run. Weather beyond 21:00 UTC is unknown.</p>
      ${weatherTable(demoRoutes, "Original")}
      ${weatherTable(revisedRoutes, "Revised")}
    </details>
    <p>Time over either limit counts once, even when both are exceeded. This example ignores currents, sailing angles and vessel performance. Limits apply only to this demo.</p>
    </section>`;
  const results = root.querySelector(".voyage-results")!;
  const save = root.querySelector<HTMLButtonElement>(".voyage-save")!;
  const saved = root.querySelector(".voyage-saved")!;
  const status = root.querySelector('[role="status"]')!;
  const select = (name: string) => root.querySelector<HTMLSelectElement>(`[name="${name}"]`)!;
  const read = (name: string) => Number(select(name).value);
  const current = () => ({ departure: read("departure"), speedKn: read("speed"), windLimitKn: read("wind"), waveLimitM: read("wave") });
  const sampling = bench ? undefined : forecastView(doc, storage, fetch, Date.now, current);
  if (sampling) root.querySelector(".voyage-windy")!.after(sampling, forecastView(doc, storage));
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
    sampling?.repaint();
    const exists = plans.some(p => samePlan(p, plan));
    save.disabled = exists || plans.length >= maxScenarios;
    save.textContent = exists ? "Scenario saved" : "Save scenario";
    status.textContent = !storage ? "Storage unavailable · This tab only" :
      plans.length >= maxScenarios ? "Remove a scenario to save another" : `${plans.length}/${maxScenarios} saved in this browser`;
    const routes = demoRoutes.map(route => compareRoute(route, plan));
    root.querySelector(".voyage-change div")!.innerHTML = forecastChange(plan, routes);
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
      return `<div class="voyage-row">
        <div><b>${route.name} · ${route.distanceNm} NM</b><span>ETA ${clock(route.arrival)}</span></div>
        <small>Via ${via}</small>
        <div class="voyage-track" aria-hidden="true">${bar}</div>
        <small>${intervals(route)}</small>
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
  root.querySelector(".voyage-jump")!.after(plannerView(doc, bench?.request, bench?.now, undefined, bench));
  root.querySelectorAll<HTMLButtonElement>("[data-jump]").forEach(button => button.addEventListener("click", () => {
    const target = root.querySelector<HTMLElement>(button.dataset.jump!);
    target?.scrollIntoView?.({ block: "start" });
    target?.querySelector<HTMLElement>("h1, h2")?.focus?.();
  }));
  return root;
}
