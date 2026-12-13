import { excluded, lanes, levels, passageTimeline, planTrip, position, weather, type Route, type Trip } from "./voyage-planner";
import { land } from "./voyage-land";
import { minutes } from "./voyage-manoeuvres";
import { polar, type Propulsion } from "./voyage-polar";
import { cacheAge, downloadBatch, hasDirections, hour, parseBatch, type Forecast } from "./ionian-forecast";
import { forecastField, plannerKey, plannerPoints } from "./voyage-weather";
import { relativeAngle, type WeatherField } from "./voyage-planner";

const clock = (value: number) => {
  const minutes = Math.round(value * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}${minutes >= 1440 ? " +" + Math.floor(minutes / 1440) : ""}`;
};
const hours = (value: number) => {
  const mins = Math.round(value * 60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
};
const bearing = (angle: number) => Math.round(angle) % 360 + "°";
function sea(angle: number) {
  return angle < 45 ? "Head seas" : angle < 135 ? "Beam seas" : "Following seas";
}
function timeline(route: Route, sailing: boolean) {
  const legs = passageTimeline(route);
  const peak = legs.reduce((a, b) => a.wave >= b.wave ? a : b);
  return `<h2>Selected passage · UTC</h2>
    <p>Highest sampled waves of ${peak.wave.toFixed(2)} m occur on the ${clock(peak.start)}–${clock(peak.end)} leg.</p>
    <details><summary>Weather through the passage</summary>
    ${legs[0].midpoint ? "<p>Bearings are true. Directions show where wind and waves come from at mid-leg. Peaks include both endpoints.</p>" : ""}
    <table><thead><tr><th>Leg</th><th>Peak wind</th><th>Peak waves</th></tr></thead>
    <tbody>${legs.map(l => `${l.manoeuvre ? `<tr><th colspan="3">${clock(l.start - minutes[l.manoeuvre] / 60)} · ${l.manoeuvre} · ${minutes[l.manoeuvre]} min</th></tr>` : ""}
      <tr><th>${clock(l.start)}–${clock(l.end)}</th><td>${l.wind.toFixed(1)} kn</td><td>${l.wave.toFixed(2)} m</td></tr>
      ${l.midpoint ? `<tr><td colspan="3" class="leg-weather">Course ${bearing(l.course)} · Wind from ${bearing(l.midpoint.windFrom)}<br>
        ${sea(relativeAngle(l.midpoint.waveFrom, l.course))} from ${bearing(l.midpoint.waveFrom)} · ${l.midpoint.period.toFixed(1)} s period
        ${sailing ? `<br>True wind angle ${bearing(relativeAngle(l.midpoint.windFrom, l.course))} · Average ${l.speed.toFixed(1)} kn · ${l.motorHours ? "Motor " + hours(l.motorHours) : "All sail"}` : ""}</td></tr>` : ""}`).join("")}</tbody></table>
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

function map(options: { label: string; route: Route }[], selected: number, forecast?: WeatherField) {
  const at = forecast ? options[selected]?.route.departure : 14;
  let grid = "";
  for (let row = 0; row <= levels; row++) for (let lane = 0; lane < lanes; lane++) {
    if (at === undefined) continue;
    const wave = (forecast ?? weather)(row, lane, at)?.wave;
    const corners = [[-.5,-.5],[-.5,.5],[.5,.5],[.5,-.5]].map(([r,l]) => projected(row+r, lane+l));
    grid += `<polygon points="${corners.join(" ")}" fill="${excluded(row, lane) ? "url(#voyage-hatch)" : wave == null ? "var(--muted)" : "var(--warn)"}" opacity="${excluded(row, lane) ? 1 : wave == null ? .3 : Math.min(1, wave / 4)}"/>`;
  }
  const coast = land.map(ring => `<polygon points="${ring.map(([lon,lat]) => x(lon)+","+y(lat)).join(" ")}" fill="var(--line)" stroke="var(--muted)" stroke-width=".7"/>`).join("");
  const routes = options.map((o, i) => `<polyline points="${projected(0, 4)} ${o.route.legs.map(l => projected(l.endPoint.row, l.endPoint.lane)).join(" ")}"
    fill="none" stroke="${i === selected ? "var(--sail)" : "var(--muted)"}" stroke-width="${i === selected ? 4 : 1.5}" ${i === selected ? "" : 'stroke-dasharray="4 5"'}/>`);
  const markers = options[selected]?.route.legs.map((l, i, legs) => {
    if (!l.manoeuvre) return "";
    const { row, lane } = legs[i - 1].endPoint;
    return `<g transform="translate(${projected(row, lane)})"><title>${l.manoeuvre} ${clock(legs[i - 1].end)} UTC</title>
      <circle r="6" fill="var(--bg)" stroke="var(--sail)"/><text text-anchor="middle" y="3.5" fill="var(--text)">${l.manoeuvre[0]}</text></g>`;
  }).join("");
  const ends = [0, levels].map(row => {
    const p = position(row, 4);
    return `<circle cx="${x(p.longitude)}" cy="${y(p.latitude)}" r="5" fill="var(--text)"/>
      <text x="${x(p.longitude)}" y="${y(p.latitude) + (row ? -13 : 22)}" text-anchor="${row ? "middle" : "end"}" fill="var(--text)" stroke="var(--bg)" stroke-width="3" paint-order="stroke">${row ? "Corfu" : "Preveza"}</text>`;
  });
  return `<svg viewBox="0 0 410 405" role="img" aria-label="North-up Ionian bench map with example paths, coarse coastline and synthetic exclusions">
    <defs><pattern id="voyage-hatch" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke="var(--muted)"/></pattern></defs>
    ${grid}${coast}${routes.filter((_, i) => i !== selected).join("")}${routes[selected] ?? ""}${markers ?? ""}${ends.join("")}</svg>
    ${markers ? "<p>T · Tack &nbsp; G · Gybe · Turn times are in the passage table.</p>" : ""}
    <p>North up · Natural Earth coastline · Never use for navigation.<br>${at === undefined ? "" : `Hatching marks simulated exclusions. Amber shows ${forecast ? "forecast" : "simulated"} waves at ${clock(at)} UTC. ${forecast ? "Grey sea cells lack coverage. " : ""}The solid line is selected.`}</p>`;
}

export function plannerView(doc: Document = document, request = fetch, now = Date.now) {
  const root = doc.createElement("section");
  root.className = "voyage-planner";
  root.innerHTML = `<p class="voyage-flag">Planning workflow prototype · Simulated weather and exclusions</p>
    <h1>Plan Preveza → Corfu</h1>
    <p>Explore paths and departure times. The coarse land check can miss islands and hazards. Depths and navigation restrictions are unavailable.</p>
    <div class="planner-weather">
      <label>Forecast departure date (UTC) <input type="date" name="forecast-date"></label>
      <p>Refresh sends 21 fixed Ionian points to <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> for today and tomorrow UTC.
      Estimates use DWD ICON Global wind and GWAM waves · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · Non-commercial bench use.</p>
      <button type="button" class="refresh">Refresh and use forecast</button>
      <button type="button" class="cached" disabled>Use saved forecast</button>
      <button type="button" class="simulate">Use simulation</button>
      <p role="status" class="weather-state"></p>
    </div>
    <div class="planner-propulsion" role="group" aria-label="Speed model">
      <h2>Speed model</h2>
      <button type="button" data-model="fixed" aria-pressed="true">Fixed speed</button>
      <button type="button" data-model="sail" aria-pressed="false">Sail only</button>
      <button type="button" data-model="fallback" aria-pressed="false">Sail with motor fallback</button>
      <p class="model-note">Use one cruising speed for every leg.</p>
      <div class="turn-settings" hidden>
        <label><input type="checkbox" name="planner-turns"> Explore tacks and gybes</label>
        <p>Allow one extra turn per grid leg. Bench allowances are 3 minutes per tack and 2 per gybe, including turns at grid junctions.</p>
        <div class="wind-examples" hidden>
          <p>Simulated wind · Compare both manoeuvres at 14 kn.</p>
          <button type="button" data-wind="default" aria-pressed="true">Morning lull</button>
          <button type="button" data-wind="340" aria-pressed="false">Upwind · 340°</button>
          <button type="button" data-wind="140" aria-pressed="false">Downwind · 140°</button>
        </div>
      </div>
      <details><summary>Example sailing polar · Unverified for the HR38</summary>
        <p>Columns show true wind speed in knots. Rows show true wind angle. Cells give invented boat speeds in knots for bench testing.</p>
        <table><thead><tr><th>Angle</th>${polar.winds.map(w => `<th>${w}</th>`).join("")}</tr></thead>
        <tbody>${polar.rows.map(r => `<tr><th>${r.angle}°</th>${r.speeds.map(v => `<td>${v.toFixed(1)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      </details>
    </div>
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
      <p>Exposure adds squared wave height over time. With directional weather, waves from ahead and periods under 6 s get extra weight. These experimental weights do not predict comfort or change boat speed.</p>
    </form>
    <p class="planner-status" role="status"></p>
    <div class="planner-results"></div>`;
  const form = root.querySelector("form")!;
  let propulsion: Propulsion = "fixed";
  const speed = form.querySelector<HTMLInputElement>('[name="planner-speed"]')!;
  const turns = root.querySelector<HTMLInputElement>('[name="planner-turns"]')!;
  const examples = root.querySelectorAll<HTMLButtonElement>("[data-wind]");
  let example = "default";
  turns.addEventListener("change", calculate);
  examples.forEach(button => button.addEventListener("click", () => {
    example = button.dataset.wind!;
    examples.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    calculate();
  }));
  const models = root.querySelectorAll<HTMLButtonElement>("[data-model]");
  models.forEach(button => button.addEventListener("click", () => {
    propulsion = button.dataset.model as Propulsion;
    models.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    speed.disabled = propulsion === "sail";
    speed.parentElement!.firstChild!.textContent = propulsion === "fixed" ? "Cruising speed (kn)" :
      propulsion === "sail" ? "Fixed speed unused" : "Motor speed (kn)";
    root.querySelector(".model-note")!.textContent = propulsion === "fixed" ? "Use one cruising speed for every leg." :
      "Example polar only. Below 4 kn of wind or within 45° of the wind, " +
      (propulsion === "sail" ? "the planner excludes the leg." : "the planner assumes motoring at the speed below.") +
      " Above 25 kn the model has no coverage. Currents are omitted.";
    calculate();
  }));
  const results = root.querySelector(".planner-results")!;
  const status = root.querySelector(".planner-status")!;
  const flag = root.querySelector(".voyage-flag")!;
  const state = root.querySelector(".weather-state")!;
  const date = root.querySelector<HTMLInputElement>('[name="forecast-date"]')!;
  const refresh = root.querySelector<HTMLButtonElement>(".refresh")!;
  const cached = root.querySelector<HTMLButtonElement>(".cached")!;
  const simulate = root.querySelector<HTMLButtonElement>(".simulate")!;
  const day = 24 * hour;
  date.value = new Date(now() + day).toISOString().slice(0, 10);
  let saved: Forecast[] | undefined;
  let mode: "simulation" | "forecast" | "failed" = "simulation";
  let busy = false;
  let expiry: number | undefined;
  try {
    const raw = doc.defaultView?.localStorage.getItem(plannerKey);
    if (raw) {
      const batch = parseBatch(JSON.parse(raw), plannerPoints, true);
      forecastField(batch, 0, now());
      saved = batch;
      cached.disabled = false;
    }
  } catch { /* Storage is optional and untrusted. */ }
  function useForecast(enabled: boolean) {
    mode = enabled ? "forecast" : "simulation";
    flag.textContent = enabled ? "Planning prototype · DWD forecast · Simulated exclusions" :
      "Planning workflow prototype · Simulated weather and exclusions";
    state.textContent = "";
    if (enabled && saved) {
      const stamp = (t: number) => new Date(t).toJSON()?.slice(0, 16).replace("T", " ") ?? "unknown";
      const retrieved = saved[0].retrieved;
      const last = Math.max(...saved.flatMap(f => Array.from(f.wind.values.keys())
        .filter(t => f.wind.values.get(t) != null && f.waves.values.get(t) != null && hasDirections(f, t))));
      state.textContent = `Downloaded ${stamp(retrieved)} UTC · Refresh by ${stamp(retrieved + cacheAge)} UTC · Last paired reading ${stamp(last)} UTC. Coverage varies by location.`;
    }
    calculate();
  }
  simulate.addEventListener("click", () => useForecast(false));
  cached.addEventListener("click", () => useForecast(true));
  date.addEventListener("change", () => { if (mode === "forecast") calculate(); });
  refresh.addEventListener("click", async () => {
    busy = refresh.disabled = cached.disabled = simulate.disabled = true;
    doc.defaultView?.clearTimeout(expiry);
    results.replaceChildren();
    status.textContent = "";
    state.textContent = "Downloading wind and waves…";
    try {
      const { forecasts, serialized } = await downloadBatch(plannerPoints, request, now, true);
      saved = forecasts;
      busy = false;
      useForecast(true);
      try { doc.defaultView!.localStorage.setItem(plannerKey, serialized); }
      catch { state.textContent += " Available only in this tab."; }
    } catch {
      mode = "failed";
      flag.textContent = "Planning prototype · Forecast unavailable";
      state.textContent = "Download failed. Retry, choose a saved forecast or explicitly switch to simulation.";
      // Require an explicit choice before reusing a previous download.
      status.textContent = "";
    } finally {
      busy = refresh.disabled = simulate.disabled = false;
      cached.disabled = !saved;
    }
  });
  function calculate() {
    root.querySelector<HTMLElement>(".turn-settings")!.hidden = propulsion === "fixed";
    root.querySelector<HTMLElement>(".wind-examples")!.hidden = mode !== "simulation";
    doc.defaultView?.clearTimeout(expiry);
    if (busy || mode === "failed") return;
    const inputs = Object.fromEntries(Array.from(form.querySelectorAll("input"), input => [input.name.replace("planner-", ""), Number(input.value)])) as Trip & { flex: number };
    try {
      const { flex, ...trip } = inputs;
      let sample: WeatherField | undefined;
      let prefix = "";
      if (mode === "forecast") {
        if (!saved) throw new Error("Refresh the planner forecast.");
        const time = now();
        const midnight = Date.parse(date.value + "T00:00:00Z");
        sample = forecastField(saved, midnight, time);
        trip.earliest = Math.max(trip.earliest, Math.ceil((time - midnight) / hour));
        if (trip.earliest > trip.latest) throw new Error("Departure window has passed. Choose a future UTC date or hour.");
        prefix = `${date.value} UTC · Searching departures from ${clock(trip.earliest)}. `;
        const until = Math.min(saved[0].retrieved + cacheAge, midnight + trip.earliest * hour + 1);
        expiry = doc.defaultView?.setTimeout(() => {
          results.replaceChildren();
          status.textContent = "Time has advanced. Recalculate or refresh the forecast.";
        }, until - time);
        (expiry as unknown as { unref?: () => void } | undefined)?.unref?.();
      }
      const sailing = propulsion !== "fixed";
      if (propulsion === "sail") trip.speed = 5; // Disabled input is ignored by the sailing model.
      const explore = sailing && turns.checked;
      const testWind: WeatherField | undefined = sailing && mode === "simulation" && example !== "default"
        ? (r, l, t) => ({ ...weather(r, l, t), wind: 14, windFrom: Number(example), waveFrom: 260, period: 5 }) : undefined;
      const { options, preferred, evaluated, frontier, coverageGap, polarBlocked } = planTrip(trip, flex, sample ?? testWind, propulsion, explore);
      if (sailing) prefix += sample ? "Example polar · " : "Example polar and simulated directions · ";
      status.textContent = prefix + (options.length ? `${options.length} distinct options from ${evaluated} candidates. ${frontier} have trade-offs across arrival, passage duration, wave exposure${sample || sailing ? ", headwind" : ""}${propulsion === "fallback" ? ", motor time" : ""} and course changes.` :
        "No option found within these limits and this search area.") +
        (polarBlocked && !options.length ? " Some legs were outside the sailing model. Check wind angles, wind speed and motor preference." : "") +
        (coverageGap ? " Legs without complete forecast coverage were excluded. Check the date and forecast horizon." : "");
      let selected = options.findIndex(o => o.route === preferred);
      function paint() {
        results.innerHTML = `<div class="planner-map">${map(options, selected, sample)}${options[selected] ? timeline(options[selected].route, sailing) : ""}</div><div class="planner-options"></div>`;
        const cards = results.querySelector(".planner-options")!;
        options.forEach(({ label, route }, index) => {
          const item = doc.createElement("article");
          item.className = index === selected ? "selected" : "";
          const earliest = Math.min(...options.map(o => o.route.arrival));
          const delay = Math.round(route.arrival * 60) - Math.round(earliest * 60);
          const leastDose = Math.min(...options.map(o => o.route.dose));
          const tacks = route.legs.filter(l => l.manoeuvre === "Tack").length;
          const gybes = route.manoeuvres - tacks;
          const delayMinutes = tacks * minutes.Tack + gybes * minutes.Gybe;
          item.innerHTML = `<h2>${label}</h2>
            ${route === preferred ? `<strong>Lowest exposure within your ${flex}-minute allowance</strong>` : ""}
            <p>Leave ${clock(route.departure)} · Arrive ${clock(route.arrival)} UTC</p>
            <dl><div><dt>Underway</dt><dd>${hours(route.arrival - route.departure)}</dd></div>
            <div><dt>Distance</dt><dd>${route.miles.toFixed(1)} NM</dd></div>
            <div><dt>Peak sampled waves</dt><dd>${route.peakWave.toFixed(1)} m</dd></div>
            <div><dt>Peak sampled wind</dt><dd>${route.peakWind.toFixed(1)} kn</dd></div></dl>
            <p>${delay === 0 ? "Earliest arrival in this shortlist." : `Arrives ${hours(delay / 60)} after the earliest option.`}
            ${route.dose - leastDose < 0.001 ? "Lowest wave exposure in this shortlist." : leastDose === 0 ? "Higher exposure than the calmest option." : `${Math.round((route.dose / leastDose - 1) * 100)}% more wave exposure than the lowest-exposure option.`}</p>
            ${sailing ? `<p>Example polar · Average ${(route.miles / (route.arrival - route.departure)).toFixed(1)} kn<br>Sailing ${hours(Math.max(0, route.arrival - route.departure - route.motorHours - delayMinutes / 60))} · Motoring ${hours(route.motorHours)}</p>` : ""}
            ${explore ? `<p>Tacks ${tacks} · Gybes ${gybes} · ${delayMinutes} min included in ETA</p>` : ""}
            ${sample || sailing ? `<p>Headwind exposure ${route.headwind.toFixed(1)} kn·h · ${route.legs.filter(l => l.midpoint && relativeAngle(l.midpoint.waveFrom, l.course) < 45).length} of ${route.legs.length} leg midpoints in head seas</p>` : ""}
            <p>${route.turns} changes of grid direction · ${sample || sailing ? "Weighted wave exposure" : "Exposure"} ${route.dose.toFixed(2)} m²h</p>`;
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
    doc.defaultView?.clearTimeout(expiry);
    results.replaceChildren();
    status.textContent = "Inputs changed. Find route options to recalculate.";
  });
  calculate();
  return root;
}
