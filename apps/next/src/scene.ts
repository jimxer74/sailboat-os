/**
 * Draws the anchorage from above with north up: land, waves outside, wind with gusts, and the boat.
 * The picture never stands alone. The same values are written beside it.
 */
import { isInside, turnDeg, type Place } from "./angle.js";
import type { AnchorageMap } from "./scenario.js";

const SVG = "http://www.w3.org/2000/svg";

/** Upper edge of each colour step. The last step has no upper edge. */
export const WIND_STEPS = [12, 20, 28] as const;
export const WAVE_STEPS = [0.5, 1, 2] as const;
export const stepOf = (value: number, steps: readonly number[]): number => steps.filter((edge) => value >= edge).length;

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
    const step = stepOf(waves.heightM, WAVE_STEPS);
    // Drawn with the waves coming from the top, then turned. Crests bulge the way they travel.
    const crests = add(svg, "g", { class: "waves", "data-step": step, transform: `rotate(${Math.round(waves.fromDeg)})` });
    const gap = 13 - step;
    for (let y = -72; y <= 72; y += gap) add(crests, "path", { d: `M-77 ${y}${"q5.5 5 11 0".repeat(14)}` });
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
      const arrow = add(svg, "g", { class: "wave-arrow", "data-step": stepOf(waves.heightM, WAVE_STEPS), transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${Math.round(waves.fromDeg)})` });
      add(arrow, "path", { class: "ring", d: "M0-9V7M-5 2L0 8L5 2" });
      add(arrow, "path", { d: "M0-9V7M-5 2L0 8L5 2" });
    }
  }
  if (wind && wind.fromDeg !== null) {
    const arrow = add(svg, "g", { class: "wind", transform: `rotate(${Math.round(wind.fromDeg)})` });
    if (wind.gustKn !== null) add(arrow, "path", { class: "gusts", "data-step": stepOf(wind.gustKn, WIND_STEPS), d: "M-5.5-49H5.5V-29H11L0-14L-11-29H-5.5Z" });
    if (wind.speedKn !== null) add(arrow, "path", { class: "steady", "data-step": stepOf(wind.speedKn, WIND_STEPS), d: "M-2-49H2V-27H5L0-19L-5-27H-2Z" });
  }
  if (headingDeg === null) add(svg, "circle", { class: "boat", r: 4 });
  else {
    const boat = add(svg, "g", { transform: `rotate(${Math.round(headingDeg)})` });
    add(boat, "path", { class: "boat", d: "M0-13C4.5-6 5 2 3.5 10H-3.5C-5 2-4.5-6 0-13Z" });
    add(boat, "path", { class: "deck", d: "M0-5V6" });
  }
  return svg;
}
