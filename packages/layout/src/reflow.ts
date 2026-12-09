import type { DeviceClass, TemplateId } from "./schema.js";

export type Reflow =
  | { template: "single" }
  | { template: "grid"; columns: number }
  | { template: "split"; stacked: boolean }
  | { template: "stack" }
  | { template: "dashboard"; tileColumns: number; heroStacked: boolean }
  | { template: "tv"; columns: number; rows?: number };

/** About 300px keeps a widget readable. Column counts never go below one. */
export const MIN_COLUMN_PX = 300;

export function deviceClassForWidth(width: number): DeviceClass {
  if (width < 640) return "phone";
  if (width < 1024) return "tablet";
  if (width < 1600) return "laptop";
  return "tv";
}

/**
 * How many columns fit. `maxColumns` is the large-screen count.
 * Under 640px the page is one column. Under 1200px it is at most two.
 * A column is also kept at least {@link MIN_COLUMN_PX} wide.
 */
export function columnsForWidth(maxColumns: number, width: number): number {
  const cap = maxColumns >= 4 ? 4 : maxColumns === 3 ? 3 : Math.max(1, maxColumns);
  const fit = Math.max(1, Math.floor(width / MIN_COLUMN_PX));
  const stepped = width < 640 ? 1 : width < 1200 ? Math.min(2, cap) : cap;
  return Math.max(1, Math.min(cap, stepped, fit));
}

/**
 * How a template places its slots at a viewport width.
 * Column counts are a maximum. Narrower windows use fewer columns, in order.
 */
export function reflow(template: TemplateId, width: number, maxColumns: 2 | 3 | 4 = 2): Reflow {
  if (template === "single") return { template: "single" };
  if (template === "stack") return { template: "stack" };
  if (template === "split") return { template: "split", stacked: width < 800 };
  const columns = columnsForWidth(maxColumns, width);
  if (template === "grid") return { template: "grid", columns };
  if (template === "tv") {
    if (width >= 1200) return { template: "tv", columns, rows: 2 };
    return { template: "tv", columns };
  }
  return { template: "dashboard", tileColumns: columns, heroStacked: width < 640 };
}

/**
 * Column count for the slot that actually holds the widgets.
 * The page element often has a single slot child, so setting columns on the
 * page does not create a widget grid. Grid and TV widgets live in `cells`.
 * Dashboard tiles live in `tiles`.
 */
export function slotPlacement(plan: Reflow, slotName: string): { columns: number; rows?: number } | null {
  if (plan.template === "grid" && slotName === "cells") return { columns: plan.columns };
  if (plan.template === "tv" && slotName === "cells") return { columns: plan.columns, rows: plan.rows };
  if (plan.template === "dashboard" && slotName === "tiles") return { columns: plan.tileColumns };
  return null;
}

export function clampSpan(span: number, columns: number): number {
  if (!Number.isFinite(span) || span < 1) return 1;
  return Math.min(Math.floor(span), Math.max(1, columns));
}
