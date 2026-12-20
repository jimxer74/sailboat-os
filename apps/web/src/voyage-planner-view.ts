import { dailyProgress, deadlineHour, utcDate } from "./voyage-days";
import { excluded, lanes, levels, passageTimeline, planTrip, position, weather, type Route, type Trip } from "./voyage-planner";
import { endpointView, projection } from "./voyage-endpoints";
import { coverage, type Corridor } from "./voyage-corridor";
import { exampleComfort, type Comfort } from "./voyage-comfort";
import { reasons, replayRoute, stressTest } from "./voyage-robustness";
import { compareMembers, ensembleFields, rankEnsemble } from "./voyage-ensemble";
import { minutes } from "./voyage-manoeuvres";
import { polar, type Propulsion } from "./voyage-polar";
import { batchGustHorizonPolicy, cacheAge, candidateGustHorizonPolicy, downloadBatch, forecastDaysFromWindSource, hasDirections, hour, parseBatch, parseFixtureGustBatch, type Forecast } from "./ionian-forecast";
import { currentField, forecastField, plannerKey, samplingPoints } from "./voyage-weather";
import type { CurrentField } from "./voyage-current";
import { relativeAngle, type WeatherField } from "./voyage-planner";
import { benchGustInput, gustAdvisory, matchGustInput, type VoyageBench } from "./voyage-gust-advisory";
import { assessRouteGustExposure } from "./voyage-gust-exposure";

/** Test-only fixture rendering. Ordinary PWA calls omit this argument. */
export type GustFixtureView = { fixture: true };

