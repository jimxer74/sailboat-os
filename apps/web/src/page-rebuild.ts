/** Width bands that change how many columns a row uses. Height is ignored on purpose. */
export function layoutWidthBand(width: number): number {
  if (width < 640) return 0;
  if (width < 800) return 1;
  if (width < 1200) return 2;
  return 3;
}

/**
 * A phone keyboard changes the viewport height, not the width band.
 * Rebuilding the page on that resize unmounts the field the owner is typing in.
 */
export function pageRebuildOnResize(previousBand: number, width: number): { band: number; rebuild: boolean } {
  const band = layoutWidthBand(width);
  return { band, rebuild: band !== previousBand };
}

/** Live ticks and in-progress typing must not replace the page that holds the focused field. */
export function shouldReplacePage(keyChanged: boolean, editingText: boolean): boolean {
  return keyChanged && !editingText;
}
