/**
 * A calculated route on the coastline, north up, with the yacht where the calculation puts her at one time.
 * It is drawn from the coastline that the calculation used. It is not a chart, and it shows no depth.
 */
import type { Place } from "./angle.js";
import type { Moment } from "./inspect.js";
import { waveColour } from "./ramp.js";
import { drawBoat } from "./sailing.js";
import type { ChartRoute } from "./study.js";

const SVG = "http://www.w3.org/2000/svg";
const [WIDTH, HEIGHT] = [300, 200];
const NM = 1852;

export type Chart = { element: SVGElement; set: (time: number, moment: Moment) => void };

/** Where she is on her way. A step has one course and one speed, so it is a straight and even line. */
export function placeAt(steps: ChartRoute["steps"], time: number): { place: Place; step: ChartRoute["steps"][number] } {
  const step = steps.find(({ until }) => time < until) ?? steps.at(-1)!;
  const part = Math.min(1, Math.max(0, (time - step.from) / (step.until - step.from)));
  return { step, place: [step.start[0] + (step.end[0] - step.start[0]) * part, step.start[1] + (step.end[1] - step.start[1]) * part] };
}

function drawLand(land: ChartRoute["land"], at: (place: Place) => [number, number], width: number, height: number): string {
  return land.map((ring) => {
    const points = ring.map(at);
    const beside = (axis: 0 | 1, half: number) => points.every((point) => point[axis] < -half) || points.every((point) => point[axis] > half);
    if (beside(0, width / 2) || beside(1, height / 2)) return "";
    // Corners closer than the eye can see are left out of the picture. The calculation used them all.
    const kept: [number, number][] = [];
    for (const point of points) if (!kept.length || Math.hypot(point[0] - kept.at(-1)![0], point[1] - kept.at(-1)![1]) >= 0.4) kept.push(point);
    return kept.length < 3 ? "" : `M${kept.map((point) => point.map((value) => value.toFixed(1)).join(" ")).join("L")}Z`;
  }).join("");
}