const clock = (value: number) => {
  const minutes = Math.round(value * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}${minutes >= 1440 ? " +" + Math.floor(minutes / 1440) : ""}`;
};
const hours = (value: number) => {
  const mins = Math.round(value * 60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
};
const bearing = (angle: number) => Math.round(angle) % 360 + "°";
function explainFailure(plan: ReturnType<typeof planTrip>) {
  const { step, rowCount, reasons, waypoint } = plan.failure!;
  const { trip, currents } = plan.replay;
  const target = waypoint < 0 ? "arrival" : "waypoint " + (waypoint + 1);
  const messages = {
    wind: `Wind exceeded your ${trip.windLimit} kn limit.`,
    waves: `Waves exceeded your ${trip.waveLimit} m limit.`,
    deadline: "Some paths ran past the arrival deadline. Try an earlier departure or a later deadline.",
    gap: `Legs without complete forecast coverage were excluded. Check the last available ${currents ? "wind, wave and current" : "wind and wave"} hours or refresh the forecast.`,
    polar: "The sailing model could not maintain the course. Check wind angles and the speed model, or try another departure.",
    track: "The model could not hold the track with these currents and boat speed. Try another heading or departure time.",
    exclusion: "Simulated exclusion zones blocked paths. Try a custom passage without demo zones.",
    land: "Mapped land or the shore margin blocked paths. Try a waypoint farther offshore.",
  };
  const constraints = reasons.filter(r => r !== "land" && r !== "exclusion");
  const notes = (constraints.length ? constraints : reasons).map(r => messages[r]);
  if (reasons.includes("wind") || reasons.includes("waves")) notes.push("Try a different departure window or route.");
  if (!notes.length) notes.push("The search ran out of connected paths. Try a different waypoint.");
  return `No option found. The search stopped ${step ? "at step " + step + " of " + rowCount : ""} before ${target}. ${notes.join(" ")}`;
}

function ensembleDetails(check: ReturnType<typeof compareMembers>, motor: boolean) {
  const { met, total, failed, unknown, arrival, wind, longest } = check;
  const rows = Array.from(check.failures, ([reason, count]) => `<li>${reason} · ${count}</li>`).join("");
  function spread(range: NonNullable<typeof arrival>, format: (value: number) => string) {
    if (format(range.low) === format(range.high)) return format(range.low);
    return `${format(range.low)}–${format(range.high)} · Median ${format(range.median)}`;
  }
  return `<details class="voyage-ensemble">
    <summary>Wind ensemble · ${met}/${total} met limits (${100 * met / total}%) · ${failed} failed · ${unknown} unknown
      <span class="member-bar" aria-hidden="true"><i style="flex:${met}"></i><i style="flex:${failed}"></i><i style="flex:${unknown}"></i></span>
    </summary>
    ${rows ? `<p>First failed checks</p><ul>${rows}</ul>` : ""}
    ${unknown ? "<p>Unknown members lacked forecast coverage.</p>" : ""}
    ${arrival && wind ? `<p>Among ${met} members meeting all hard limits</p>
      <p>Arrival UTC · ${spread(arrival, clock)}<br>Peak wind · ${spread(wind, n => n.toFixed(1) + " kn")}</p>
      ${motor && check.motor ? `<p>Motor time · ${spread(check.motor, hours)}</p>` : ""}
      ${longest ? `<p>${check.withinPreferences}/${met} stayed within crew preferences throughout.<br>Longest stretch outside preferences · ${spread(longest, hours)}</p>` : ""}
    ` : "<p>No completed runs to summarise.</p>"}
    <p>Wind varies across members. All use the same wave and current sources. Member shares are model estimates, not safety probabilities.</p>
  </details>`;
}
function scenarioDetails(check: ReturnType<typeof stressTest>, crew: boolean, motor: boolean) {
  const completed = check.results.filter(r => r.status === "met");
  const worst = completed.sort((a, b) => b.stretch.longest - a.stretch.longest)[0];
  const note = crew && worst && worst.stretch.longest > 0
    ? `<p>Longest stretch outside preferences among tests that met limits · ${hours(worst.stretch.longest)} (${worst.label})</p>`
    : "";
  const rows = check.results.map(r => {
    const outcome = r.status === "met"
      ? `Arrive ${clock(r.arrival)} UTC · Peaks ${r.peakWind.toFixed(1)} kn / ${r.peakWave.toFixed(2)} m` +
        (motor ? ` · Motor ${hours(r.motorHours)}` : "") +
        (crew ? ` · Longest stretch outside preferences ${hours(r.stretch.longest)}` : "")
      : `${reasons[r.reason]} · Leg ${r.segment} starting ${clock(r.start)} UTC`;
    return `<li><b>${r.label}</b><br>${outcome}</li>`;
  });
  return `${note}<details class="voyage-stress"><summary>Weather tests · ${check.met} met limits · ${check.failed} failed${check.unknown ? " · " + check.unknown + " unknown" : ""}</summary>
    <p>Same departure and path. Each test changes one assumption. The timing test shifts wind and waves only. A failure shows the first affected leg. Crew preferences are separate from hard limits.</p>
    <ul>${rows.join("")}</ul></details>`;
}
type Choice = { label: string; route: Route };
type Column = { head: string; unit?: string; best?: boolean; cell: (route: Route) => { text: string; value?: number; why?: string } };
function compareTable(options: Choice[], selected: number, ctx: { stamp: (t: number) => string; propulsion: Propulsion; flow: boolean }) {
  const { stamp, propulsion, flow } = ctx;
  const unavailable = (why: string) => ({ text: "—", why });
  const columns: Column[] = [
    { head: "Leave", cell: r => ({ text: stamp(r.departure) }) },
    { head: "Arrive", best: true, cell: r => ({ text: stamp(r.arrival), value: Math.round(r.arrival * 60) }) },
    { head: "Underway", best: true, cell: r => ({ text: hours(r.arrival - r.departure), value: Math.round((r.arrival - r.departure) * 60) }) },
    { head: "Distance", unit: "NM", best: true, cell: r => ({ text: r.miles.toFixed(1), value: +r.miles.toFixed(1) }) },
    { head: "Motor", best: true, cell: r => propulsion === "fallback" ? { text: hours(r.motorHours), value: Math.round(r.motorHours * 60) } :
      unavailable(propulsion === "sail" ? "Motor: sail only excludes motoring, so no motor time is modelled." : "Motor: the fixed speed model does not separate sailing from motoring.") },
    { head: "Peak wind", unit: "kn", best: true, cell: r => ({ text: r.peakWind.toFixed(1), value: +r.peakWind.toFixed(1) }) },
    { head: "Peak waves", unit: "m", best: true, cell: r => ({ text: r.peakWave.toFixed(1), value: +r.peakWave.toFixed(1) }) },
    { head: "Exposure", unit: "m²h", best: true, cell: r => ({ text: r.dose.toFixed(2), value: +r.dose.toFixed(2) }) },
    { head: "Wind against current", best: true, cell: r => {
      if (!flow) return unavailable("Wind against current: currents are not included. Switch on ocean currents under Forecast options, refresh the forecast and search again.");
      if (!r.legs[0]?.midpoint) return unavailable("Wind against current: unchecked because this data has no wind direction.");
      const flagged = r.legs.filter(l => l.opposition);
      if (!flagged.length) return { text: "None detected", value: 0 };
      const peak = Math.max(...flagged.map(l => l.opposition!.component));
      return { text: `${flagged.length} of ${r.legs.length} legs · up to ${peak.toFixed(2)} kn`, value: peak };
    } },
  ];
  const cells = options.map(o => columns.map(c => c.cell(o.route)));
  const best = columns.map((c, i) => {
    const values = cells.map(row => row[i].value).filter((v): v is number => v !== undefined);
    const low = Math.min(...values);
    return c.best && values.length > 1 && values.some(v => v !== low) ? low : undefined;
  });
  const notes = [...new Set(cells.flat().map(c => c.why).filter(Boolean))];
  const head = columns.map(c => `<th scope="col">${c.head}${c.unit ? ` <small>(${c.unit})</small>` : ""}</th>`).join("");
  const body = options.map(({ label }, row) => {
    const on = row === selected;
    return `<tr data-option="${row}" class="${on ? "selected" : ""}" ${on ? 'aria-current="true"' : ""}>
      <th scope="row"><button type="button" aria-pressed="${on}" aria-label="${on ? "Selected" : "Select"} option ${row + 1} · ${label}">${row + 1} · ${label}</button>${on ? " <small>Selected</small>" : ""}</th>
      ${columns.map((c, i) => {
        const cell = cells[row][i];
        const win = best[i] !== undefined && cell.value === best[i];
        return `<td${win ? ' class="best-cell"' : ""}>${cell.text}${win ? ' <b class="best">best</b>' : ""}</td>`;
      }).join("")}</tr>`;
  }).join("");
  return `<h2>Compare options · UTC</h2>
    <button type="button" class="to-map">Show all options on the editable map ↑</button>
    <div class="compare-scroll" role="region" aria-label="Option comparison table. Scrolls sideways on narrow screens." tabindex="0">
    <table class="planner-compare-table"><caption>Shortlist comparison. Choose a row to select that option on the map and cards.</caption>
      <thead><tr><th scope="col">Option</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
    <p><b class="best">best</b> marks the lowest value in a column when options differ. Leave has no best value. It compares one metric and does not rank or approve a route.</p>
    ${notes.map(n => `<p class="compare-note">— ${n}</p>`).join("")}`;
}
function sea(angle: number) {
  return angle < 45 ? "Head seas" : angle < 135 ? "Beam seas" : "Following seas";
}
function oppositionSummary(route: Route) {
  if (!route.legs[0].current) return "";
  if (!route.legs[0].midpoint) return "<p>Wind against current unchecked · This example lacks wind direction.</p>";
  const flagged = route.legs.filter(l => l.opposition);
  if (!flagged.length) return "<p>No wind against current detected at sampled points.</p>";
  const peak = flagged.map(l => l.opposition!).reduce((a, b) => a.component >= b.component ? a : b);
  return `<p class="opposing-flow">Wind against current · ${flagged.length} of ${route.legs.length} legs<br>
    Strongest opposing component ${peak.component.toFixed(2)} kn at ${clock(peak.time)} UTC · Wind ${peak.weather.wind.toFixed(1)} kn</p>`;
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
        ${sailing ? `<br>True wind angle ${bearing(relativeAngle(l.midpoint.windFrom, l.heading))} · Average ${l.speed.toFixed(1)} kn · ${l.motorHours ? "Motor " + hours(l.motorHours) : "All sail"}` : ""}</td></tr>` : ""}
      ${l.current ? `<tr><td colspan="3" class="leg-weather">Mid-leg current ${l.current.speed.toFixed(2)} kn${l.current.speed ? " toward " + bearing(l.current.toward) : ""} · Heading ${bearing(l.heading)}<br>
        Leg average ${l.waterSpeed.toFixed(2)} kn through water · ${l.speed.toFixed(2)} kn over ground</td></tr>` : ""}
      ${l.comfort ? `<tr><td colspan="3" class="leg-weather">Peak steepness ${l.comfort.steepness.toFixed(1)}% · ${l.comfort.frequency ? "Shortest encounter period " + (1 / l.comfort.frequency).toFixed(1) + " s" : "No crest encounters"}
        ${l.comfort.outside ? `<br>Outside preferences for ${hours(l.comfort.outside)} · ${l.comfort.reasons.join(", ")}` : ""}</td></tr>` : ""}
      ${l.opposition ? `<tr><td colspan="3" class="leg-weather opposing-flow">Wind against current · ${clock(l.opposition.time)} UTC<br>
        Wind ${l.opposition.weather.wind.toFixed(1)} kn from ${bearing(l.opposition.weather.windFrom)} · Current ${l.opposition.flow.speed.toFixed(2)} kn toward ${bearing(l.opposition.flow.toward)}<br>
        Waves ${l.opposition.weather.wave.toFixed(2)} m · Period ${l.opposition.weather.period.toFixed(1)} s</td></tr>` : ""}`).join("")}</tbody></table>
    </details>`;
}
function comfortSummary(route: Route) {
  const { longest, total, end } = route.stretch;
  if (!total) return "<p>No intervals outside crew preferences in this estimate.</p>";
  return `<p>Longest stretch outside preferences <b>${hours(longest)}</b> · ${clock(end - longest)}–${clock(end)} UTC<br>
    Total outside preferences ${hours(total)}</p>`;
}
function comfortInput(key: keyof Comfort, label: string) {
  return `<label>${label}<input type="number" min="0.01" step="any" name="crew-${key}" value="${exampleComfort[key]}" required></label>`;
}
const field = (name: keyof Trip, label: string, value: number, min: number, max: number, step = 1) =>
  `<label>${label}<input name="planner-${name}" type="number" value="${value}" min="${min}" max="${max}" step="${step}" required></label>`;

