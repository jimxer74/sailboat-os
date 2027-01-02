import { ageOf, cutoff, resolveLocal, validity } from "./reuse.js";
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
  " · received " + stamp(c.retrieved) + " · issue unknown";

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
export function forecastPanel<T>(host: HTMLElement, archive: ArchiveReader, changed: () => void, redraw: () => void, inspect?: () => void) {
  const doc = host.ownerDocument;
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, label: string, parent: HTMLElement = host) => {
    const node = doc.createElement(tag);
    node.textContent = label;
    parent.append(node);
    return node;
  };
  const intro = add("p","Experimental · next 13 hourly departures, or set times on the endpoints. Assumes zero current. Uses the retrieval age limit in Weather settings.");
  intro.className = "note";
  const controls = add("div","");
  const check = add("button","Plan with weather",controls);
  const history = add("details","",controls);
  add("summary","Historical replay",history);
  const replay = add("button","Replay saved forecast",history);
  const clear = add("button","Clear estimate",controls);
  if (inspect) {
    const points = add("button","Open separate point inspector",history);
    points.type = "button";
    points.onclick = inspect;
  }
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
  const badge = doc.getElementById("weather-status") ?? doc.createElement("div");
  const info = add("details","",badge);
  const summary = add("summary","",info);
  const evidence = add("div","",info);
  const newer = add("button","New forecast available · Recalculate to assess updated conditions",badge);
  newer.type = "button";
  newer.onclick = () => void run();
  let hours = 6;
  let previous = 0;
  let current: Estimate | null = null;
  let stale = "";
  let detect: (()=>Promise<void>) | null = null;
  let tab = "";
  let quoted: HTMLElement | null = null;
  let until = Infinity;
  function reset(why = "", keep = false) {
    controller?.abort();
    controller = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    until = Infinity;
    quoted = null;
    detect = null;
    answer = active = null;
    marks = [];
    status.textContent = why;
    extra.replaceChildren();
    clear.hidden = true;
    newer.hidden = true;
    if (!keep) {
      current = null;
      stale = "";
      badge.hidden = true;
      info.open = false;
      evidence.replaceChildren();
    }
  }
  const finish = (why = "") => { reset(why,!!stale); changed(); };
  clear.onclick = () => { reset(); changed(); };
  function present(view:Estimate) {
    const c = view.cohort;
    current = view;
    stale = "";
    badge.hidden = false;
    evidence.replaceChildren();
    const [provider,basis,,...lines] = details(view);
    for (const line of [provider!,basis!,
      "Model confirmation and issue unknown. Hourly UTC · " + stamp(c.pairs[0]!.valid[0]!) + " to " + stamp(c.pairs[0]!.valid.at(-1)!),
      assumptions, ...lines.slice(4,6), ...view.gaps]) add("p",line,evidence);
    const diagnostic = add("details","",evidence);
    add("summary","Sampling and acquisition details",diagnostic);
    for (const line of lines) add("p",line,diagnostic);
    add("p","https://open-meteo.com/ · https://creativecommons.org/licenses/by/4.0/ · averaged and projected here",diagnostic);
  }
  function tick() {
    const now = Date.now();
    if (timer !== null) clearTimeout(timer);
    let next = Infinity;
    let invalidated = false;
    if (quoted && (now >= until || now < previous)) {
      quoted.remove();
      quoted = null;
      until = Infinity;
      status.textContent = "Quote expired or clock changed. Plan again.";
    }
    if (current) {
      const c = current.cohort;
      const first = current.search.departures[0];
      const problem = validity(c,hours,now,previous,first);
      const complete = current.samples.filter(s=>s.estimate);
      if (problem && !stale) {
        stale = problem;
        invalidated = true;
        reset(problem + ". Plan again for current options.",true);
        if (complete.length) {
          const old = add("details","",evidence);
          evidence.prepend(old);
          add("summary","Previous estimates only · no longer current",old);
          for (const s of complete) add("p",s.pathId+" · "+s.strategy+" · "+stamp(s.departure)+" → "+stamp(s.estimate!.arrival),old);
        }
      }
      const partial = current.missing || current.samples.some(s=>s.failure?.reason==="forecast-gap");
      const coverage = partial ? "Partial coverage" : complete.length ? "Required coverage available" : "No passage estimate";
      const expiry = cutoff(c,hours);
      badge.dataset.old = String(!!stale || c.historical);
      summary.textContent = (doc.defaultView?.navigator?.onLine === false ? "Offline · " : "") +
        (stale ? stale+" · Previous evidence only · " : c.historical ? "Retrospective · "+stamp(first ?? c.retrieved)+" · " : "") +
        "Forecast retrieved "+ageOf(c.retrieved,now)+(stale ? "" : " · "+coverage) +
        (c.historical || stale ? "" : " · "+hours+" h limit · expires "+stamp(expiry))+" ⓘ";
      if (!stale && !c.historical) next = Math.min(expiry,first ?? Infinity);
      if (badge.isConnected && !c.historical) next = Math.min(next,now+60000);
    }
    previous = now;
    next = Math.min(next,until);
    if (Number.isFinite(next)) timer = setTimeout(()=>{ if (tick()) changed(); },Math.max(1,next-now));
    return invalidated;
  }
  function resume() {
    if (tick()) changed();
    else if (!doc.hidden) void detect?.();
  }
  doc.addEventListener("visibilitychange",resume);
  for (const name of ["pageshow","focus","online","offline"]) doc.defaultView?.addEventListener(name,resume);

  async function run(saved?: ArchiveEntry, consent?: { token:string; demand:Demand }) {
    if (!prepare || !bounds) return;
    const constraints = bounds;
    reset("Checking route and local weather…",!!stale);
    const { signal } = controller = new AbortController();
    clear.hidden = false;
    changed();
    try {
      const prepared = await prepare(signal);
      signal.throwIfAborted();
      const { route } = prepared;
      let coastMissing = false;
      const water = await prepared.water(signal).catch(() => {
        coastMissing = true;
        return () => false;
      });
      signal.throwIfAborted();
      const demand = demandForRoute(route,saved?.retrieved ?? Date.now(),constraints,saved?.id ?? null);
      const probe = () => access({...demand,local:true,validityHours:hours},signal);
      const resolve = (rows:Cohort[]) => resolveLocal(route,rows,Date.now(),hours,constraints,prepared.criteria,water);
      const local = saved ? null : await probe();
      signal.throwIfAborted();
      if (local?.nearby?.some(c=>c.assessedAt>Date.now()))
        return finish("Clock changed during weather lookup. Check the clock and plan again.");
      let view = resolve(local?.nearby ?? []);
      let quote:Quote|null = null;
      const request = {...demand,validityHours:hours};
      const incomplete = view && !view.samples.some(s=>s.estimate) && (view.missing ||
        !view.search.departures.length || view.samples.some(s=>s.failure?.reason==="forecast-gap"));
      if (incomplete)
        request.points = route.points.slice(0,route.fixedCount);
      if (consent && JSON.stringify(consent.demand) !== JSON.stringify(request)) return finish("Route or time changed. Plan again.");
      let note = local?.expired && !view ? stale ? "Expired forecast. " : "Expired forecast. Previous estimates unavailable after reload. " : "";
      const need = !view || incomplete &&
        !request.points.every(p=>view!.cohort.pairs.some(pair=>pair.requested.latitude===p.latitude && pair.requested.longitude===p.longitude));
      if (need && !saved && (coastMissing || doc.defaultView?.navigator?.onLine === false)) {
        note += coastMissing ? "Check local coastline coverage." : "Offline · Required coverage unavailable.";
      } else if (need) {
        try {
          quote = await access(request,signal,consent?.token);
          signal.throwIfAborted();
          if (quote.cohort) {
            view = estimate(route,quote.cohort,Date.now(),constraints,prepared.criteria,water);
            note = "";
          } else note += quote.message;
        } catch (error) {
          if (!view) throw error;
          note += "Download unavailable. Showing local points only.";
        }
      }
      signal.throwIfAborted();
      if (view) {
        const c = view.cohort;
        const now = Date.now();
        if (!saved && (validity(c,hours,now,c.assessedAt) || demandForRoute(route,now,constraints,null).first !== demand.first))
          return finish("Time changed. Plan again.");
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
        status.textContent = basisOf(c) + " · " + (quote?.units ?? 0) + " units · " +
          (complete.length ? new Set(complete.map(s=>s.departure)).size + " departures with estimates. Times below are UTC." :
            "No passage estimate. " + why) +
          (complete.length && view.missing ? " Some paths lack coverage. See weather details." : "") +
          (failures.length && (!view.missing || complete.length) ? " Some options are unavailable. " + failures.join(". ") + "." : "") +
          (motor && failures.length ? " The provisional 6 kn motor estimate is still shown." : "");
        add("p",assumptions,extra);
        active = c;
        add("p","Forecast points only at the locations shown. Use Show the whole route to include them on the map.",extra);
        layers(c,first ?? (c.historical ? demand.first : Math.ceil(now/hour)*hour));
        present(view);
        if (complete.length) answer = prepared.project(view);
        if (!c.historical && complete.length) {
          let checking = false;
          detect = async () => {
            if (checking || !newer.hidden) return;
            checking = true;
            try {
              const rows = (await probe()).nearby ?? [];
              if (signal.aborted) return;
              if (tick()) { changed(); return; }
              const supported = rows.some(row => {
                if (row.retrieved <= c.retrieved) return false;
                const updated = resolve([row]);
                return updated && complete.every(s => updated.samples.some(t=>t.estimate &&
                  t.departure===s.departure && t.pathId===s.pathId && t.strategy===s.strategy));
              });
              if (supported) newer.hidden = false;
            } catch { /* Offline inspection retains its own original evidence. */ }
            finally { checking = false; }
          };
        }
      } else {
        status.textContent = "";
        if (!stale) {
          badge.hidden = false;
          summary.textContent = note || "Weather unavailable";
          add("p","No current estimates. Check endpoint times or use Historical replay for older evidence.",evidence);
        }
      }
      if (note) status.textContent += " "+note;
      if (quote?.token && !saved && !consent) showQuote(request,quote);
      tick();
      changed();
    } catch (error) {
      if (!signal.aborted) finish(error instanceof Error ? error.message : "Route forecast unavailable");
    }
  }
  function showQuote(demand: Demand, q: Quote) {
    const token = q.token!;
    const group = quoted = add("div","",extra);
    add("p",source + ". Separate downloads have unverified model runs. Both layers must come from one batch · " + q.units +
      " units · two requests · no paid use or retries. Sends these points (latitude, longitude) to Open-Meteo:",group);
    add("p",demand.points.map(p => p.latitude + ", " + p.longitude).join(" · "),group);
    add("p","Needed " + stamp(demand.first) + " to " + stamp(demand.last) + ". Requests " + stamp(q.first) + " to " +
      stamp(q.last) + ". Hourly 10 m wind and gusts (kn), wave height (m), period (s), directions (° from). No hard byte cap.",group);
    add("p","Free noncommercial access. The service may count both requests even if cancelled after sending. Forecast download size varies.",group);
    const button = add("button","Confirm noncommercial use and download once",group);
    button.type = "button";
    button.onclick = () => { if (Date.now() < q.until) void run(undefined,{ token,demand }); };
    until = q.until;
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
    setValidity(value:number) {
      if (!Number.isInteger(value) || value<1 || value>6 || hours===value) return;
      hours=value;
      if (quoted && current && quoted.isConnected) {
        quoted.remove();
        quoted = null;
        until = Infinity;
        status.textContent = "Validity changed. Plan again for a new quote.";
      } else if (quoted || controller && !active) return finish("Validity changed. Plan again.");
      if (tick()) changed();
    },
    read(identity: string, times: Constraints | null, work: typeof prepare, page="map") {
      if (identity !== key) { reset(); key = identity; }
      host.hidden = !work;
      prepare = work;
      bounds = times;
      check.disabled = replay.disabled = !times;
      if (work && !times) status.textContent = "Check your endpoint times.";
      tick();
      if (tab !== page && detect) queueMicrotask(resume);
      tab = page;
      return answer;
    },
    credit: () => marks.length ? (active?.historical ? "Retrospective" : "Actual forecast") + " · Open-Meteo/DWD CC BY 4.0" : "",
    marks: () => marks,
    reset,
  };
}
