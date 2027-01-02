import { paintSpot } from "../weather-spot.js";
import { writeProblem } from "../routes.js";
import type { ArchiveReader, ArchiveEntry, Layer } from "../weather-archive.js";
import type { Constraints } from "../passage-timing/schedule.js";
import { demandForRoute, estimate, type corridorOf, type WaterCheck } from "./estimate.js";
import { hour, type Cohort, type Demand, type Quote } from "./cohort.js";

type Corridor = ReturnType<typeof corridorOf>;
export type Estimate = ReturnType<typeof estimate>;
export type Prepared<T> = {
  route: Corridor;
  water: (signal: AbortSignal) => Promise<WaterCheck>;
  criteria: Parameters<typeof estimate>[4];
  project(result: Estimate): T;
};
const stamp = (at: number) => new Date(at).toISOString().slice(0,16).replace("T"," ") + " UTC";
export const assumptions = "Experimental · provisional yacht speeds, motor 6 kn. Assumes zero current. No tidal, clearance or safety assessment. Gust and period are diagnostic only. Limits remain unknown.";
export const source = "Open-Meteo · DWD ICON Global + GWAM requested · CC BY 4.0";
export const basisOf = (c: Cohort) => (c.historical ? "Retrospective" : "Actual forecast") +
  " · received " + stamp(c.retrieved) + " · issue unknown · " + c.sha256.slice(0,10);

function details(result: Estimate) {
  const { cohort:c, used, field, missing } = result;
  const cells = c.pairs;
  const point = (p: {latitude:number;longitude:number}) => p.latitude + ", " + p.longitude;
  const w = result.criteria;
  return [source, basisOf(c), "Freshness cutoff " + stamp(c.expiresAt),
    "Assumed speeds from experimental tables. Full sail 6–18 kn of wind, reefed 6–24 kn, wind angles 45–180°. No tacking model.",
    "Example preferences " + w.preferredWindMinKn + "–" + w.preferredWindMaxKn + " kn at " + w.preferredAngleMinDeg +
      "–" + w.preferredAngleMaxDeg + "°. Trip wave height preference " + w.maxWaveM + " m. No assessment of gust or period limits.",
    "Models unconfirmed. Issue, native grid, cadence and provider interpolation unknown. Hourly UTC. Wind in kn and wave height in m. Directions assumed from true north. Hourly endpoint averages on spans up to 8 km.",
    "Same water, maximum wind offset 12 km and wave offset 24 km. No bridging missing hours.",
    missing + " unsupported spans · " + field.length + " span-hours · " + cells.length + " point pairs",
    result.splits + " spans divided where two verified sample ranges overlap.",
    ...result.gaps,
    ...cells.map(p => (Array.from(used.values()).includes(p) ? "Used. " : "Point only. ") + "Requested " + point(p.requested) + " → wind " + point(p.wind.returned) + " · waves " + point(p.waves.returned) +
      " · runs " + (p.wind.run ?? "unknown") + " / " + (p.waves.run ?? "unknown") +
      " · " + stamp(p.valid[0]!) + " to " + stamp(p.valid.at(-1)!)),
    "Acquisition " + c.id + " · SHA-256 " + c.sha256];
}

/** No dependency on scenario time. Only explicit actions read local weather.
 * Edits discard the quote, the selected receipt and all derived displays. */
