import type { DeviceClass } from "./schema.js";

export function deviceClassForWidth(width: number): DeviceClass {
  if (width < 640) return "phone";
  if (width < 1024) return "tablet";
  if (width < 1600) return "laptop";
  return "tv";
}

/**
 * Columns per row at a window width.
 * Under 640px the page uses at most 2. From 640px to 1199px it uses at most 3.
 * At 1200px or more it uses N. One column stays one column at every width.
 */
export function columnsForWidth(columnsPerRow: number, width: number): number {
  const n = Math.min(6, Math.max(1, Math.floor(columnsPerRow)));
  if (width < 640) return Math.min(n, 2);
  if (width < 1200) return Math.min(n, 3);
  return n;
}

/** How many lines N columns need for this many widgets. Widgets stay; they wrap. */
export function rowsForWidgets(widgetCount: number, columnsPerRow: number): number {
  const columns = Math.max(1, Math.floor(columnsPerRow));
  if (widgetCount <= 0) return 0;
  return Math.ceil(widgetCount / columns);
}

export function clampSpan(span: number, columns: number): number {
  if (!Number.isFinite(span) || span < 1) return 1;
  return Math.min(Math.floor(span), Math.max(1, columns));
}

/**
 * The first empty cell after these widget spans, in normal left-to-right flow.
 * A span that does not fit on the current row starts the next row.
 * Row and column are 1-based. The placeholder itself occupies one column.
 */
export function nextGridCell(spans: number[], columns: number): { row: number; column: number } {
  const width = Math.max(1, Math.floor(columns));
  let row = 1;
  let column = 1;
  for (const span of spans) {
    const used = clampSpan(span, width);
    if (column + used - 1 > width) {
      row += 1;
      column = 1;
    }
    column += used;
    if (column > width) {
      row += 1;
      column = 1;
    }
  }
  return { row, column };
}

/**
 * Every empty cell on the line that holds the first gap, left to right.
 * A line that is already full gains one more line of empty cells.
 */
export function addSlotCells(spans: number[], columns: number): { row: number; column: number }[] {
  const width = Math.max(1, Math.floor(columns));
  const first = nextGridCell(spans, width);
  const cells: { row: number; column: number }[] = [];
  for (let column = first.column; column <= width; column += 1) cells.push({ row: first.row, column });
  return cells;
}
