/**
 * Draws the anchorage from above with north up: land, waves outside, wind with gusts, and the boat.
 * The picture never stands alone. The same values are written beside it.
 */
import { isInside, turnDeg, type Place } from "./angle.js";
import { AIS, type AnchorView } from "./anchor.js";
import { waveColour, windColour } from "./ramp.js";
import type { AnchorageMap } from "./scenario.js";

const SVG = "http://www.w3.org/2000/svg";

export type Scene = {
  map: AnchorageMap | null;
  wind: { fromDeg: number | null; speedKn: number | null; gustKn: number | null } | null;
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
      // Two open chevrons, as v0.1 marks waves.
      const d = "M-5.5-7L0 3L5.5-7M-5.5-1L0 9L5.5-1";
      add(arrow, "circle", { class: "clear", r: 11 });
      add(arrow, "path", { class: "casing", "stroke-width": 4, d });
      add(arrow, "path", { stroke: waveColour(waves.heightM), "stroke-width": 2.6, d });
    }
  }
  if (wind && wind.fromDeg !== null) {
    const arrow = add(svg, "g", { class: "wind", transform: `rotate(${Math.round(wind.fromDeg)})` });
    if (wind.gustKn !== null) add(arrow, "path", { class: "gusts", fill: windColour(wind.gustKn), d: "M-5.5-49H5.5V-29H11L0-14L-11-29H-5.5Z" });
    if (wind.speedKn !== null) add(arrow, "path", { class: "steady", fill: windColour(wind.speedKn), d: "M-2-49H2V-27H5L0-19L-5-27H-2Z" });
  }
  if (headingDeg === null) add(svg, "circle", { class: "boat", r: 4 });
  else {
    const boat = add(svg, "g", { transform: `rotate(${Math.round(headingDeg)})` });
    add(boat, "path", { class: "boat", d: "M0-13C4.5-6 5 2 3.5 10H-3.5C-5 2-4.5-6 0-13Z" });
    add(boat, "path", { class: "deck", d: "M0-5V6" });
  }
  return svg;
}

/** Half the width of the anchor map in metres: the circle, the yacht, and boats that are close. */
export function anchorReachM({ radiusM, boat, neighbours }: AnchorView): number {
  const wanted = Math.max(60, (radiusM ?? 0) * 1.35, boat ? Math.hypot(...boat) * 1.25 : 0, ...neighbours.filter((other) => other.distanceM <= AIS.nearbyM).map((other) => Math.hypot(...other.place) * 1.2));
  // In steps, so the scale does not creep as the boats swing.
  return Math.ceil(wanted / 25) * 25;
}

/** The anchor, its circle, the yacht where she was measured, and other boats, numbered as in the list. */
export function drawAnchor(doc: Document, view: AnchorView, map: AnchorageMap | null, headingDeg: number | null): SVGElement {
  const reach = anchorReachM(view);
  const scale = 100 / reach;
  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  svg.setAttribute("viewBox", "-100 -100 200 200");
  svg.setAttribute("class", "scene");
  svg.setAttribute("aria-hidden", "true");
  const add = (parent: Element, tag: string, attributes: Record<string, string | number>): Element => {
    const element = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.append(element);
    return element;
  };
  const spot = ([east, north]: Place) => `${(east * scale).toFixed(1)} ${(-north * scale).toFixed(1)}`;
  add(svg, "rect", { class: "water", x: -100, y: -100, width: 200, height: 200 });
  for (const outline of map?.land ?? []) add(svg, "path", { class: "land", d: `M${outline.map(spot).join("L")}Z` });
  if (view.radiusM !== null) {
    add(svg, "circle", { class: "circle", "data-state": view.state, r: (view.radiusM * scale).toFixed(1) });
    if (view.boat) add(svg, "path", { class: "rode", d: `M0 0L${spot(view.boat)}` });
    add(svg, "path", { class: "anchor", d: "M0-5V6M-3-2H3M-6 1C-6 5-3 6.5 0 6.5S6 5 6 1" });
  }
  view.neighbours.forEach((other, index) => {
    if (Math.max(...other.place.map(Math.abs)) > reach) return;
    const mark = add(svg, "g", { class: "other", "data-old": String(other.old), transform: `translate(${spot(other.place)})` });
    add(mark, "path", { d: "M0-8L4.5 6H-4.5Z", transform: `rotate(${Math.round(other.headingDeg)})` });
    // The number sits on the side away from the yacht.
    add(mark, "text", { x: other.place[0] < (view.boat?.[0] ?? 0) ? -13 : 13, y: 3.5 }).textContent = String(index + 1);
  });
  if (view.boat) {
    const boat = add(svg, "g", { class: "own", transform: `translate(${spot(view.boat)}) rotate(${Math.round(headingDeg ?? 0)})` });
    if (headingDeg === null) add(boat, "circle", { class: "boat", r: 5 });
    else {
      add(boat, "path", { class: "boat", d: "M0-11C4-5 4.5 2 3 9H-3C-4.5 2-4-5 0-11Z" });
      add(boat, "path", { class: "deck", d: "M0-4V5" });
    }
  }
  const bar = [200, 100, 50, 25, 10].find((metres) => metres <= reach * 0.6)!;
  add(svg, "path", { class: "scale", d: `M-92 89V92H${(-92 + bar * scale).toFixed(1)}V89` });
  add(svg, "text", { class: "scale-text", x: -92, y: 86 }).textContent = `${bar} m`;
  return svg;
}
