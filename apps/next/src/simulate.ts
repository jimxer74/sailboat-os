/**
 * Simulate: one calculated passage on the map, its sail plan under it, and the phase that is looked at below that.
 *
 * It draws what was worked out for Compare and works out no route and no weather. One time moves all of it. The map is the
 * one of Plan, in an element of its own. Where a browser cannot show it, the still chart is there, as it is until it opens.
 */
import { drawYacht } from "./boat.js";
import { drawChart, placeAt, type Chart } from "./chart.js";
import type { Place } from "./angle.js";
import { describeSea, writeSea, type SeaExposure, type SeaFilter } from "./sea-exposure.js";
import type { SailActivities } from "./sail-activities.js";
import { compass, exactly, position } from "./format.js";
import { momentAt, writeOverAt, type Moment } from "./inspect.js";
import { openPlanMap, type Mark, type PlanMap } from "./map/embed.js";
import type { Daylight } from "./opportunity.js";
import { waveColour, windColour } from "./ramp.js";
import { apparentWind, eventsOf, legAt, lightOf, nameOf, phaseAt, phasesOf, sideOf, stepFor, stopsOf, writeLight, type Leg, type PassageEvent, type Phase } from "./sail-plan.js";
import { arrangement, cutOf, setWord } from "./sail-configurations.js";
import { drawBoat, sailsFor } from "./sailing.js";
import { area, showLand, showNames, type ChartRoute } from "./study.js";
import { timeStrip } from "./time-strip.js";
import { paintSpot } from "./weather-spot.js";
import type { Layer, Spot } from "./weather-archive.js";

const SVG = "http://www.w3.org/2000/svg";
const MODES = { sail: "Sail", assisted: "Sail + engine", steadied: "Motor + reefed main", motor: "Motor", unknown: "Not known" } as const;

export type Passage = {
  /** The sea that is looked for, and where it is on this passage. */
  sea?: { filter: SeaFilter; found: SeaExposure } | null;
  activities?: SailActivities;
  /** The same for the same calculated passage, whatever else is drawn again. */
  id: string; title: string; moments: Moment[]; legs: readonly Leg[]; arrives: boolean; chart: ChartRoute | null;
  daylight: Daylight | null; utcOffsetMinutes: number; when: (time: number) => string;
};
export type Simulation = {
  show: (passage: Passage) => void;
  /** Nothing of it is left to be seen. */
  clear: () => void;
  set: (time: number) => void;
  stops: () => readonly number[];
};

