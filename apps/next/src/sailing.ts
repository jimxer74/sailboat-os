/**
 * A yacht from above, bow to the right, with her sails set for the point of sail. It is a picture of the word beside it.
 * It knows nothing of the sails on board, so it shows no reefing and gives no advice on what to set.
 */
import { windColour } from "./ramp.js";

/** Degrees from the centre line, positive to starboard. Null is a sail that is down. */
export type Sails = { main: number | null; jib: number | null };

/** How far the sails are let out. Downwind they are wing on wing, one on each side. */
const OUT: Record<string, { main: number; jib: number }> = { Close: { main: 12, jib: 14 }, Beam: { main: 45, jib: 40 }, Downwind: { main: 80, jib: -65 } };

/**
 * `windDeg` is where the wind comes from against the bow, positive to starboard. The mainsail goes to the other side.
 * Null when nothing is known about how she is sailing.
 */
export function sailsFor(name: string | null, windDeg: number | null): Sails | null {
  if (name === null) return null;
  const out = OUT[name.split(",")[0]!];
  if (!out) return { main: null, jib: null };
  const lee = (windDeg ?? 1) >= 0 ? -1 : 1;
  return { main: out.main * lee, jib: out.jib * lee };
}

const SVG = "http://www.w3.org/2000/svg";
const crescent = (length: number, depth: number) => `M0 0Q${-length * 0.4} ${depth} ${-length} 0Q${-length * 0.4} ${depth * 0.35} 0 0Z`;

export type Boat = { element: SVGElement; set: (name: string | null, wind: { deg: number; kn: number | null } | null) => void };

export function drawBoat(doc: Document, className: string): Boat {
  const add = (parent: Element, tag: string, attributes: Record<string, string>): SVGElement => {
    const element = doc.createElementNS(SVG, tag) as SVGElement;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    parent.append(element);
    return element;
  };
  const element = doc.createElementNS(SVG, "svg") as SVGElement;
  element.setAttribute("viewBox", className === "yacht small" ? "-20 -16 40 32" : "-36 -36 72 72");
  element.setAttribute("class", className);
  element.setAttribute("aria-hidden", "true");
  const wind = add(element, "g", { class: "yacht-wind" });
  const arrow = add(wind, "path", { d: "M-1.8-35H1.8V-27H5L0-19L-5-27H-1.8Z" });
  add(element, "path", { class: "wake", d: "M-17-2.5H-24M-17 2.5H-24M-18 0H-28" });
  add(element, "path", { class: "hull", d: "M16 0C9-5.5-4-6-14-4V4C-4 6 9 5.5 16 0Z" });
  const sail = (x: number, length: number, depth: number) => add(add(element, "g", { transform: `translate(${x} 0)` }), "path", { class: "sail", d: crescent(length, depth) });
  const [main, jib] = [sail(3, 15, 4.5), sail(15, 12, 4)];
  const turn = (path: SVGElement, deg: number | null) => {
    path.dataset.set = String(deg !== null);
    // The belly of the sail is on the side it is let out to.
    if (deg !== null) path.style.setProperty("transform", `rotate(${-deg}deg) scaleY(${deg < 0 ? -1 : 1})`);
  };
  return {
    element,
    set: (name, from) => {
      const sails = sailsFor(name, from?.deg ?? null);
      element.dataset.known = String(sails !== null);
      element.dataset.motor = String(sails !== null && sails.main === null);
      turn(main, sails?.main ?? null);
      turn(jib, sails?.jib ?? null);
      wind.dataset.known = String(from !== null && from.kn !== null);
      if (from === null || from.kn === null) return;
      // The bow is to the right, so ahead is a quarter turn from the top.
      wind.setAttribute("transform", `rotate(${Math.round(from.deg + 90)})`);
      arrow.setAttribute("fill", windColour(from.kn));
    },
  };
}