/** The options that go the same way, side by side. */
export type OptionsMark = { place: Place; options: readonly { letter: string; label: string; chosen: boolean; press: () => void }[] };
export type AreaChart = {
  element: SVGElement;
  /** A place that is not known is not drawn. */
  set: (ends: { name: string; place: Place | null; chosen: boolean }[], routes?: readonly (readonly Place[])[], others?: readonly (readonly Place[])[], options?: readonly OptionsMark[], fan?: readonly { level: string; chosen: boolean; ring: readonly Place[] }[]) => void;
  /** The place at a part of the width and of the height, from the top left. */
  placeOf: (across: number, down: number) => Place;
};
/** All of the known coastline, to choose places on. */
export function drawArea(doc: Document, land: ChartRoute["land"], known: readonly Place[], description: string): AreaChart {
  const add = (parent: Element, tag: string, attributes: Record<string, string | number>): SVGElement => {
    const element = doc.createElementNS(SVG, tag) as SVGElement;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.append(element);
    return element;
  };
  const range = (axis: 0 | 1) => [Math.min(...known.map((place) => place[axis])), Math.max(...known.map((place) => place[axis]))] as const;
  const [[west, east], [south, north]] = [range(0), range(1)];
  const scale = (WIDTH - 12) / (east - west);
  const height = Math.round((north - south) * scale + 12);
  const [centreX, centreY] = [(west + east) / 2, (south + north) / 2];
  const at = ([x, y]: Place): [number, number] => [(x - centreX) * scale, -(y - centreY) * scale];
  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  for (const [name, value] of Object.entries({ viewBox: `${-WIDTH / 2} ${-height / 2} ${WIDTH} ${height}`, class: "scene", role: "img", "aria-label": description })) svg.setAttribute(name, value);
  add(svg, "rect", { class: "water", x: -WIDTH / 2, y: -height / 2, width: WIDTH, height });
  add(svg, "path", { class: "land", d: drawLand(land, at, WIDTH, height) });
  add(svg, "path", { class: "beyond", "fill-rule": "evenodd", d: `M-9999-9999H9999V9999H-9999ZM${known.map((place) => at(place).map((value) => value.toFixed(1)).join(" ")).join("L")}Z` });
  const [x, y] = [-WIDTH / 2 + 12, height / 2 - 12];
  add(svg, "path", { class: "scale-bar", d: `M${x} ${y - 3}V${y}h${(2 * NM * scale).toFixed(1)}v-3` });
  add(svg, "text", { class: "metric lost", x, y: y - 6 }).textContent = "2 NM";
  add(svg, "text", { class: "metric credit", x: WIDTH / 2 - 10, y: height / 2 - 10 }).textContent = "© OpenStreetMap contributors";
  const marks = add(svg, "g", {});
  return {
    element: svg,
    set: (ends, routes = [], others = [], options = [], fan = []) => {
      marks.replaceChildren();
      for (const { level, chosen, ring } of fan) add(marks, "path", { class: "fan", "data-level": level, "data-chosen": String(chosen), d: `M${ring.map((place) => at(place).map((value) => value.toFixed(1)).join(" ")).join("L")}Z` });
      for (const [ways, name] of [[others, "route other-route"], [routes, "route"]] as const) for (const places of ways) add(marks, "path", { class: name, d: `M${places.map((place) => at(place).map((value) => value.toFixed(1)).join(" ")).join("L")}` });
      ends.forEach(({ name, place, chosen }, index) => {
        if (!place) return;
        const [left, top] = at(place);
        const mark = add(marks, "g", { class: "end-mark", "data-chosen": String(chosen), transform: `translate(${left.toFixed(1)} ${top.toFixed(1)})` });
        add(mark, "circle", { r: 5 });
        // One name above and one below, so that they stay apart when the places are close.
        const side = left > WIDTH / 2 - 80 ? "end" : left < -WIDTH / 2 + 80 ? "start" : "middle";
        add(mark, "text", { class: "metric", "data-side": side, y: index ? 19 : -10 }).textContent = name;
      });
      for (const { place, options: list } of options) list.forEach(({ letter, label, chosen, press }, index) => {
        const [left, top] = at(place);
        const mark = add(marks, "g", { class: "option-mark", role: "button", tabindex: 0, "aria-pressed": String(chosen), "aria-label": label, transform: `translate(${(left + (index - (list.length - 1) / 2) * 20).toFixed(1)} ${top.toFixed(1)})` });
        add(mark, "rect", { x: -8, y: -8, width: 16, height: 16, rx: 3 });
        add(mark, "text", { class: "metric", "data-side": "middle", y: 4 }).textContent = letter;
        mark.addEventListener("click", (event) => { event.stopPropagation(); press(); });
        mark.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); press(); } });
      });
    },
    placeOf: (across, down) => [(across * WIDTH - WIDTH / 2) / scale + centreX, -(down * height - height / 2) / scale + centreY],
  };
}

