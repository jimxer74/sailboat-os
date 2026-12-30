import type { Outlook, Point } from "./resources.js";

const SVG = "http://www.w3.org/2000/svg";

/**
 * The expected level from now to the end of the look-ahead: a line, shading down to the worse case, the
 * reserve as a dashed line, and amber where the level is below it. It stretches to its box, so words and
 * numbers are kept outside. Nothing is drawn where the level is not known.
 */
export function drawReserve(doc: Document, view: Outlook, hours: number, midnights: number[]): SVGElement {
  const svg = doc.createElementNS(SVG, "svg") as SVGElement;
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "levels");
  svg.setAttribute("aria-hidden", "true");
  const add = (className: string, d: string) => {
    const path = doc.createElementNS(SVG, "path");
    path.setAttribute("class", className);
    path.setAttribute("d", d);
    svg.append(path);
  };
  const { capacity, reserve, usual, worse } = view;
  for (const hour of midnights) add("midnight", `M${((hour / hours) * 100).toFixed(1)} 0V100`);
  if (capacity === null) return svg;
  const y = (level: number) => (100 - (level / capacity) * 100).toFixed(1);
  const spot = ({ hours: at, level }: Point) => `${((at / hours) * 100).toFixed(1)} ${y(level)}`;
  const between = (upper: Point[], lower: Point[]) => `M${[...upper, ...[...lower].reverse()].map(spot).join("L")}Z`;
  if (worse.length) add("worse", between(usual.slice(0, worse.length), worse));
  const lowest = worse.length ? worse : usual;
  if (reserve !== null && lowest.some(({ level }) => level < reserve)) {
    add("short", between(lowest.map((point) => ({ ...point, level: reserve })), lowest.map((point) => ({ ...point, level: Math.min(point.level, reserve) }))));
  }
  if (reserve !== null) add("reserve", `M0 ${y(reserve)}H100`);
  if (usual.length) add("usual", `M${usual.map(spot).join("L")}`);
  return svg;
}
