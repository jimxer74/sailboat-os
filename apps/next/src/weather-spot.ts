/** One value of a forecast on a map: an arrow or chevrons the way it goes, in the shared colours, with its number. */
import { waveColour, windColour } from "./ramp.js";
import { waveChevrons } from "./wave-mark.js";
import type { Layer, Spot } from "./weather-archive.js";

const SVG = "http://www.w3.org/2000/svg";

/** Drawn again only when something in it differs. */
export function paintSpot(doc: Document, element: HTMLElement, layer: Layer, spot: Pick<Spot, "value" | "fromDeg" | "periodS">): void {
  const waves = layer === "waves";
  const number = spot.value === null ? "?" : waves ? spot.value.toFixed(1) : String(Math.round(spot.value));
  const key = JSON.stringify([layer, number, spot.value, spot.fromDeg, spot.periodS]);
  if (element.dataset.key === key) return;
  element.dataset.key = key;
  element.dataset.layer = layer;
  element.dataset.known = String(spot.value !== null);
  element.style.setProperty("--colour", spot.value === null ? "none" : (waves ? waveColour : windColour)(spot.value));
  const text = doc.createElement("span");
  text.textContent = number;
  element.replaceChildren(...(spot.fromDeg === null ? [] : [waves ? waveChevrons(doc, spot.value, spot.periodS, spot.fromDeg) : arrow(doc, spot.fromDeg)]), text);
}

/** It turns about its centre, and points the way the wind goes. */
function arrow(doc: Document, fromDeg: number): SVGElement {
  const svg = doc.createElementNS(SVG, "svg") as SVGElement, use = doc.createElementNS(SVG, "use");
  for (const [name, value] of Object.entries({ "aria-hidden": "true", viewBox: "-12 -12 24 24" })) svg.setAttribute(name, value);
  for (const [name, value] of Object.entries({ href: "#wind-arrow", x: -12, y: -12, width: 24, height: 24, transform: `rotate(${Math.round(fromDeg)})` })) use.setAttribute(name, String(value));
  svg.append(use);
  return svg;
}
