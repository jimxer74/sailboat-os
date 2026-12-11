/**
 * Clicks on an icon land on an SVGElement, which is an Element but not an HTMLElement.
 * The delegated handler must accept that so the button or tile still runs.
 */
export function elementFromClick(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  return target;
}
