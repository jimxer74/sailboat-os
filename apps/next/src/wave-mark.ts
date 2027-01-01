/**
 * Waves at one point of the map, as a row of chevrons that point the way they go. Higher waves have larger chevrons,
 * and a longer period puts them further apart. The row has about the same length for all, so short waves have more of them.
 */
import { waveColour } from "./ramp.js";

const SVG = "http://www.w3.org/2000/svg";
/** The drawing is this many pixels wide and high, and fits in it whichever way it is turned. */
const SIZE = 40;
const ROW = 20;
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** In pixels. Without a period there is one chevron, because a distance between two would say one. Without a height it has a middle size and no colour. */
export function waveTrain(heightM: number | null, periodS: number | null): { half: number; thick: number; gap: number; count: number } {
  const height = heightM ?? 1;
  const gap = periodS === null ? 0 : within(1.7 * periodS, 4, 16);
  return { half: within(4 + 3 * height, 4, 12), thick: within(1.4 + 0.5 * height, 1.4, 3), gap, count: gap ? within(Math.floor(ROW / gap) + 1, 2, 6) : 1 };
}

export function waveChevrons(doc: Document, heightM: number | null, periodS: number | null, fromDeg: number): SVGElement {
  const { half, thick, gap, count } = waveTrain(heightM, periodS);
  const deep = half / 2;
  const d = Array.from({ length: count }, (_, index) => {
    const tip = (index - (count - 1) / 2) * gap + deep / 2;
    return `M${-half} ${(tip - deep).toFixed(1)}L0 ${tip.toFixed(1)}L${half} ${(tip - deep).toFixed(1)}`;
  }).join("");
  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  svg.setAttribute("class", "wave-train");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", `${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`);
  // The dark line under the coloured one is its edge, so that pale colours are seen on the sea.
  for (const [name, width] of [["edge", thick + 1.3], ["crest", thick]] as const) {
    const path = doc.createElementNS(SVG, "path");
    path.setAttribute("class", name);
    path.setAttribute("d", d);
    path.setAttribute("stroke-width", width.toFixed(1));
    path.setAttribute("transform", `rotate(${Math.round(fromDeg)})`);
    if (name === "crest" && heightM !== null) path.setAttribute("stroke", waveColour(heightM));
    svg.append(path);
  }
  return svg;
}
