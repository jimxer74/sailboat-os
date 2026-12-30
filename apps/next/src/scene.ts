/**
 * Draws the anchorage from above with north up: land, waves outside, the wind, and the boat.
 * The picture never stands alone. The same values are written beside it.
 */
import { isInside, turnDeg, type Place } from "./angle.js";
import { AIS, type AnchorView } from "./anchor.js";
import { waveColour, windColour } from "./ramp.js";
import type { AnchorageMap } from "./scenario.js";

const SVG = "http://www.w3.org/2000/svg";

export type Scene = {
  map: AnchorageMap | null;
  wind: { fromDeg: number | null; speedKn: number | null } | null;
  waves: { fromDeg: number | null; heightM: number | null } | null;
  /** Where the bow points. Null when not known, and the boat is then a plain dot. */
  headingDeg: number | null;
};

/** Open water for the wave arrow: away from land, the wind arrow and the boat. */
export function waveArrowBearing(map: AnchorageMap | null, windFromDeg: number | null): number | null {
  const radius = ((map?.widthM ?? 100) / 100) * 36;
  let best: { bearing: number; room: number } | null = null;
  for (let bearing = 0; bearing < 360; bearing += 15) {
    const isWater = (deg: number) => {
      const at: Place = [Math.sin((deg * Math.PI) / 180) * radius, Math.cos((deg * Math.PI) / 180) * radius];
      return !map?.land.some((outline) => isInside(at, outline));
    };
    if (![-15, 0, 15].every((by) => isWater(bearing + by))) continue;
    const room = windFromDeg === null ? 180 : Math.min(90, Math.abs(turnDeg(windFromDeg, bearing)));
    if (!best || room > best.room) best = { bearing, room };
  }
  return best && best.room >= 30 ? best.bearing : null;
}