function map(options: { label: string; route: Route }[], selected: number, forecast?: WeatherField, corridor?: Corridor) {
  const { x, y, coast } = projection(corridor);
  const locate = corridor?.position ?? position;
  const rowCount = corridor?.levels ?? levels;
  function projected(row: number, lane: number, sectionRow = row) {
    const p = locate(row, lane, sectionRow);
    return `${x(p.longitude)},${y(p.latitude)}`;
  }
  const at = forecast ? options[selected]?.route.departure : 14;
  let grid = "";
  for (let row = 0; row <= rowCount; row++) for (let lane = 0; lane < lanes; lane++) {
    if (at === undefined) continue;
    const wave = forecast ? forecast(row, lane, at)?.wave : weather(row * levels / rowCount, lane, at).wave;
    // Keep each wave cell aligned with its own section at a waypoint bend.
    const corners = [[-.5,-.5],[-.5,.5],[.5,.5],[.5,-.5]].map(([r,l]) => projected(row+r, lane+l, row));
    grid += `<polygon points="${corners.join(" ")}" fill="${!corridor && excluded(row, lane) ? "url(#voyage-hatch)" : wave == null ? "var(--muted)" : "var(--warn)"}" opacity="${!corridor && excluded(row, lane) ? 1 : wave == null ? .3 : Math.min(1, wave / 4)}"/>`;
  }

  const routes = options.map((o, i) => `<polyline data-option="${i}" class="option-track" points="${projected(0, 4)} ${o.route.legs.map(l => projected(l.endPoint.row, l.endPoint.lane)).join(" ")}"
    fill="none" stroke="${i === selected ? "var(--sail)" : "var(--muted)"}" stroke-width="${i === selected ? 4 : 1.5}" ${i === selected ? "" : 'stroke-dasharray="4 5"'}/>`);
  const opposition = options[selected]?.route.legs.map((l, i, legs) => {
    if (!l.opposition) return "";
    const start = legs[i - 1]?.endPoint ?? { row: 0, lane: 4 };
    return `<path d="M${projected(start.row, start.lane)} L${projected(l.endPoint.row, l.endPoint.lane)}"
      stroke="var(--warn)" stroke-width="9" stroke-linecap="round"><title>Wind against current · ${clock(l.opposition.time)} UTC</title></path>`;
  }).join("");
  const markers = options[selected]?.route.legs.map((l, i, legs) => {
    if (!l.manoeuvre) return "";
    const { row, lane } = legs[i - 1].endPoint;
    return `<g transform="translate(${projected(row, lane)})"><title>${l.manoeuvre} ${clock(legs[i - 1].end)} UTC</title>
      <circle r="6" fill="var(--bg)" stroke="var(--sail)"/><text text-anchor="middle" y="3.5" fill="var(--text)">${l.manoeuvre[0]}</text></g>`;
  }).join("");
  // Number each track at a different leg so the cards' numbers can be found on the map.
  const labels = options.map((o, i) => {
    const legs = o.route.legs;
    const { row, lane } = legs[Math.min(legs.length - 1, Math.floor((i + 1) * legs.length / (options.length + 1)))].endPoint;
    return `<g class="option-label" data-option="${i}" transform="translate(${projected(row, lane)})"><title>Option ${i + 1} · ${o.label}${i === selected ? " · Selected" : ""}</title>
      <rect x="-8" y="-8" width="16" height="16" rx="3" fill="${i === selected ? "var(--sail)" : "var(--bg)"}" stroke="var(--sail)"/>
      <text text-anchor="middle" y="4" fill="${i === selected ? "var(--bg)" : "var(--text)"}">${i + 1}</text></g>`;
  });
  const ends = [0, ...(corridor?.stops ?? []), rowCount].map((row, i) => {
    const p = locate(row, 4);
    return `<circle cx="${x(p.longitude)}" cy="${y(p.latitude)}" r="5" fill="var(--text)"/>
      <text x="${x(p.longitude)}" y="${y(p.latitude) + (row ? -13 : 22)}" text-anchor="${row || corridor ? "middle" : "end"}" fill="var(--text)" stroke="var(--bg)" stroke-width="3" paint-order="stroke">${corridor ? (row === rowCount ? "B" : row ? i : "A") : row ? "Corfu" : "Preveza"}</text>`;
  });
  return `<svg viewBox="0 0 410 405" role="img" aria-label="North-up passage map with land outlines">
    <defs><pattern id="voyage-hatch" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke="var(--muted)"/></pattern></defs>
    ${grid}${coast}${routes.filter((_, i) => i !== selected).join("")}${opposition ?? ""}${routes[selected] ?? ""}${markers ?? ""}${ends.join("")}${labels.join("")}</svg>
    ${corridor?.stops.length && options[selected] ? "<p>" + corridor.stops.map((row, i) => {
      const leg = options[selected].route.legs.find(l => l.endPoint.row === row && l.endPoint.lane === 4)!;
      return `Waypoint ${i + 1} · ${clock(leg.end)} UTC`;
    }).join(" · ") + "</p>" : ""}
    ${opposition ? '<p class="opposing-flow">Amber outlines mark legs with wind against current. Waves may steepen. Check the passage table for sample times and conditions.</p>' : ""}
    ${markers ? "<p>T · Tack &nbsp; G · Gybe · Turn times are in the passage table.</p>" : ""}
    <p>North up · ${coverage(corridor)}${coverage(corridor).includes("+") ? " · Dashed coverage boundary" : ""} · Never use for navigation.
    ${coverage(corridor) !== "Natural Earth" ? '<br>Ionian land © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · ODbL 1.0' : ""}<br>${at === undefined ? "" : `${corridor ? "" : "Hatching marks simulated exclusions. "}Amber shows ${forecast ? "forecast" : "simulated"} waves at ${clock(at)} UTC. ${forecast ? "Grey sea cells lack coverage. " : ""}The solid line is selected.`}</p>`;
}

function gustFixtureSection(route: Route, batch: Forecast[], midnight: number,
  locate: typeof position, replay: ReturnType<typeof planTrip>["replay"]) {
  const policy = batchGustHorizonPolicy(batch);
  const exposure = policy.readiness === "fail-closed"
    ? undefined : assessRouteGustExposure(route, batch, midnight, locate);
  const peak = !exposure || exposure.peakKn === undefined
    ? "unknown" : exposure.peakKn.toFixed(1) + " kn sampled-cell/time-envelope maximum";
  const stressed = replayRoute(route, replay, { label: "Sustained wind +10 kn", wind: 10 });
  const replayText = stressed.status === "met"
    ? `Completed · Arrive ${clock(stressed.arrival)} UTC · Peak sustained ${stressed.peakWind.toFixed(1)} kn`
    : stressed.status === "unknown"
      ? `Unknown · Incomplete coverage · Leg ${stressed.segment} starting ${clock(stressed.start)} UTC`
      : `${reasons[stressed.reason as keyof typeof reasons] ?? stressed.reason} · Leg ${stressed.segment} starting ${clock(stressed.start)} UTC`;
  const horizon = policy.readiness === "qualified-candidate"
    ? `Qualified candidate support for the ${policy.days}-day request. This is not a guarantee of independently resolved native hourly maxima.`
    : policy.readiness === "research-fixture"
      ? "Five-day gust output is research/fixture only. Days 4–5 are not presented as proven independent hourly maxima."
      : "Gust horizon policy failed closed because the request metadata is missing or unsupported.";
  return `<section class="voyage-gust-fixture">
    <h3>Gust exposure · fixture advisory</h3>
    <p>Peak sampled sustained wind ${route.peakWind.toFixed(1)} kn. Peak preceding-hour gust interval ${peak}.</p>
    <p>Gust coverage ${!exposure ? "unknown" : `${exposure.covered}/${exposure.required} sampled cell-intervals · ${exposure.status} · spatial ${exposure.spatial}${exposure.unmapped ? " · " + exposure.unmapped + " unmapped samples" : ""}${exposure.unprovenLegs ? " · " + exposure.unprovenLegs + " legs with unproven intersample coverage" : ""}`}.</p>
    <p>${exposure?.note ?? "Gust exposure failed closed because batch provenance or horizon metadata is missing, mixed or unsupported."} Model issue time unknown. Native temporal resolution unknown. Retrieval ${new Date(batch[0].retrieved).toJSON()?.slice(0, 16).replace("T", " ") ?? "unknown"} UTC. Provider-reported gust timestamps are preceding-hour interval ends. Longer-lead aggregation remains unresolved.</p>
    <p>${horizon} Synthetic fixture / modified data. Not a live provider download and not a legal entitlement claim.</p>
    <p>Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · Source <a href="https://www.dwd.de/" target="_blank" rel="noopener noreferrer">DWD</a> ICON Global · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.</p>
    <p>Independent sustained-wind +10 kn sensitivity · waves and gusts unchanged · ${replayText}. This is not a coherent severe-weather forecast.</p>
    <p>Forecast advisory only. No vessel-specific gust threshold, safety clearance, probability of a safe passage, or heavy-weather equipment advice.</p>
  </section>`;
}