/** `go` is for a time that is chosen by hand, and `touched` for the moment a hand is laid on the time or the map. */
export function mountSimulation(doc: Document, { go, touched, still: noMap }: { go: (time: number) => void; touched: () => void; /** There is no map to fill the window with. */ still: () => void }): Simulation {
  const get = <T extends HTMLElement>(id: string): T => doc.getElementById(id) as T;
  const make = (tag: string, text = "", className = ""): HTMLElement => {
    const element = doc.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const draw = (parent: Element, tag: string, attributes: Record<string, string | number>): SVGElement => {
    const element = doc.createElementNS(SVG, tag) as SVGElement;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.append(element);
    return element;
  };
  const choose = (time: number) => { touched(); go(time); };
  const strip = timeStrip(get("inspect-strip"), get("inspect-track"), { pick: go, touched });

  let passage: Passage | null = null;
  let key = "";
  let phases: Phase[] = [], events: PassageEvent[] = [], stops: number[] = [];
  let now = NaN;
  let layer: Layer = "wind";
  let chart: Chart | null = null;
  let map: PlanMap | null = null;
  let mapState: "not asked" | "asked" | "moving" | "still" = "not asked";
  let fitted = "";
  let eventMarks: Mark[] = [];
  const spots: HTMLElement[] = [];
  const yacht = make("div", "", "map-yacht"), boat = drawBoat(doc, "yacht on-route");
  yacht.setAttribute("aria-hidden", "true");
  yacht.append(boat.element);

  const lonLat = (place: Place) => passage!.chart!.frame.geographic(place) as unknown as readonly [number, number];
  const placeNow = () => placeAt(passage!.chart!.steps, now);
  const modeIn = ({ mode }: Phase) => mode ?? "unknown";

  function openMap(): void {
    if (mapState !== "not asked") return;
    mapState = "asked";
    const still = () => { map = null; mapState = "still"; showMap(); noMap(); };
    void openPlanMap(get("inspect-map"), area, showLand, showNames, { tapped, moved: () => {}, viewed: ({ nearest, farthest, names }) => {
      const credit = get("inspect-credit");
      credit.dataset.names = String(names);
      credit.textContent = credit.textContent!.replace(/(Protomaps · )?© OpenStreetMap/, `${names ? "Protomaps · " : ""}© OpenStreetMap`); get<HTMLButtonElement>("inspect-in").disabled = nearest; get<HTMLButtonElement>("inspect-out").disabled = farthest; }, failed: still }).then((opened) => {
      if (!opened) return still();
      map = opened;
      mapState = "moving";
      showMap();
    });
  }
  /** Nearest in time to where the way was tapped. Away from the way a tap says nothing. */
  function tapped(place: readonly [number, number]): void {
    const steps = passage?.chart?.steps;
    if (!steps) return;
    const [x, y] = passage!.chart!.frame.project(place);
    let best = { away: Infinity, at: NaN };
    for (const { start, end, from, until } of steps) {
      const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
      const part = Math.min(1, Math.max(0, ((x - start[0]) * dx + (y - start[1]) * dy) / (dx * dx + dy * dy || 1)));
      const away = Math.hypot(x - start[0] - dx * part, y - start[1] - dy * part);
      if (away < best.away) best = { away, at: from + (until - from) * part };
    }
    const all = steps.reduce((sum, { start, end }) => sum + Math.hypot(end[0] - start[0], end[1] - start[1]), 0);
    if (best.away < all / 15) choose(Math.round(best.at / 60_000) * 60_000);
  }
  function showMap(): void {
    const route = passage?.chart ?? null;
    get("inspect-frame").hidden = get("inspect-legend").hidden = !route;
    get("inspect-frame").dataset.moving = String(mapState === "moving");
    get("inspect-credit").hidden = mapState !== "moving";
    get("inspect-tools").dataset.still = String(mapState !== "moving");
    if (!route || !map) return;
    map.setRoutes([], route.other ? [route.other.map(lonLat)] : []);
    map.setTrack(phases.map((phase) => {
      const steps = route.steps.filter(({ from, until }) => from >= phase.from && until <= phase.until);
      return { mode: phase.mode, places: steps.length ? [lonLat(steps[0]!.start), ...steps.map(({ end }) => lonLat(end))] : [] };
    }).filter(({ places }) => places.length));
    eventMarks = events.map((event, index) => {
      const mark = make("button", "", "event-mark");
      mark.setAttribute("type", "button");
      mark.dataset.kind = event.kind;
      mark.append(make("i"), make("span", event.title));
      mark.setAttribute("aria-label", `${event.title}, ${passage!.when(event.at)}`);
      mark.addEventListener("click", (press) => { press.stopPropagation(); choose(event.at); });
      // Nothing is gained over the ground while she reefs, so the end of it is at the same place as its beginning.
      const before = events[index - 1];
      mark.hidden = !!before && String(placeAt(route.steps, before.at).place) === String(placeAt(route.steps, event.at).place);
      return { id: `event-${index}`, element: mark, place: lonLat(placeAt(route.steps, event.at).place) };
    });
    const shape = JSON.stringify(route.route);
    if (fitted !== shape) { fitted = shape; fit(); }
    drawMarks();
  }
  const fit = () => { const route = passage?.chart; if (route) map?.fit([...route.route, ...(route.other ?? [])].map(lonLat)); };
  /** Show markers for this hour and layer at their own coordinates. */
  function seaNow(): Spot[] {
    if (get("inspect-layer").hidden) return [];
    const last = passage!.moments.at(-1)!.until;
    // The arrival belongs to the stretch that it ends.
    const at = now === last ? now - 1 : now;
    return passage!.chart!.field.filter(({ from, until, product }) => at >= from && at < until &&
      (!product || product === "both" || product === (layer === "waves" ? "waves" : "wind"))).map(({ place, windKn, gustKn, windFromDeg, waveM, waveFromDeg, periodS }) => ({
      place: [place[0], place[1]], value: layer === "waves" ? waveM : layer === "gusts" ? gustKn : windKn, fromDeg: layer === "waves" ? waveFromDeg : windFromDeg,
      periodS: layer === "waves" ? periodS : null, windKn: layer === "gusts" ? windKn : null, conflict: false,
    }));
  }
  function drawMarks(): void {
    if (!map || !passage?.chart) return;
    const { place, step } = placeNow();
    boat.element.style.setProperty("transform", `rotate(${Math.round(step.headingDeg - 90)}deg)`);
    map.set([
      ...seaNow().map((spot, index) => {
        const element = (spots[index] ??= make("div", "", "weather-spot"));
        element.setAttribute("role", "img");
        paintSpot(doc, element, layer, spot);
        const from = spot.fromDeg === null ? "" : ` from ${compass(spot.fromDeg)}`;
        element.setAttribute("aria-label", `${{ wind: "Wind", gusts: "Gusts", waves: "Waves" }[layer]} ${spot.value === null ? "not known" : `${Number(spot.value.toFixed(1))} ${layer === "waves" ? "m" : "kn"}`}${from}`);
        return { id: `weather-${index}`, element, place: spot.place };
      }),
      ...eventMarks,
      { id: "yacht", element: yacht, place: lonLat(place) },
    ]);
  }

  /** As in the picture of a phase: the yacht bow up, and what comes at her from where it comes. */
  function smallPicture({ mode, point, moments, sails }: Phase): SVGElement {
    const svg = doc.createElementNS(SVG, "svg") as SVGElement;
    svg.setAttribute("viewBox", "-24 -24 48 48");
    svg.setAttribute("aria-hidden", "true");
    const first = moments[0];
    if (mode === null || !first) {
      draw(svg, "text", { class: "metric", "text-anchor": "middle", y: 6 }).textContent = "?";
      return svg;
    }
    const { element, set } = drawYacht(doc);
    element.setAttribute("transform", "scale(1.25)");
    set(sailsFor(mode === "motor" || mode === "steadied" ? "Motor" : point, first.windFromBowDeg, cutOf(sails)) ?? { main: null, jib: null });
    svg.append(element);
    if (first.windFromBowDeg !== null && first.windKn !== null) draw(svg, "path", { d: "M-1.4-24H1.4V-19H4L0-14L-4-19H-1.4Z", class: "blows", fill: windColour(first.windKn), transform: `rotate(${Math.round(first.windFromBowDeg)})` });
    return svg;
  }
  function drawPlan(): void {
    const { daylight, when, activities } = passage!;
    const known = lightOf(phases[0]!.from, phases.at(-1)!.until, daylight).some(({ kind }) => kind !== "unknown");
    get("inspect-phases").replaceChildren(...phases.map((phase) => {
      const card = make("button", "", "phase");
      card.setAttribute("type", "button");
      card.dataset.mode = modeIn(phase);
      card.style.setProperty("--part", String((phase.until - phase.from) / 3_600_000));
      const light = lightOf(phase.from, phase.until, daylight);
      if (known) {
        const band = make("span", "", "phase-light");
        band.append(...light.map(({ kind, from, until }) => { const part = make("i"); part.dataset.light = kind; part.style.setProperty("flex-grow", String(until - from)); return part; }));
        card.append(band);
      }
      const long = exactly(phase.until - phase.from);
      const name = phase.sails?.to ? "Reefing" : phase.mode === null ? "Not known" : phase.mode === "motor" || phase.mode === "steadied" ? "Motor" : phase.point!;
      card.append(smallPicture(phase), make("span", "", "phase-mode"), make("b", name), ...(phase.tack ? [make("small", `${phase.tack} tack`)] : []), ...(phase.sails && !phase.sails.to ? [make("small", setWord(phase.sails))] : []), ...(phase.mode === "assisted" ? [make("small", "with engine")] : []), make("small", long));
      const change = activities?.changes.find(({ at }) => at >= phase.from && at < phase.until);
      if (change) card.append(make("small", change.startsIn === "dark" ? "Night start" : change.startsIn === "light" ? "Day start" : "Light unknown"));
      card.setAttribute("aria-label", `${nameOf(phase)}${phase.sails && !phase.sails.to ? `, ${arrangement(phase.sails.set).toLowerCase()}` : ""}, ${long} from ${when(phase.from)}${known ? `, ${writeLight(light).toLowerCase()}` : ""}`);
      card.addEventListener("click", () => choose(phase.from));
      return card;
    }));
    const there = [...new Set(phases.map(modeIn))];
    get("inspect-legend").replaceChildren(...(["motor", "steadied", "assisted", "sail", "unknown"] as const).filter((mode) => there.includes(mode)).map((mode) => { const item = make("li", MODES[mode]); item.dataset.mode = mode; return item; }));
  }

  /** What is looked for, and a button for each time she is in it. */
  function drawSea(): void {
    const { sea, when } = passage!;
    get("inspect-sea").hidden = !sea;
    if (!sea) return;
    const { title, note } = describeSea(sea.filter), said = writeSea(sea.found);
    const text = make("p");
    text.append(make("b", title), ` ${note}: ${[said.text, said.note].filter(Boolean).join(", ")}`);
    get("inspect-sea").replaceChildren(text, ...sea.found.parts.filter(({ kind }) => kind === "match").map(({ from, until }) => {
      const button = make("button", `${when(from).slice(-5)}–${when(until).slice(-5)}`);
      button.setAttribute("type", "button");
      button.setAttribute("aria-label", `Go to ${title.toLowerCase()}, ${when(from)} to ${when(until)}`);
      button.addEventListener("click", () => choose(from));
      return button;
    }));
  }

  /** The phase at the time, as it is then. */
  function drawDetail(): void {
    const { legs, daylight, when, activities } = passage!;
    const index = phaseAt(phases, now), phase = phases[index]!;
    const moment = phase.moments.length ? momentAt(phase.moments, now) : null;
    const leg = moment && legAt(legs, moment.from);
    const felt = moment && apparentWind(moment.windKn, leg);
    [...get("inspect-phases").children].forEach((card, each) => card.setAttribute("aria-pressed", String(each === index)));
    for (const [each, { element }] of eventMarks.entries()) element.dataset.now = String(events[each]!.at === now);
    get("inspect-phase").textContent = `${when(now)} · ${nameOf(phase)}`;
    const light = lightOf(phase.from, phase.until, daylight);
    get("inspect-phase-note").textContent = `Phase ${index + 1} of ${phases.length} · ${exactly(phase.until - phase.from)}, ${when(phase.from).slice(-5)} to ${when(phase.until).slice(-5)}${phase.mode === "motor" && moment?.sail ? ` · engine time ${moment.sail.split(", ")[1]}` : ""} · ${writeLight(light)}`;

    if (activities) {
      const change = activities.changes.find(({ at, until }) => at < phase.until && until > phase.from);
      const note = get("inspect-phase-note");
      if (change) {
        const where = change.start && passage!.chart ? passage!.chart.frame.geographic(change.start) : null;
        const time = !change.complete || change.unknownMs ? "Night duration unknown" : `${change.darkMs ? exactly(change.darkMs) : "0 min"} in darkness`;
        note.textContent += ` · Modelled change from ${when(change.at)}${where ? " near " + position(where[1], where[0]) : ""} · ${time}`;
      } else if (activities.complete && !activities.changes.length) {
        note.textContent += " · No modelled sail changes underway";
      }
      if (!activities.complete) note.textContent += " · Incomplete trace";
    }
    const angle = (deg: number | null | undefined) => (deg === null || deg === undefined ? null : `${Math.abs(Math.round(deg))}° ${Math.round(deg) === 0 ? "ahead" : Math.abs(Math.round(deg)) === 180 ? "astern" : sideOf(deg)}`);
    const number = (value: number | null | undefined, unit: string, digits = 1) => (value === null || value === undefined ? null : `${Number(value.toFixed(digits))} ${unit}`);
    const waveFrom = leg?.waveFromDeg == null || moment?.waveAngleDeg == null ? null : (((leg.waveFromDeg - leg.headingDeg) % 360) + 540) % 360 - 180;
    const figures: [name: string, value: string | null, note?: string | null, colour?: string][] = [
      ["Apparent wind", felt && number(felt.kn, "kn", 0), felt && angle(felt.deg), felt ? windColour(felt.kn) : undefined],
      ["True wind", number(moment?.windKn, "kn", 0), [angle(moment?.windFromBowDeg) ?? (moment?.windAngleDeg == null ? null : `${Math.round(moment.windAngleDeg)}° off the bow`), moment?.gustKn == null ? "gusts not known" : `gusts ${Math.round(moment.gustKn)}`].filter(Boolean).join(", "), moment?.windKn == null ? undefined : windColour(moment.windKn)],
      moment?.sails?.to ? ["Boat speed", "Not counted", "progress excluded during reefing, motion unknown"] : ["Boat speed", number(leg?.stwKn, "kn"), leg && (moment?.sails && moment.sail?.startsWith("Motor") ? `assumed, ${number(leg.sogKn, "kn")} over ground` : leg.sailOnlyKn === undefined ? `${number(leg.sogKn, "kn")} over ground` : `assumed with engine, ${number(leg.sailOnlyKn, "kn")} under sail alone`)],
      ["Heading", leg ? `${String(Math.round(leg.headingDeg) % 360).padStart(3, "0")}°` : null, leg && Math.round(leg.headingDeg) !== Math.round(leg.courseDeg) ? `course ${String(Math.round(leg.courseDeg) % 360).padStart(3, "0")}°` : null],
      moment?.waveM === 0 ? ["Waves", "None", "flat water"] : ["Waves", moment && (moment.waveM !== null || moment.periodS !== null) ? `${number(moment.waveM, "m", 2) ?? "?"} · ${number(moment.periodS, "s") ?? "?"}` : null, waveFrom !== null ? angle(waveFrom) : moment?.waveAngleDeg == null ? "direction not known" : `${Math.round(moment.waveAngleDeg)}° off the bow`, moment?.waveM == null ? undefined : waveColour(moment.waveM)],
      ["Sails set", moment?.sails ? arrangement(moment.sails.set) : null, moment?.sails?.to ? `changing to ${arrangement(moment.sails.to).toLowerCase()}` : null],
    ];
    get("inspect-figures").replaceChildren(...figures.map(([name, value, note, colour]) => {
      const [line, figure] = [make("div"), make("dd", value ?? "Not known")];
      figure.dataset.known = String(value !== null);
      if (colour && value !== null) { const dot = make("i"); dot.style.setProperty("background", colour); figure.prepend(dot); }
      if (note) figure.append(make("small", note));
      line.append(make("dt", name), figure);
      return line;
    }));
    drawYachtNow(phase, moment, felt, waveFrom);

    const range = (name: string, unit: string, value: (each: Moment) => number | null) => {
      const values = phase.moments.flatMap((each) => value(each) ?? []);
      const [low, high] = [Math.min(...values), Math.max(...values)];
      return values.length > 1 && low !== high ? [`${name} ${Number(low.toFixed(1))} to ${Number(high.toFixed(1))} ${unit}`] : [];
    };
    const varies = [...range("wind", "kn", ({ windKn }) => windKn), ...range("gusts", "kn", ({ gustKn }) => gustKn), ...range("waves", "m", ({ waveM }) => waveM)];
    get("inspect-varies").textContent = varies.length ? `In this phase: ${varies.join(", ")}.` : "";
    const over = moment && writeOverAt(moment);
    get("inspect-over").textContent = over && over !== "No" ? `Over your limits: ${over}.` : "";
    const told = ({ title, details }: PassageEvent) => (details.length ? details.join(". ") : title);
    const last = events.filter(({ at, kind, details }) => at <= now && at >= phase.from && (kind !== "leave" || details.length)).at(-1), next = events.find(({ at }) => at > now);
    get("inspect-activity").replaceChildren(...[
      ...(last ? [["", last] as const] : []), ...(next ? [["Next, ", next] as const] : []),
    ].map(([lead, event]) => { const line = make("p"); line.append(make("b", `${lead}${when(event.at)}`), ` ${told(event)}.`); return line; }));
  }
  function drawYachtNow(phase: Phase, moment: Moment | null, felt: ReturnType<typeof apparentWind>, waveFrom: number | null): void {
    const svg = get("inspect-yacht") as unknown as SVGElement;
    svg.replaceChildren();
    if (moment?.waveM && waveFrom !== null) {
      const waves = draw(svg, "g", { class: "crests", stroke: waveColour(moment.waveM), "stroke-width": Math.min(3, 1 + moment.waveM).toFixed(1), transform: `rotate(${Math.round(waveFrom)})` });
      const gap = Math.min(26, Math.max(9, 2.6 * (moment.periodS ?? 6)));
      for (let y = -Math.floor(58 / gap) * gap; y <= 58; y += gap) {
        const half = Math.sqrt(Math.max(0, 60 * 60 - y * y));
        if (half > 8) draw(waves, "path", { d: `M${-half.toFixed(1)} ${y.toFixed(1)}q${(half / 4).toFixed(1)} -3.5 ${(half / 2).toFixed(1)} 0t${(half / 2).toFixed(1)} 0t${(half / 2).toFixed(1)} 0t${(half / 2).toFixed(1)} 0` });
      }
    }
    draw(svg, "circle", { class: "ring", r: 46 });
    if (phase.mode === null) { draw(svg, "text", { class: "metric", "text-anchor": "middle", y: 6 }).textContent = "Not known"; return; }
    const { element, set } = drawYacht(doc);
    element.setAttribute("transform", "scale(3)");
    set(sailsFor(phase.mode === "motor" || phase.mode === "steadied" ? "Motor" : phase.point, moment?.windFromBowDeg ?? null, cutOf(moment?.sails)) ?? { main: null, jib: null });
    svg.append(element);
    if (moment?.windFromBowDeg != null && moment.windKn !== null) draw(svg, "path", { class: "true-wind", d: "M0-64V-48M-4-53L0-48L4-53", transform: `rotate(${Math.round(moment.windFromBowDeg)})` });
    if (felt?.deg != null) draw(svg, "path", { class: "blows", d: "M-2.6-66H2.6V-52H7L0-42L-7-52H-2.6Z", fill: windColour(felt.kn), transform: `rotate(${Math.round(felt.deg)})` });
  }

  function set(time: number): void {
    if (!passage) return;
    now = time;
    const { utcOffsetMinutes, when, moments } = passage;
    strip.draw(stops, now, when(now), { stepMs: stepFor(stops.at(-1)! - stops[0]!), utcOffsetMinutes, gaps: false, bands: passage.sea?.found.parts.filter(({ kind }) => kind !== "other") ?? [] });
    const moment = momentAt(moments, now);
    boat.set(moment.sail, moment.windFromBowDeg === null ? null : { deg: moment.windFromBowDeg, kn: moment.windKn }, cutOf(moment.sails));
    chart?.set(now, moment);
    drawMarks();
    const before = phaseAt(phases, now);
    drawDetail();
    // The card in use stays in sight, without moving the page.
    const row = get("inspect-phases"), card = row.children[before] as HTMLElement | undefined;
    if (card && row.clientWidth) {
      const [left, right] = [card.offsetLeft - row.offsetLeft, card.offsetLeft - row.offsetLeft + card.offsetWidth];
      if (left < row.scrollLeft || right > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, left - (row.clientWidth - card.offsetWidth) / 2);
    }
  }

  get("inspect-weather-toggle").addEventListener("click", () => {
    const off = !get("inspect-layer").hidden;
    get("inspect-layer").hidden = off;
    get("inspect-weather-toggle").setAttribute("aria-pressed", String(!off));
    drawMarks();
  });
  get("inspect-in").addEventListener("click", () => map?.zoom(1));
  get("inspect-out").addEventListener("click", () => map?.zoom(-1));
  get("inspect-fit").addEventListener("click", fit);
  get("inspect-to-yacht").addEventListener("click", () => { if (passage?.chart) map?.fit([lonLat(placeNow().place)]); });
  get("inspect-layer").addEventListener("click", (event) => {
    const value = (event.target as HTMLElement).dataset.value as Layer | undefined;
    if (!value) return;
    layer = value;
    for (const button of get("inspect-layer").children) button.setAttribute("aria-pressed", String((button as HTMLElement).dataset.value === layer));
    drawMarks();
  });

  return {
    show(next) {
      const wanted = JSON.stringify([next.id, next.title, next.moments, next.legs, next.arrives, next.chart?.other ?? null, next.chart?.field ?? null, next.daylight, next.activities, next.sea, next.utcOffsetMinutes]);
      passage = next;
      if (key === wanted) return;
      key = wanted;
      phases = phasesOf(next.moments);
      events = eventsOf(next.moments, next.legs, next.arrives);
      stops = stopsOf(next.moments[0]!.from, next.moments.at(-1)!.until, events, next.utcOffsetMinutes);
      now = stops[0]!;
      chart = next.chart && drawChart(doc, next.chart, `${next.title} on the coastline, north up`, events.map(({ at }) => at));
      get("inspect-chart").replaceChildren(...(chart ? [chart.element] : []));
      get("inspect-chart").hidden = !chart;
      if (next.chart) openMap();
      drawPlan();
      drawSea();
      showMap();
    },
    clear() {
      if (!passage && !key) return;
      passage = null;
      key = "";
      stops = [];
      chart = null;
      get("inspect-chart").replaceChildren();
      map?.set([]);
      map?.setTrack([]);
      map?.setRoutes([], []);
      eventMarks = [];
    },
    set,
    stops: () => stops,
  };
}