export function forecastPanel<T>(host: HTMLElement, archive: ArchiveReader, changed: () => void, redraw: () => void) {
  const doc = host.ownerDocument;
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, label: string, parent: HTMLElement = host) => {
    const node = doc.createElement(tag);
    node.textContent = label;
    parent.append(node);
    return node;
  };
  const intro = add("p","Experimental · next 13 hourly departures, or set times on the endpoints. Assumes zero current. Reuses one saved batch for up to six hours.");
  intro.className = "note";
  const controls = add("div","");
  const check = add("button","Check route forecast",controls);
  const replay = add("button","Replay saved forecast",controls);
  const clear = add("button","Clear estimate",controls);
  for (const b of [check,replay,clear]) b.type = "button";
  const status = add("p","");
  status.setAttribute("role","status");
  const extra = add("div","");
  const access = archive.passage!;
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let key = "";
  let answer: T | null = null;
  let prepare: ((signal: AbortSignal) => Promise<Prepared<T>>) | null = null;
  let bounds: Constraints | null = null;
  let active: Cohort | null = null;
  let deadline = Infinity;
  type Mark = { id: string; place: [number,number]; element: HTMLElement };
  let marks: Mark[] = [];
  function layers(c: Cohort, first: number) {
    const group = add("div","",extra);
    const layer = add("select","",group);
    layer.setAttribute("aria-label","Forecast markers");
    for (const [key,label] of [["wind","Wind · kn"],["gusts","Gusts · kn"],["waves","Waves · m"]] as const)
      add("option",label,layer).value = key;
    const valid = add("select","",group);
    valid.setAttribute("aria-label","Valid forecast hour");
    const cells = c.pairs;
    const hours = [...new Set(cells.flatMap(p => p.valid))].filter(t => c.historical || t >= first).sort((a,b)=>a-b);
    for (const t of hours) add("option",stamp(t),valid).value = String(t);
    layer.querySelector("option")!.selected = true;
    const initial = [...valid.options].find(o => Number(o.value) >= first) ?? valid.querySelector("option");
    if (initial) initial.selected = true;
    const describe = add("p","",extra);
    function draw() {
      const mode = layer.value as Layer;
      const seen = new Set<string>();
      const values:string[] = [];
      marks = cells.flatMap(pair => {
        const i = pair.valid.indexOf(Number(valid.value));
        const cell = mode === "waves" ? pair.waves : pair.wind;
        const { longitude,latitude } = cell.returned;
        const id = "forecast-" + longitude + "/" + latitude;
        if (i < 0 || seen.has(id)) return [];
        seen.add(id);
        const at = (name:string) => cell.fields.find(f => f.name === name)?.values[i] ?? null;
        const value = at(mode === "wind" ? "wind_speed_10m" : mode === "waves" ? "wave_height" : "wind_gusts_10m");
        const fromDeg = at(mode === "waves" ? "wave_direction" : "wind_direction_10m");
        const periodS = mode === "waves" ? at("wave_period") : null;
        const label = (value ?? "?") + (mode === "waves" ? " m" : " kn") + " from " + (fromDeg ?? "?") + "°" +
          (periodS === null ? "" : " · " + periodS + " s") + " at " + latitude.toFixed(3) + ", " + longitude.toFixed(3);
        values.push(label);
        const element = doc.createElement("div");
        element.className = "weather-spot";
        element.setAttribute("aria-label",label);
        paintSpot(doc,element,mode,{value,fromDeg,periodS});
        return [{id,element,place:[longitude,latitude] as [number,number]}];
      });
      describe.textContent = values.join(" · ") || "No values for this hour";
    }
    layer.onchange = valid.onchange = () => { draw(); redraw(); };
    draw();
  }
  const reset = (why = "") => {
    controller?.abort();
    controller = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    deadline = Infinity;
    answer = active = null;
    marks = [];
    status.textContent = why;
    extra.replaceChildren();
    clear.hidden = true;
  };
  const finish = (why = "") => { reset(why); changed(); };
  clear.onclick = () => finish();
  const resume = () => {
    if (Date.now() >= deadline || active && Date.now() < active.assessedAt)
      finish("Time or quote expired. Check again.");
  };
  doc.addEventListener("visibilitychange",resume);
  doc.defaultView?.addEventListener("pageshow",resume);
  function alarm(until: number, why: string) {
    if (timer !== null) clearTimeout(timer);
    deadline = until;
    timer = setTimeout(() => finish(why),Math.max(0,until-Date.now()+1));
  }
  async function run(saved?: ArchiveEntry, consent?: { token:string; demand:Demand }) {
    if (!prepare || !bounds) return;
    const constraints = bounds;
    reset("Checking the route and saved coverage…");
    const { signal } = controller = new AbortController();
    clear.hidden = false;
    changed();
    try {
      const prepared = await prepare(signal);
      signal.throwIfAborted();
      const { route } = prepared;
      const demand = demandForRoute(route,saved?.retrieved ?? Date.now(),constraints,saved?.id ?? null);
      if (consent && JSON.stringify(consent.demand) !== JSON.stringify(demand)) return finish("Route or time changed. Check again.");
      const result = await access(demand,signal,consent?.token);
      signal.throwIfAborted();
      if (!result.cohort) {
        status.textContent = result.message;
        if (result.token && !saved && !consent) showQuote(demand,result);
        return;
      }
      let coastMissing = false;
      const water = await prepared.water(signal).catch(() => {
        coastMissing = true;
        return () => false;
      });
      signal.throwIfAborted();
      const c = result.cohort;
      const now = Date.now();
      if (!saved && demandForRoute(route,now,constraints,null).first !== demand.first)
        return finish("Departure hour changed. Check again.");
      const view = estimate(route,c,now,constraints,prepared.criteria,water);
      const complete = view.samples.filter(s => s.estimate);
      const first = view.search.departures[0];
      const failures = [...new Set(view.samples.flatMap(s => s.failure && s.failure.reason !== "forecast-gap" ?
        [writeProblem(s.failure.reason)] : []))];
      const motor = complete.some(s => s.strategy === "bare");
      const why = coastMissing ? "Coastline data are incomplete around the forecast points. Check local map coverage." :
        view.gaps.length ? view.gaps[0] + " Shorten the route or check a forecast for the whole route." :
        !first || view.samples.some(s => s.failure?.reason === "forecast-gap") ?
          "Hourly coverage is incomplete for these times. Try an earlier departure within the forecast." :
          "No strategy could finish at these times. Try another departure.";
      status.textContent = basisOf(c) + " · " + result.units + " units · " +
        (complete.length ? new Set(complete.map(s=>s.departure)).size + " departures with estimates. Receipt times are UTC." :
          "No passage estimate. " + why) +
        (complete.length && view.missing ? " Some paths lack coverage. See Forecast evidence." : "") +
        (failures.length && (!view.missing || complete.length) ? " Some options are unavailable. " + failures.join(". ") + "." : "") +
        (motor && failures.length ? " Motoring is still available." : "");
      add("p",assumptions,extra);
      active = c;
      add("p","Forecast points only at the locations shown. Use Show the whole route to include them on the map.",extra);
      layers(c,first ?? (c.historical ? demand.first : Math.ceil(now/hour)*hour));
      const info = add("details","",extra);
      add("summary","Forecast evidence",info);
      for (const text of details(view)) add("p",text,info);
      add("p","https://open-meteo.com/ · https://creativecommons.org/licenses/by/4.0/ · averaged and projected here",info);
      if (!c.historical) alarm(Math.min(c.expiresAt,first ?? Infinity),"Forecast or departure expired. Check again.");
      if (complete.length) answer = prepared.project(view);
      changed();
    } catch (error) {
      if (!signal.aborted) finish(error instanceof Error ? error.message : "Route forecast unavailable");
    }
  }
  function showQuote(demand: Demand, q: Quote) {
    const token = q.token!;
    add("p",source + ". " + q.covered + "/" + demand.points.length + " requests cached. One batch · " + q.units +
      " units · two requests · no paid use or retries. Sends these points (latitude, longitude) to Open-Meteo:",extra);
    add("p",demand.points.map(p => p.latitude + ", " + p.longitude).join(" · "),extra);
    add("p","Needed " + stamp(demand.first) + " to " + stamp(demand.last) + ". Requests " + stamp(q.first) + " to " +
      stamp(q.last) + ". Hourly 10 m wind and gusts (kn), wave height (m), period (s), directions (° from). No hard byte cap.",extra);
    add("p","Free noncommercial access. The service may count both requests even if cancelled after sending. Forecast download size varies.",extra);
    const button = add("button","Confirm noncommercial use and download once",extra);
    button.type = "button";
    button.onclick = () => { if (Date.now() < q.until) void run(undefined,{ token,demand }); };
    alarm(q.until,"Quote expired. Check again.");
  }
  check.onclick = () => void run();
  replay.onclick = async () => {
    reset("Reading saved forecasts…");
    const { signal } = controller = new AbortController();
    clear.hidden = false;
    changed();
    try {
      const list = await archive.list(signal);
      signal.throwIfAborted();
      status.textContent = list.length ? "Choose a receipt for retrospective playback. No download." : "No saved forecasts.";
      for (const entry of list) {
        const button = add("button",stamp(entry.retrieved) + " · " + entry.bounds.map(x=>x.toFixed(2)).join(", "),extra);
        button.type = "button";
        button.onclick = () => void run(entry);
      }
    } catch { if (!signal.aborted) finish("Local archive unavailable."); }
  };
  reset();
  return {
    read(identity: string, times: Constraints | null, work: typeof prepare) {
      if (identity !== key) { reset(); key = identity; }
      host.hidden = !work;
      prepare = work;
      bounds = times;
      check.disabled = replay.disabled = !times;
      if (work && !times) status.textContent = "Check your endpoint times.";
      if (Date.now() >= deadline || active && Date.now() < active.assessedAt)
        reset("Forecast expired or clock changed. Check again.");
      return answer;
    },
    credit: () => marks.length ? (active?.historical ? "Retrospective" : "Actual forecast") + " · Open-Meteo/DWD CC BY 4.0" : "",
    marks: () => marks,
    reset,
  };
}