export function plannerView(doc: Document = document, request = fetch, now = Date.now, gustFixture?: GustFixtureView, bench?: VoyageBench) {
  const root = doc.createElement("section");
  root.className = "voyage-planner";
  root.innerHTML = `<p class="voyage-flag">Planning workflow prototype · Simulated weather and exclusions</p>
    <h1 tabindex="-1">Plan Preveza → Corfu</h1>
    <p>Explore paths and departure times. The land check can miss islands and hazards. Depths and navigation restrictions are unavailable. Never use for navigation.</p>
    <section class="passage-summary" aria-label="Active passage summary"></section>
    <form>
      <section class="planner-step planner-timing">
        <h2>2 · Dates, hours, speed and limits</h2>
        <div class="planner-inputs">
          <label>Departure date (UTC) <input type="date" name="forecast-date"></label>
          ${field("earliest", "Leave from (UTC hour)", 6, 0, 23)}
          ${field("latest", "Leave by (UTC hour)", 12, 0, 23)}
          <label>Arrival deadline (UTC)<input type="date" name="arrival-date" required></label>
          ${field("arriveBy", "Arrive by (UTC hour)", 23, 0, 23)}
          ${field("speed", "Cruising speed (kn)", 5, 2, 10, 0.5)}
          ${field("windLimit", "Maximum wind (kn)", 25, 1, 60)}
          ${field("waveLimit", "Maximum waves (m)", 2, 0.1, 5, 0.1)}
        </div>
        <p>Continuous passage · Up to five UTC dates. Waypoints have no layover. Times marked +1 fall on the next UTC date. The shore margin is set with the points above.</p>
        <label class="planner-flex">How much later could the crew arrive for improved conditions?
          <input type="number" min="0" max="720" step="1" value="120" required name="planner-flex"> minutes after the earliest option
        </label>
        <p>The arrival deadline and weather limits apply throughout the passage.</p>
      </section>
      <section class="planner-step planner-weather">
        <h2>3 · Weather source</h2>
        <p class="weather-mode"></p>
        <div class="weather-actions">
          <button type="button" class="refresh">Refresh and use forecast</button>
          <button type="button" class="cached" disabled>Use saved forecast</button>
          <button type="button" class="simulate">Use simulation</button>
        </div>
        <p role="status" class="weather-state"></p>
        <p>Refresh sends <span class="sample-count">21</span> points, including endpoints and waypoints rounded to four decimals, to <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> for five UTC days starting today. Actual coverage can end earlier.
      Estimates use DWD ICON Global wind and GWAM waves · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · Non-commercial bench use.</p>
        <details class="forecast-options"><summary>Forecast options · Wind ensemble and ocean currents</summary>
        <label class="current-switch"><input type="checkbox" name="planner-ensemble"> Compare 40 wind ensemble members</label>
      <p>Enable before refreshing to download <a href="https://open-meteo.com/en/docs/ensemble-api" target="_blank" rel="noopener noreferrer">DWD ICON-EU EPS via Open-Meteo</a>. Each member replays the shortlisted paths. Simulation uses hypothetical tests only.</p>
      <div class="ensemble-ranking" hidden>
        <label class="current-switch"><input type="checkbox" name="planner-robust"> Prioritise wind ensemble reliability</label>
        <p>Compare all generated routes within your primary arrival allowance. Most members meeting hard limits wins. Ties favour crew preferences if enabled, then arrivals within the same allowance.</p>
      </div>
      <label class="current-switch"><input type="checkbox" name="planner-currents"> Include ocean currents</label>
      <p>Checks for wind against current when wind direction is available. Flows at least 135° apart are flagged for review, even in light conditions. This does not predict wave danger.</p>
        <p>Enable before refreshing to download surface currents from <a href="https://open-meteo.com/en/docs/marine-weather-api" target="_blank" rel="noopener noreferrer">Open-Meteo Marine</a> using Copernicus Marine data. Speeds you enter are through water.</p>
        </details>
      </section>
      <details class="planner-advanced"><summary>Advanced · Speed model, tacks and gybes, crew comfort</summary>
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
        <label><input type="checkbox" name="crew-enabled"> Prioritise crew comfort</label>
      <fieldset class="crew-settings" hidden disabled>
        <legend>Example preferences</legend>
        <p>At or above the minimum wave height, count steep waves or short intervals between crests. With currents enabled, also count wind against current at or above the opposing speed below.</p>
        <div class="planner-inputs">
          ${comfortInput("height", "Minimum wave height (m)")}
          ${comfortInput("steepness", "Steepness at least (%)")}
          ${comfortInput("seconds", "Encounter period at most (s)")}
          ${comfortInput("opposing", "Opposing component (kn)")}
        </div>
        <p>Prefer the shortest uninterrupted stretch outside these preferences, then the least total time, then lower wave exposure. Deep-water estimates only. These settings cannot predict seasickness or establish safety.</p>
      </fieldset>
      </details>
      <button type="submit">Find route options</button>
      <p>Exposure adds squared wave height over time. With directional weather, waves from ahead and periods under 6 s get extra weight. These experimental weights do not predict comfort or change boat speed.</p>
    </form>
    <p class="planner-status" role="status"></p>
    <div class="planner-recovery" hidden></div>
    <div class="planner-results"></div>`;
  const form = root.querySelector("form")!;
  const crew = form.querySelector<HTMLInputElement>('[name="crew-enabled"]')!;
  const settings = form.querySelector<HTMLFieldSetElement>(".crew-settings")!;
  crew.addEventListener("change", () => {
    settings.disabled = settings.hidden = !crew.checked;
    calculate();
  });
  let propulsion: Propulsion = "fixed";
  const speed = form.querySelector<HTMLInputElement>('[name="planner-speed"]')!;
  const turns = root.querySelector<HTMLInputElement>('[name="planner-turns"]')!;
  const currents = root.querySelector<HTMLInputElement>('[name="planner-currents"]')!;
  const ensemble = root.querySelector<HTMLInputElement>('[name="planner-ensemble"]')!;
  const robust = root.querySelector<HTMLInputElement>('[name="planner-robust"]')!;
  ensemble.addEventListener("change", () => {
    root.querySelector<HTMLElement>(".ensemble-ranking")!.hidden = !ensemble.checked;
    calculate();
  });
  robust.addEventListener("change", calculate);
  currents.addEventListener("change", calculate);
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
      " Above 25 kn the model has no coverage.";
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
  const arrival = form.querySelector<HTMLInputElement>('[name="arrival-date"]')!;
  let chosenDeadline = false;
  function suggestDeadline() {
    if (!date.value) return;
    arrival.min = date.value;
    arrival.max = utcDate(date.value, 4);
    if (chosenDeadline) return;
    const distance = grid?.sections.reduce((sum, s) => sum + 60 * s.length, 0) ?? 54;
    const latest = Number(form.querySelector<HTMLInputElement>('[name="planner-latest"]')!.value);
    const estimate = latest + distance / (Number(speed.value) || 5);
    arrival.value = utcDate(date.value, Math.min(4, Math.max(0, Math.ceil((estimate - 23) / 24))));
  }
  arrival.addEventListener("input", () => { chosenDeadline = true; });
  form.querySelector('[name="planner-arriveBy"]')!.addEventListener("input", () => { chosenDeadline = true; });
  const forecastLabel = bench ? "Simulated bench" : "Forecast";
  let saved: Forecast[] | undefined;
  let mode: "simulation" | "forecast" | "failed" = "simulation";
  let busy = false;
  let expiry: number | undefined;
  let grid: Corridor | undefined;
  suggestDeadline();
  let plannerPoints = samplingPoints();
  const storageKey = bench ? plannerKey + "-simulated-bench" : plannerKey;
  let cacheKey = storageKey;
  let savedPairTime: number | undefined;
  let gustInput: ReturnType<typeof matchGustInput>;
  let pending = false;
  function loadSaved() {
    saved = undefined;
    gustInput = undefined;
    savedPairTime = undefined;
    cached.disabled = true;
    try {
      const raw = doc.defaultView?.localStorage.getItem(cacheKey);
      if (raw) {
        const data = JSON.parse(raw);
        if (!!bench !== (data.simulatedBench === true)) return;
        const days = forecastDaysFromWindSource(data.windSource);
        if (!days) throw new Error("Unknown forecast horizon");
        const candidate = String(data.windSource ?? "").includes("wind_gusts_10m");
        if (candidate && candidateGustHorizonPolicy(data.windSource).readiness === "fail-closed")
          throw new Error("Unknown gust forecast horizon");
        const batch = gustFixture?.fixture && candidate
          ? parseFixtureGustBatch(data, plannerPoints, days)
          : parseBatch(data, plannerPoints, true, days);
        forecastField(batch, 0, now(), grid?.position);
        saved = batch;
        if (bench) gustInput = matchGustInput(data.benchGust, plannerPoints, batch, data.wind, now());
        savedPairTime = gustInput?.retrieved;
        cached.disabled = false;
      }
    } catch { /* Storage is optional and untrusted. */ }
  }
  loadSaved();
  const endpoints = endpointView(doc, () => {
    pending = true;
    doc.defaultView?.clearTimeout(expiry);
    refresh.disabled = cached.disabled = simulate.disabled = true;
    endpoints.preview();
    results.replaceChildren();
    status.textContent = state.textContent = "";
    root.querySelector("h1")!.textContent = "Plan a passage";
    flag.textContent = "Planning prototype · Choose endpoints";
    stale("Points changed · Choose Plan these points to check them, then search.");
  }, selected => {
    grid = selected;
    suggestDeadline();
    pending = false;
    plannerPoints = samplingPoints(grid?.position);
    root.querySelector(".sample-count")!.textContent = String(plannerPoints.length);
    cacheKey = grid ? storageKey + "-custom" : storageKey;
    loadSaved();
    refresh.disabled = simulate.disabled = false;
    root.querySelector("h1")!.textContent = grid ? "Plan a passage · A → B" : "Plan Preveza → Corfu";
    useForecast(false);
  });
  root.insertBefore(endpoints, form);
  const summary = root.querySelector(".passage-summary")!;
  const recovery = root.querySelector<HTMLElement>(".planner-recovery")!;
  let picked: { label: string; route: Route; text: string } | undefined;
  let note = "Not calculated yet · Choose Find route options.";
  let choose: ((index: number, from?: "card" | "table" | "map") => void) | undefined;
  const coordinate = (p: { latitude: number; longitude: number }) =>
    Number.isFinite(p.latitude + p.longitude) ? `${+p.latitude.toFixed(4)}, ${+p.longitude.toFixed(4)}` : "not set";
  function weatherText() {
    if (busy) return "Downloading forecast…";
    if (pending) return "Waiting for checked points";
    if (mode === "failed") return "Forecast unavailable · Choose retry, a saved forecast or simulation";
    if (bench && mode === "forecast") return "Simulated bench · Injected weather";
    return mode === "forecast" ? "Downloaded forecast · Check freshness under Weather source" : "Offline simulation · Not a forecast";
  }
  function summarize() {
    const points = endpoints.points();
    const passage = pending ? `Points changed · Not yet checked · A ${coordinate(points[0])} → B ${coordinate(points.at(-1)!)}` :
      !grid ? "Preveza → Corfu demo · Simulated weather and exclusion zones" :
      `A ${coordinate(points[0])} → B ${coordinate(points.at(-1)!)} · ${grid.stops.length ? grid.stops.length + (grid.stops.length === 1 ? " waypoint" : " waypoints") : "No waypoints"} · ${grid.miles.toFixed(1)} NM corridor · ${grid.clearance} NM shore margin`;
    summary.innerHTML = `<h2>Active passage</h2><dl>
      <div><dt>Passage</dt><dd></dd></div><div><dt>Weather</dt><dd></dd></div><div><dt>Selected option</dt><dd></dd></div></dl>`;
    const [a, b, c] = summary.querySelectorAll("dd");
    a.textContent = passage;
    b.textContent = weatherText();
    c.textContent = picked ? picked.label + " · " + picked.text : note;
    root.querySelector(".weather-mode")!.textContent = "Now using · " + weatherText();
    simulate.setAttribute("aria-pressed", String(!pending && mode === "simulation"));
    cached.setAttribute("aria-pressed", String(!pending && mode === "forecast"));
    const extras = [ensemble.checked && "wind ensemble", currents.checked && "ocean currents"].filter(Boolean);
    root.querySelector(".forecast-options > summary")!.textContent = "Forecast options · Wind ensemble and ocean currents" + (extras.length ? " · On: " + extras.join(", ") : "");
    const model = root.querySelector<HTMLButtonElement>('[data-model][aria-pressed="true"]')!.textContent;
    const advanced = [model, turns.checked && propulsion !== "fixed" && "tacks and gybes", crew.checked && "crew comfort"].filter(Boolean);
    root.querySelector(".planner-advanced > summary")!.textContent = "Advanced · Speed model, tacks and gybes, crew comfort · Now: " + advanced.join(", ");
  }
  function stale(text: string) {
    picked = undefined;
    choose = undefined;
    note = text;
    recovery.hidden = true;
    recovery.replaceChildren();
    summarize();
  }
  const targets: Record<string, [string, () => HTMLElement | null]> = {
    date: ["Change the departure date", () => date],
    window: ["Edit the departure window", () => form.querySelector('[name="planner-earliest"]')],
    deadline: ["Edit the arrival deadline", () => arrival],
    speed: ["Review cruising speed", () => speed],
    wind: ["Review your wind limit", () => form.querySelector('[name="planner-windLimit"]')],
    waves: ["Review your wave limit", () => form.querySelector('[name="planner-waveLimit"]')],
    refresh: ["Go to Refresh forecast", () => refresh],
    model: ["Review the speed model", () => root.querySelector("[data-model]")],
    waypoint: ["Add a waypoint farther offshore", () => endpoints.querySelector(".add-via")],
    margin: ["Review the shore margin", () => endpoints.querySelector("[name=shore-margin]")],
    points: ["Edit points on the map", () => endpoints.querySelector(".pick-target button")],
    custom: ["Start a custom passage", () => endpoints.querySelector(".new-trip")],
  };
  function recover(actions: string[]) {
    recovery.replaceChildren();
    const intro = doc.createElement("p");
    intro.innerHTML = "<b>Next steps</b> · Your inputs are kept. Limits never change automatically. Edit a value, then search again.";
    recovery.append(intro);
    for (const key of new Set(actions)) {
      const [label, target] = targets[key];
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        const element = target();
        if (!element) return;
        for (let d = element.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
        element.scrollIntoView?.({ block: "center" });
        element.focus();
      });
      recovery.append(button);
    }
    recovery.hidden = false;
  }
  function recoveryFor(reasons: string[]) {
    const map: Record<string, string[]> = { wind: ["wind", "date", "window"], waves: ["waves", "date", "window"],
      deadline: ["deadline", "window", "speed"], gap: ["date", "refresh"], polar: ["model", "window"], track: ["model", "window"],
      land: ["waypoint", "margin", "points"], exclusion: ["custom"] };
    return reasons.flatMap(r => map[r] ?? []).concat("points");
  }
  function useForecast(enabled: boolean) {
    mode = enabled ? "forecast" : "simulation";
    flag.textContent = enabled ? "Planning prototype · DWD forecast · Simulated exclusions" :
      "Planning workflow prototype · Simulated weather and exclusions";
    if (grid) flag.textContent = `Planning prototype · ${enabled ? "DWD forecast" : "Simulated weather"} · ${coverage(grid)} · ${grid.clearance} NM shore margin`;
    state.textContent = "";
    if (enabled && saved) {
      const stamp = (t: number) => new Date(t).toJSON()?.slice(0, 16).replace("T", " ") ?? "unknown";
      const retrieved = saved[0].retrieved;
      const last = Math.max(...saved.flatMap(f => Array.from(f.wind.values.keys())
        .filter(t => f.wind.values.get(t) != null && f.waves.values.get(t) != null && hasDirections(f, t))));
      if (bench) flag.textContent = "Simulated bench · Injected forecast · Never use for navigation";
      state.textContent = `Downloaded ${stamp(retrieved)} UTC · Refresh by ${stamp(retrieved + cacheAge)} UTC · Last wind and wave pair ${stamp(last)} UTC. Coverage varies by location. ${saved[0].current ? "Ocean currents saved." : "No currents in this download."}`;
      if (saved[0].members) state.textContent += " Includes 40 wind members.";
    }
    calculate();
  }
  simulate.addEventListener("click", () => useForecast(false));
  cached.addEventListener("click", () => useForecast(true));
  date.addEventListener("change", () => { suggestDeadline(); calculate(); });
  refresh.addEventListener("click", async () => {
    busy = endpoints.disabled = ensemble.disabled = currents.disabled = refresh.disabled = cached.disabled = simulate.disabled = true;
    endpoints.preview();
    doc.defaultView?.clearTimeout(expiry);
    results.replaceChildren();
    status.textContent = "";
    stale("Downloading forecast…");
    state.textContent = currents.checked ? "Downloading wind, waves and currents…" : "Downloading wind and waves…";
    if (ensemble.checked) state.textContent += " Requesting wind ensemble…";
    try {
      const { forecasts, serialized } = await downloadBatch(plannerPoints, request, now, true, currents.checked, ensemble.checked, 5);
      const primary = bench ? JSON.parse(serialized) : undefined;
      const gust = bench ? await benchGustInput(plannerPoints, bench) : undefined;
      const previousPair = savedPairTime;
      gustInput = bench ? matchGustInput(gust, plannerPoints, forecasts, primary.wind, now()) : undefined;
      saved = forecasts;
      busy = false;
      useForecast(true);
      try {
        if (bench && !gustInput && previousPair && now() - previousPair < cacheAge) {
          state.textContent += " Gust refresh incomplete. Previous paired snapshot retained for offline reload.";
          return;
        }
        const snapshot = bench ? JSON.stringify({ ...primary, simulatedBench: true, benchGust: gustInput ? gust : undefined }) : serialized;
        doc.defaultView!.localStorage.setItem(cacheKey, snapshot);
        savedPairTime = gustInput?.retrieved;
      }
      catch { state.textContent += " Available only in this tab."; }
    } catch {
      mode = "failed";
      flag.textContent = "Planning prototype · Forecast unavailable";
      state.textContent = "Download failed. Retry, choose a saved forecast or explicitly switch to simulation.";
      // Require an explicit choice before reusing a previous download.
      status.textContent = "";
      stale("No option · The forecast download failed. Choose an option under Weather source.");
    } finally {
      busy = endpoints.disabled = ensemble.disabled = currents.disabled = refresh.disabled = simulate.disabled = false;
      cached.disabled = !saved;
      summarize();
    }
  });
  function calculate() {
    endpoints.preview();
    root.querySelector<HTMLElement>(".turn-settings")!.hidden = propulsion === "fixed";
    root.querySelector<HTMLElement>(".wind-examples")!.hidden = mode !== "simulation";
    doc.defaultView?.clearTimeout(expiry);
    stale(pending ? "Points changed · Choose Plan these points to check them, then search." :
      mode === "failed" ? "No option · The forecast download failed. Choose an option under Weather source." : "Calculating…");
    if (pending || busy || mode === "failed") return;
    const inputs = Object.fromEntries(Array.from(form.querySelectorAll<HTMLInputElement>('input[type="number"][name^="planner-"]'), input => [input.name.replace("planner-", ""), Number(input.value)])) as Trip & { flex: number };
    const comfort = crew.checked ? Object.fromEntries(Array.from(settings.querySelectorAll("input"),
      input => [input.name.slice(5), Number(input.value)])) as Comfort : undefined;
    try {
      const { flex, ...trip } = inputs;
      trip.arriveBy = deadlineHour(date.value, arrival.value, trip.arriveBy);
      if (trip.arriveBy <= trip.earliest) throw Error("Set the arrival deadline after the earliest departure.");
      let sample: WeatherField | undefined;
      let members: WeatherField[] | undefined;
      let flow: CurrentField | undefined;
      let prefix = "";
      if (mode === "forecast") {
        if (!saved) throw new Error("Refresh the planner forecast.");
        const time = now();
        const midnight = Date.parse(date.value + "T00:00:00Z");
        sample = forecastField(saved, midnight, time, grid?.position);
        if (ensemble.checked) members = ensembleFields(saved, midnight, time, grid?.position);
        if (currents.checked) flow = currentField(saved, midnight, time, grid?.position);
        trip.earliest = Math.max(trip.earliest, Math.ceil((time - midnight) / hour));
        if (trip.earliest > trip.latest) throw new Error("Departure window has passed. Choose a future UTC date or hour.");
        prefix = `${date.value} UTC · Searching departures from ${clock(trip.earliest)}. `;
        const until = Math.min(saved[0].retrieved + cacheAge, midnight + trip.earliest * hour + 1);
        expiry = doc.defaultView?.setTimeout(() => {
          endpoints.preview();
          results.replaceChildren();
          status.textContent = "Time has advanced. Recalculate or refresh the forecast.";
          stale("Expired · Time has advanced. Recalculate or refresh the forecast.");
        }, until - time);
        (expiry as unknown as { unref?: () => void } | undefined)?.unref?.();
      }
      const sailing = propulsion !== "fixed";
      if (propulsion === "sail") trip.speed = 5; // Disabled input is ignored by the sailing model.
      const explore = sailing && turns.checked;
      const testWind: WeatherField | undefined = sailing && mode === "simulation" && example !== "default"
        ? (r, l, t) => ({ ...weather(r * levels / (grid?.levels ?? levels), l, t), wind: 14, windFrom: Number(example), waveFrom: 260, period: 5 }) : undefined;
      if (mode === "simulation" && currents.checked) {
        flow = (_r, _l, t) => ({ speed: .8 * Math.abs(Math.cos((t - 6) * Math.PI / 12)),
          toward: Math.cos((t - 6) * Math.PI / 12) >= 0 ? 320 : 140 });
      }
      if (flow) prefix += sample ? "Forecast currents · " : "Simulated reversing current up to 0.8 kn · ";
      const plan = planTrip(trip, flex, sample ?? testWind, propulsion, explore, flow, comfort, grid);
      const { preferred, baseline, evaluated, frontier, coverageGap, replay } = plan;
      const ranking = members && rankEnsemble(plan, members, robust.checked);
      const options = ranking?.options ?? plan.options;
      const comparisons = ranking?.comparisons;
      const choice = ranking?.choice;
      const checks = options.map(o => stressTest(o.route, replay));
      if (comfort) {
        if (!sample && !sailing) prefix += "Simulated directions and 5 s waves · ";
        if (!flow) prefix += "Current opposition unchecked · ";
        if (preferred) prefix += preferred === baseline ? "Crew and wave preferences agree. " :
          `Longest stretch outside preferences changes from ${hours(baseline.stretch.longest)} to ${hours(preferred.stretch.longest)} versus the wave-only choice. `;
      }
      if (sailing) prefix += sample ? "Example polar · " : "Example polar and simulated directions · ";
      if (grid && grid.gates.length > grid.stops.length) prefix += "Wider detour around mapped land. ";
      if (grid && !options.length && !sailing && !flow && trip.earliest + grid.miles / trip.speed > trip.arriveBy)
        prefix += "Even the direct distance exceeds your arrival deadline at this speed. ";
      status.textContent = prefix + (options.length ? `${options.length} distinct ${options.length === 1 ? "option" : "options"} from ${evaluated} ${evaluated === 1 ? "candidate" : "candidates"}. ${frontier} ${frontier === 1 ? "has" : "have"} trade-offs across arrival, passage duration, wave exposure${sample || sailing ? ", headwind" : ""}${propulsion === "fallback" ? ", motor time" : ""} and course changes.` :
        explainFailure(plan)) +
        (options.length && coverageGap ? " Legs without complete forecast coverage were excluded. Check the date and forecast horizon." : "");
      let selected = options.findIndex(o => o.route === (choice ?? preferred));
      if (comparisons && robust.checked && preferred) {
        const describe = (index: number) => {
          const c = comparisons[index];
          return `${c.met}/${c.total} met limits${comfort ? ", " + c.withinPreferences + " stayed within crew preferences" : ""}, ${c.withinAllowance} met limits by ${clock(plan.arrivalCutoff)} UTC`;
        };
        status.textContent += ` Wind ensemble compared ${plan.ensembleCandidates.length} candidates. `;
        if (!choice) status.textContent += "No member confirmed a passage within limits. Showing the primary forecast choice.";
        else if (choice === preferred) status.textContent += `Both favour the same route. ${describe(selected)}.`;
        else status.textContent += `Ensemble choice · ${describe(selected)}. Primary forecast choice · ${describe(options.findIndex(o => o.route === preferred))}.`;
      }
      if (checks.length) {
        const all = checks.filter(c => !c.failed && !c.unknown).length;
        status.textContent += ` ${all} of ${checks.length} ${checks.length === 1 ? "option meets" : "options meet"} the hard limits in all ${checks[0].results.length} hypothetical weather tests. Counts are not probabilities. Hypothetical tests do not affect ranking.`;
      }
      function paint() {
        const chosen = options[selected]?.route;
        const stamp = (t: number) => `${utcDate(date.value, Math.floor(Math.round(t * 60) / 1440))} ${clock(t).slice(0, 5)}`;
        const days = chosen ? dailyProgress(chosen, date.value) : [];
        const progress = days.length < 2 ? "" : `<h2>Daily progress · UTC</h2>
          <table><thead><tr><th>Date</th><th>Underway</th><th>Est. NM</th></tr></thead>
          <tbody>${days.map(d => `<tr><th>${d.date}</th><td>${hours(d.duration)}</td><td>${d.miles.toFixed(1)}</td></tr>`).join("")}</tbody></table>
          <p>Continuous sailing. Daily distance uses each leg’s average speed.</p>`;
        const locate = grid?.position ?? position;
        if (chosen) endpoints.preview([locate(0, 4), ...chosen.legs.map(l => locate(l.endPoint.row, l.endPoint.lane))],
          `${sample ? forecastLabel : "Simulation"} · ${chosen.miles.toFixed(1)} NM · Leave ${stamp(chosen.departure)} · Arrive ${stamp(chosen.arrival)} UTC`);
        else endpoints.preview([], status.textContent ?? "No route found. Review the search details and limits below.");
        picked = chosen && { label: `Option ${selected + 1} · ${options[selected].label}`,
          route: chosen, text: `Leave ${stamp(chosen.departure)} · Arrive ${stamp(chosen.arrival)} UTC · ${hours(chosen.arrival - chosen.departure)} underway · ${chosen.miles.toFixed(1)} NM · ${sample ? forecastLabel : "Simulation"}` };
        note = "No option found · See the reason and next steps below the search.";
        choose = (index, from = "card") => {
          selected = index;
          paint();
          // The map redraw restores its own focus. Cards and table rows return it to the control that was used.
          const target = from === "table" ? results.querySelectorAll<HTMLButtonElement>(".planner-compare button[aria-pressed]")[index] :
            from === "card" ? results.querySelectorAll<HTMLButtonElement>(".planner-options article > button")[index] : undefined;
          target?.focus();
        };
        summarize();
        if (!chosen) recover(recoveryFor(plan.failure?.reasons ?? []));
        const list = options.map(({ label, route }, i) => {
          const points = [locate(0, 4), ...route.legs.map(l => locate(l.endPoint.row, l.endPoint.lane))];
          const mid = route.legs.length ? Math.min(route.legs.length - 1, Math.floor((i + 1) * route.legs.length / (options.length + 1))) : -1;
          return { points, at: points[mid + 1] ?? points[0], selected: i === selected,
            name: `Option ${i + 1}, ETA ${stamp(route.arrival)} UTC, ${label}${i === selected ? ", selected" : ""}` };
        });
        if (chosen) endpoints.tracks(list, index => choose!(index, "map"));
        results.innerHTML = `${options.length ? '<div class="planner-compare"></div>' : ""}<div class="planner-map">${map(options, selected, sample, grid)}${progress}${options[selected] ? timeline(options[selected].route, sailing) : ""}</div><div class="planner-options"></div>`;
        const cards = results.querySelector(".planner-options")!;
        const compare = results.querySelector(".planner-compare");
        if (compare) compare.innerHTML = compareTable(options, selected, { stamp, propulsion, flow: !!flow });
        options.forEach(({ label, route }, index) => {
          const item = doc.createElement("article");
          item.className = index === selected ? "selected" : "";
          item.dataset.option = String(index);
          const earliest = Math.min(...options.map(o => o.route.arrival));
          const delay = Math.round(route.arrival * 60) - Math.round(earliest * 60);
          const leastDose = Math.min(...options.map(o => o.route.dose));
          const tacks = route.legs.filter(l => l.manoeuvre === "Tack").length;
          const gybes = route.manoeuvres - tacks;
          const delayMinutes = tacks * minutes.Tack + gybes * minutes.Gybe;
          item.innerHTML = `<h2><span class="option-key" aria-hidden="true">${index + 1}</span> <span class="visually-hidden">Option ${index + 1} · </span>${label}</h2>
            <p class="map-key">Map · ${index === selected ? "Solid line, selected" : "Dashed line"} numbered ${index + 1} on both maps</p>
            ${route === choice && label !== "Wind ensemble choice" ? "<strong>Wind ensemble choice</strong>" : ""}
            ${route === preferred && comparisons && robust.checked ? "<strong>Primary forecast choice</strong>" : ""}
            ${route === preferred ? `<strong>${comfort ? "Crew choice" : "Lowest exposure"} within your ${flex}-minute allowance</strong>` : ""}
            ${comfort && route === baseline && route !== preferred ? "<strong>Wave-only choice within your allowance</strong>" : ""}
            ${comfort ? comfortSummary(route) : ""}
            <p>${Math.round(route.arrival * 60) < 1440 ? `${utcDate(date.value, 0)} · Leave ${clock(route.departure)} · Arrive ${clock(route.arrival)}` : `Leave ${stamp(route.departure)} · Arrive ${stamp(route.arrival)}`} UTC</p>
            ${comparisons ? ensembleDetails(comparisons[index], propulsion === "fallback") : ""}
            <dl><div><dt>Underway</dt><dd>${hours(route.arrival - route.departure)}</dd></div>
            <div><dt>Distance</dt><dd>${route.miles.toFixed(1)} NM</dd></div>
            ${flow ? `<div><dt>Avg over ground</dt><dd>${(route.miles / (route.arrival - route.departure)).toFixed(2)} kn</dd></div>
            <div><dt>Avg through water</dt><dd>${(route.legs.reduce((s, l) => s + l.waterSpeed * (l.end - l.start), 0) / (route.arrival - route.departure)).toFixed(2)} kn</dd></div>` : ""}
            <div><dt>Peak sampled waves</dt><dd>${route.peakWave.toFixed(1)} m</dd></div>
            <div><dt>Peak sampled wind</dt><dd>${route.peakWind.toFixed(1)} kn</dd></div></dl>
            <p>${delay === 0 ? "Earliest arrival in this shortlist." : `Arrives ${hours(delay / 60)} after the earliest option.`}
            ${route.dose - leastDose < 0.001 ? "Lowest wave exposure in this shortlist." : leastDose === 0 ? "Higher exposure than the calmest option." : `${Math.round((route.dose / leastDose - 1) * 100)}% more wave exposure than the lowest-exposure option.`}</p>
            ${sailing ? `<p>Example polar · Average ${(route.miles / (route.arrival - route.departure)).toFixed(1)} kn<br>Sailing ${hours(Math.max(0, route.arrival - route.departure - route.motorHours - delayMinutes / 60))} · Motoring ${hours(route.motorHours)}</p>` : ""}
            ${explore ? `<p>Tacks ${tacks} · Gybes ${gybes} · ${delayMinutes} min included in ETA</p>` : ""}
            ${sample || sailing ? `<p>Headwind exposure ${route.headwind.toFixed(1)} kn·h · ${route.legs.filter(l => l.midpoint && relativeAngle(l.midpoint.waveFrom, l.course) < 45).length} of ${route.legs.length} leg midpoints in head seas</p>` : ""}
            ${oppositionSummary(route)}
            <p>${route.turns} changes of grid direction · ${sample || sailing ? "Weighted wave exposure" : "Exposure"} ${route.dose.toFixed(2)} m²h</p>
            ${scenarioDetails(checks[index], !!comfort, propulsion === "fallback")}
            ${!gustFixture && index === selected && sample
              ? gustAdvisory(route, replay, Date.parse(date.value + "T00:00:00Z"), gustInput, now(), !!bench) : ""}
            ${gustFixture?.fixture && index === selected && sample && saved
              ? gustFixtureSection(route, saved, Date.parse(date.value + "T00:00:00Z"), locate, replay) : ""}`;
          const button = doc.createElement("button");
          button.type = "button";
          button.textContent = index === selected ? "Selected on map" : "Show on map";
          button.setAttribute("aria-pressed", String(index === selected));
          button.setAttribute("aria-label", (index === selected ? "Selected on map · " : "Show on map · ") + "Option " + (index + 1) + " · " + label);
          button.addEventListener("click", () => choose!(index));
          item.append(button);
          cards.append(item);
        });
      }
      paint();
    } catch (error) {
      results.replaceChildren();
      status.textContent = error instanceof Error ? error.message : "Could not plan this passage.";
      endpoints.preview([], status.textContent);
      stale("No option · " + status.textContent);
      const text = status.textContent;
      recover(/refresh|expired/i.test(text) ? ["refresh", "date"] : /deadline/i.test(text) ? ["deadline", "window"] : ["date", "window"]);
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); calculate(); });
  form.addEventListener("input", () => {
    suggestDeadline();
    endpoints.preview();
    doc.defaultView?.clearTimeout(expiry);
    results.replaceChildren();
    status.textContent = "Inputs changed. Find route options to recalculate.";
    stale("Inputs changed · Find route options to recalculate.");
  });
  results.addEventListener("click", event => {
    const target = event.target as Element | null;
    const track = target?.closest?.("svg [data-option]");
    if (track && choose) return choose(Number(track.getAttribute("data-option")));
    const row = target?.closest?.(".planner-compare tr[data-option]");
    if (row && choose) return choose(Number(row.getAttribute("data-option")), "table");
    if (target?.closest?.(".to-map")) {
      const area = endpoints.querySelector<HTMLDetailsElement>(".endpoint-map");
      if (area) area.open = true;
      const label = endpoints.querySelector<SVGElement>(".track-label[aria-pressed='true']") ?? endpoints.querySelector<SVGElement>(".track-label");
      (label ?? endpoints).scrollIntoView?.({ block: "center" });
      label?.focus();
    }
  });
  // One highlight for an option on the map, its card and its table row, from hover or keyboard focus.
  const emphasise = (index: string | null) => root.querySelectorAll("[data-option]").forEach(el =>
    el.classList.toggle("emphasis", index !== null && el.getAttribute("data-option") === index));
  const optionOf = (event: Event) => (event.target as Element | null)?.closest?.("[data-option]")?.getAttribute("data-option") ?? null;
  for (const on of ["mouseover", "focusin"]) root.addEventListener(on, event => emphasise(optionOf(event)));
  for (const off of ["mouseout", "focusout"]) root.addEventListener(off, () => emphasise(null));
  calculate();
  return root;
}