export function drawChart(doc: Document, { land, known, route, other, steps }: ChartRoute, description: string, events: readonly number[] = []): Chart {
  const add = (parent: Element, tag: string, attributes: Record<string, string | number>): SVGElement => {
    const element = doc.createElementNS(SVG, tag) as SVGElement;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.append(element);
    return element;
  };
  const all = [...route, ...(other ?? [])];
  const range = (axis: 0 | 1) => [Math.min(...all.map((place) => place[axis])), Math.max(...all.map((place) => place[axis]))] as const;
  const [[west, east], [south, north]] = [range(0), range(1)];
  // Room for the yacht, her wind and the names at every side.
  const scale = 1 / Math.max((east - west) / (WIDTH - 100), (north - south) / (HEIGHT - 80));
  // The view moves aside to stay on the known coastline, when it fits there.
  const middle = (axis: 0 | 1, from: number, until: number, half: number) => {
    const [low, high] = [Math.min(...known.map((place) => place[axis])) + half, Math.max(...known.map((place) => place[axis])) - half];
    return low > high ? (from + until) / 2 : Math.min(high, Math.max(low, (from + until) / 2));
  };
  const [centreX, centreY] = [middle(0, west, east, WIDTH / 2 / scale), middle(1, south, north, HEIGHT / 2 / scale)];
  const at = ([x, y]: Place): [x: number, y: number] => [(x - centreX) * scale, -(y - centreY) * scale];
  const spot = (place: Place) => at(place).map((value) => value.toFixed(1)).join(" ");
  const line = (places: readonly Place[]) => `M${places.map(spot).join("L")}`;

  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  for (const [name, value] of Object.entries({ viewBox: `${-WIDTH / 2} ${-HEIGHT / 2} ${WIDTH} ${HEIGHT}`, class: "scene", role: "img", "aria-label": description })) svg.setAttribute(name, value);
  const edge = { x: -WIDTH / 2, y: -HEIGHT / 2, width: WIDTH, height: HEIGHT };
  add(svg, "rect", { class: "water", ...edge });
  add(svg, "path", { class: "land", d: drawLand(land, at, WIDTH, HEIGHT) });
  // Beyond the known coastline nothing may look like open water.
  add(svg, "path", { class: "beyond", "fill-rule": "evenodd", d: `M-9999-9999H9999V9999H-9999Z${line(known)}Z` });
  if (other) add(svg, "path", { class: "route other-route", d: line(other) });
  add(svg, "path", { class: "route", d: line(route) });
  // In the colours of how she goes, as it was worked out.
  for (const { start, end, propulsion } of steps) add(svg, "path", { class: "way-part", "data-mode": propulsion, d: line([start, end]) });
  for (const time of events) { const [cx, cy] = at(placeAt(steps, time).place); add(svg, "circle", { class: "event-dot", cx: cx.toFixed(1), cy: cy.toFixed(1), r: 2.6 }); }
  for (const [place, name] of [[route[0]!, "leave"], [route.at(-1)!, "arrive"]] as const) add(svg, "circle", { class: "route-end", "data-end": name, cx: at(place)[0].toFixed(1), cy: at(place)[1].toFixed(1), r: 4 });

  const long = [5, 2, 1, 0.5, 0.2].find((miles) => miles * NM * scale <= 70) ?? 0.1;
  const [x, y] = [-WIDTH / 2 + 8, HEIGHT / 2 - 8];
  add(svg, "path", { class: "scale-bar", d: `M${x} ${y - 3}V${y}h${(long * NM * scale).toFixed(1)}v-3` });
  add(svg, "text", { class: "metric lost", x, y: y - 6 }).textContent = `${long} NM`;
  add(svg, "text", { class: "metric credit", x: WIDTH / 2 - 4, y: HEIGHT / 2 - 5 }).textContent = "© OpenStreetMap contributors";

  const waves = add(svg, "g", { class: "wave-arrow" });
  const d = "M0-8V8M-5 3L0 8.5L5 3";
  add(waves, "path", { class: "casing", "stroke-width": 4, d });
  const colour = add(waves, "path", { "stroke-width": 2.6, d });
  const spotOf = add(svg, "g", { class: "on-chart" });
  const boat = drawBoat(doc, "yacht on-route");
  for (const [name, value] of Object.entries({ x: -26, y: -26, width: 52, height: 52 })) boat.element.setAttribute(name, String(value));
  spotOf.append(boat.element);
  return {
    element: svg,
    set: (time, { sail, windFromBowDeg, windKn }) => {
      const { place, step } = placeAt(steps, time);
      const [left, top] = at(place);
      // Drawn with the bow to the right.
      spotOf.setAttribute("transform", `translate(${left.toFixed(1)} ${top.toFixed(1)}) rotate(${Math.round(step.headingDeg - 90)})`);
      boat.set(sail, windFromBowDeg === null ? null : { deg: windFromBowDeg, kn: windKn });
      const seen = step.waveM !== null && step.waveFromDeg !== null;
      waves.dataset.known = String(seen);
      if (!seen) return;
      // To leeward, clear of the wind arrow and of the route.
      const away = (((step.windFromDeg ?? step.waveFromDeg!) + 180) * Math.PI) / 180;
      waves.setAttribute("transform", `translate(${(left + Math.sin(away) * 30).toFixed(1)} ${(top - Math.cos(away) * 30).toFixed(1)}) rotate(${Math.round(step.waveFromDeg!)})`);
      colour.setAttribute("stroke", waveColour(step.waveM!));
    },
  };
}
