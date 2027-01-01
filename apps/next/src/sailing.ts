/**
 * A yacht from above, bow to the right, with her sails set for the point of sail. It is a picture of the word beside it.
 * It knows nothing of the sails on board, so it shows a reef only when it is told of one, and gives no advice on what to set.
 */
import { drawYacht, type Sails } from "./boat.js";
import { windColour } from "./ramp.js";

/** How far the sails are let out. Downwind they are wing on wing, one on each side. */
const OUT: Record<string, { main: number; jib: number }> = { Close: { main: 12, jib: 14 }, Beam: { main: 45, jib: 40 }, Downwind: { main: 80, jib: -65 } };

/**
 * `windDeg` is where the wind comes from against the bow, positive to starboard. The mainsail goes to the other side.
 * Null when nothing is known about how she is sailing.
 */
export function sailsFor(name: string | null, windDeg: number | null, reefed: boolean | "main" = false): Sails | null {
  if (name === null) return null;
  const out = OUT[name.split(",")[0]!];
  const lee = (windDeg ?? 1) >= 0 ? -1 : 1;
  // Under engine with the main alone it is hauled in.
  if (!out) return reefed === "main" ? { main: 8 * lee, jib: null, reefed: true } : { main: null, jib: null };
  return { main: out.main * lee, jib: out.jib * lee, ...(reefed ? { reefed: true } : {}) };
}

const SVG = "http://www.w3.org/2000/svg";
export type Boat = { element: SVGElement; set: (name: string | null, wind: { deg: number; kn: number | null } | null, reefed?: boolean | "main") => void };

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
  const yacht = drawYacht(doc);
  yacht.element.setAttribute("transform", "rotate(90) scale(1.5)");
  element.append(yacht.element);
  return {
    element,
    set: (name, from, reefed) => {
      const sails = sailsFor(name, from?.deg ?? null, reefed);
      element.dataset.known = String(sails !== null);
      if (sails) yacht.set(sails);
      wind.dataset.known = String(from !== null && from.kn !== null);
      if (from === null || from.kn === null) return;
      // The bow is to the right, so ahead is a quarter turn from the top.
      wind.setAttribute("transform", `rotate(${Math.round(from.deg + 90)})`);
      arrow.setAttribute("fill", windColour(from.kn));
    },
  };
}