export function drawScene(doc: Document, { map, wind, waves, headingDeg }: Scene): SVGElement {
  const add = (parent: Element, tag: string, attributes: Record<string, string | number>): Element => {
    const element = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.append(element);
    return element;
  };
  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  svg.setAttribute("viewBox", "-50 -50 100 100");
  svg.setAttribute("class", "scene");
  svg.setAttribute("aria-hidden", "true");
  add(svg, "rect", { class: "water", x: -50, y: -50, width: 100, height: 100 });

  if (waves && waves.fromDeg !== null && waves.heightM !== null) {
    const colour = waveColour(waves.heightM);
    const width = 1 + Math.min(waves.heightM, 3) * 0.5;
    // Drawn with the waves coming from the top, then turned. Crests bulge the way they travel.
    const crests = add(svg, "g", { class: "waves", transform: `rotate(${Math.round(waves.fromDeg)})` });
    let d = "";
    for (let y = -72; y <= 72; y += 12) d += `M-77 ${y}${"q5.5 4 11 0".repeat(14)}`;
    // The grey line underneath keeps every colour visible on light and dark.
    add(crests, "path", { class: "casing", "stroke-width": width + 0.9, d });
    add(crests, "path", { stroke: colour, "stroke-width": width, d });
  }
  // Nothing is known about the waves this close to the boat, so none are drawn.
  add(svg, "circle", { class: "unknown-water", r: 18 });
  if (map) {
    const scale = 100 / map.widthM;
    for (const outline of map.land) add(svg, "path", { class: "land", d: `M${outline.map(([east, north]) => `${(east * scale).toFixed(1)} ${(-north * scale).toFixed(1)}`).join("L")}Z` });
  }
  if (waves && waves.fromDeg !== null && waves.heightM !== null) {
    const bearing = waveArrowBearing(map, wind?.fromDeg ?? null);
    if (bearing !== null) {
      const x = Math.sin((bearing * Math.PI) / 180) * 36;
      const y = -Math.cos((bearing * Math.PI) / 180) * 36;
      const arrow = add(svg, "g", { class: "wave-arrow", transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${Math.round(waves.fromDeg)})` });
      const d = "M0-8V8M-5 3L0 8.5L5 3";
      add(arrow, "circle", { class: "clear", r: 11 });
      add(arrow, "path", { class: "casing", "stroke-width": 4, d });
      add(arrow, "path", { stroke: waveColour(waves.heightM), "stroke-width": 2.6, d });
    }
  }
  if (wind && wind.fromDeg !== null) {
    const arrow = add(svg, "g", { class: "wind", transform: `rotate(${Math.round(wind.fromDeg)})` });
    add(arrow, "path", { fill: wind.speedKn === null ? "none" : windColour(wind.speedKn), d: "M-3-48H3V-28H9L0-14L-9-28H-3Z" });
  }
  if (headingDeg === null) add(svg, "circle", { class: "boat", r: 4 });
  else {
    const boat = add(svg, "g", { transform: `rotate(${Math.round(headingDeg)})` });
    add(boat, "path", { class: "boat", d: "M0-13C4.5-6 5 2 3.5 10H-3.5C-5 2-4.5-6 0-13Z" });
    add(boat, "path", { class: "deck", d: "M0-5V6" });
  }
  return svg;
}

/** Half the height of the anchor map in metres: the circle, the yacht, and boats that are close. */
export function anchorReachM({ radiusM, boat, covered, neighbours }: AnchorView): number {
  // The map is half as wide again as it is high.
  const needs = ([east, north]: Place) => Math.max(Math.abs(north), Math.abs(east) / 1.5) * 1.35;
  const wanted = Math.max(50, (radiusM ?? 0) * 1.3, boat ? needs(boat) : 0, ...covered.map(needs), ...neighbours.filter((other) => other.distanceM <= AIS.nearbyM).map((other) => needs(other.place)));
  // In steps, so the scale does not creep as the boats swing.
  return Math.ceil(wanted / 25) * 25;
}

/** The anchor, its circle, the yacht where she was measured, and other boats, with their distances. */
export function drawAnchor(doc: Document, view: AnchorView, map: AnchorageMap | null, headingDeg: number | null, description: string): SVGElement {
  const scale = 100 / anchorReachM(view);
  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  svg.setAttribute("viewBox", "-150 -100 300 200");
  svg.setAttribute("class", "scene");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", description);
  const add = (parent: Element, tag: string, attributes: Record<string, string | number>): Element => {
    const element = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.append(element);
    return element;
  };
  const write = (parent: Element, text: string, x: number, y: number, className = "metric") => {
    add(parent, "text", { class: className, x: x.toFixed(1), y: y.toFixed(1) }).textContent = text;
  };
  const drawn = ([east, north]: Place): [x: number, y: number] => [east * scale, -north * scale];
  const spot = (place: Place) => drawn(place).map((value) => value.toFixed(1)).join(" ");
  add(svg, "rect", { class: "water", x: -300, y: -200, width: 600, height: 400 });
  for (const outline of map?.land ?? []) add(svg, "path", { class: "land", d: `M${outline.map(spot).join("L")}Z` });
  if (view.covered.length > 1) add(svg, "path", { class: "covered", d: `M${view.covered.map(spot).join("L")}Z` });
  const away = view.boat ? Math.hypot(...view.boat) : 0;
  // Unit vector on the map from the anchor to the yacht.
  const [ux, uy] = view.boat && away > 0 ? [view.boat[0] / away, -view.boat[1] / away] : [0, 1];
  if (view.radiusM !== null) {
    const r = view.radiusM * scale;
    add(svg, "circle", { class: "circle", "data-state": view.state, r: r.toFixed(1) });
    if (view.boat) add(svg, "path", { class: "rode", d: `M0 0L${spot(view.boat)}` });
    add(svg, "path", { class: "anchor", d: "M0-5V6M-3-2H3M-6 1C-6 5-3 6.5 0 6.5S6 5 6 1" });
    write(svg, `${Math.round(view.radiusM)} m`, -ux * r, -uy * r + 4, "metric soft");
  }
  for (const other of view.neighbours) {
    const [x, y] = drawn(other.place);
    if (Math.abs(x) > 145 || Math.abs(y) > 95) continue;
    const mark = add(svg, "g", { class: "other", "data-old": String(other.old), transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
    add(mark, "path", { d: "M0-8L4.5 6H-4.5Z", transform: `rotate(${Math.round(other.headingDeg)})` });
    // On the side away from the yacht, clear of her own distance.
    const [bx, by] = view.boat ? drawn(view.boat) : [0, 0];
    const apart = Math.hypot(x - bx, y - by) || 1;
    write(mark, `${Math.round(other.distanceM)} m`, ((x - bx) / apart) * 24, ((y - by) / apart) * 17 + 4);
  }
  if (view.boat) {
    const [x, y] = drawn(view.boat);
    const boat = add(svg, "g", { class: "own", transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${Math.round(headingDeg ?? 0)})` });
    if (headingDeg === null) add(boat, "circle", { class: "boat", r: 5 });
    else {
      add(boat, "path", { class: "boat", d: "M0-11C4-5 4.5 2 3 9H-3C-4.5 2-4-5 0-11Z" });
      add(boat, "path", { class: "deck", d: "M0-4V5" });
    }
    if (view.distanceM !== null) write(svg, `${Math.round(view.distanceM)} m`, x + ux * 26, y + uy * 20 + 4);
  }
  // A lost signal must not look like an empty anchorage.
  const lost = [...(view.boat ? [] : ["GPS --"]), ...(view.neighbours.length ? [] : ["AIS --"])];
  if (lost.length) write(svg, lost.join("  "), -142, 92, "metric lost");
  return svg;
}
