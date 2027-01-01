/**
 * The one drawing of the yacht, from above with the bow up. Every picture of her is this one, turned and sized.
 * Only her sails differ: down, or set to one side or the other.
 */
const SVG = "http://www.w3.org/2000/svg";

/** Degrees from the centre line, positive to starboard. Null is a sail that is down. */
export type Sails = { main: number | null; jib: number | null; /** Both are smaller. */ reefed?: boolean };
export type Yacht = { element: SVGElement; set: (sails: Sails) => void };

const crescent = (length: number, depth: number) => `M0 0Q${depth} ${length * 0.4} 0 ${length}Q0 ${length * 0.5} 0 0Z`;

/** 20 units long. Without sails until they are set. */
export function drawYacht(doc: Document): Yacht {
  const add = (parent: Element, tag: string, attributes: Record<string, string>): SVGElement => {
    const element = doc.createElementNS(SVG, tag) as SVGElement;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    parent.append(element);
    return element;
  };
  const element = doc.createElementNS(SVG, "g") as SVGElement;
  element.setAttribute("class", "own-boat");
  add(element, "path", { class: "boat", d: "M0-11C4-5 4.5 2 3 9H-3C-4.5 2-4-5 0-11Z" });
  const deck = add(element, "path", { class: "deck", d: "M0-4V5" });
  const sail = (y: number, length: number, depth: number) => add(add(element, "g", { transform: `translate(0 ${y})` }), "path", { class: "sail", d: crescent(length, depth) });
  const [main, jib] = [sail(-3, 11.5, 5), sail(-10.5, 8.5, 4)];
  const turn = (path: SVGElement, deg: number | null, size: number) => {
    path.dataset.set = String(deg !== null);
    // The belly of the sail is on the side it is let out to.
    if (deg !== null) path.style.setProperty("transform", `rotate(${-deg}deg) scaleX(${deg < 0 ? -1 : 1})${size === 1 ? "" : ` scale(${size})`}`);
  };
  const set = (sails: Sails) => {
    const size = sails.reefed ? 0.68 : 1;
    turn(main, sails.main, size);
    turn(jib, sails.jib, size);
    // With the mainsail down it lies along the deck.
    deck.dataset.set = String(sails.main === null);
  };
  set({ main: null, jib: null });
  return { element, set };
}
