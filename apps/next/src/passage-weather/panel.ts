import type { ArchiveReader, ArchiveEntry } from "../weather-archive.js";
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
  const cells = [...new Set(used.values())];
  const point = (p: {latitude:number;longitude:number}) => p.latitude + ", " + p.longitude;
  return [source, basisOf(c), "Freshness cutoff " + stamp(c.expiresAt),
    "Models unconfirmed. Provider issue, native grid, cadence and interpolation unknown. One five-day receipt, hourly UTC. Wind and waves from true north. Hourly endpoint averages on spans up to 8 km.",
    "Same water, maximum wind offset 12 km and wave offset 24 km. No bridging missing hours.",
    missing + " unsupported spans · " + field.length + " span-hours · " + cells.length + " point pairs",
    ...cells.map(p => "Requested " + point(p.requested) + " → wind " + point(p.wind.returned) + " · waves " + point(p.waves.returned) +
      " · runs " + (p.wind.run ?? "unknown") + " / " + (p.waves.run ?? "unknown") +
      " · " + stamp(p.valid[0]!) + " to " + stamp(p.valid.at(-1)!)),
    "Acquisition " + c.id + " · SHA-256 " + c.sha256];
}

/** No dependency on scenario time. Only explicit actions read local weather.
 * Edits discard the quote, the selected receipt and all derived displays. */
export function forecastPanel<T>(host: HTMLElement, archive: ArchiveReader, changed: () => void) {
  const doc = host.ownerDocument;
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, label: string, parent: HTMLElement = host) => {
    const node = doc.createElement(tag);
    node.textContent = label;
    parent.append(node);
    return node;
  };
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
  const reset = (why = "") => {
    controller?.abort();
    controller = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    answer = active = null;
    status.textContent = why;
    extra.replaceChildren();
    clear.hidden = true;
  };
  const finish = (why = "") => { reset(why); changed(); };
  clear.onclick = () => finish();
  function alarm(until: number, why: string) {
    if (timer !== null) clearTimeout(timer);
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
      const water = await prepared.water(signal);
      signal.throwIfAborted();
      const c = result.cohort;
      const view = estimate(route,c,Date.now(),constraints,prepared.criteria,water);
      const complete = view.samples.filter(s => s.estimate);
      const first = view.search.departures[0];
      const failures = [...new Set(view.samples.flatMap(s => s.failure?.reason ?? []))];
      status.textContent = basisOf(c) + " · " + result.units + " units · " +
        (complete.length ? new Set(complete.map(s=>s.departure)).size + " departures with estimates · all times UTC" :
          "No passage estimate. " + (view.missing ? "Missing water or cell coverage." : "Check the selected hours and fields.")) +
        (failures.length ? " Some options unavailable (" + failures.join(", ") + ")." : "");
      add("p",assumptions,extra);
      const info = add("details","",extra);
      add("summary","Forecast evidence",info);
      for (const text of details(view)) add("p",text,info);
      if (!c.historical) alarm(Math.min(c.expiresAt,first ?? Infinity),"Forecast or departure expired. Check again.");
      if (complete.length) {
        active = c;
        answer = prepared.project(view);
      }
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
      if (active && !active.historical && (Date.now() < active.assessedAt || Date.now() >= active.expiresAt))
        reset("Forecast expired or clock changed. Check again.");
      return answer;
    },
    reset,
  };
}
