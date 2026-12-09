import type { DeviceClass, TemplateId } from "./schema.js";

export type Reflow =
  | { template: "single" }
  | { template: "grid"; columns: number }
  | { template: "split"; stacked: boolean }
  | { template: "stack" }
  | { template: "dashboard"; tileColumns: number; heroStacked: boolean }
  | { template: "tv"; columns: 4; rows: 2 };

export function deviceClassForWidth(width: number): DeviceClass {
  if (width < 640) return "phone";
  if (width < 1024) return "tablet";
  if (width < 1600) return "laptop";
  return "tv";
}

/**
 * How a template places its slots at a viewport width.
 * Phone is under 640 px, tablet under 1024, laptop under 1600.
 * The tv template always uses its 16:9 grid, whatever the width.
 */
export function reflow(
  template: TemplateId,
  width: number,
  columns: 2 | 3 | 4 = 2,
  phoneColumns: 1 | 2 = 1,
): Reflow {
  if (template === "single") return { template: "single" };
  if (template === "stack") return { template: "stack" };
  if (template === "tv") return { template: "tv", columns: 4, rows: 2 };
  if (template === "split") return { template: "split", stacked: width < 800 };
  if (template === "grid") {
    if (width < 640) return { template: "grid", columns: phoneColumns };
    if (width < 1024) return { template: "grid", columns: 2 };
    return { template: "grid", columns };
  }
  if (width < 640) return { template: "dashboard", tileColumns: 2, heroStacked: true };
  if (width < 1024) return { template: "dashboard", tileColumns: 3, heroStacked: false };
  return { template: "dashboard", tileColumns: 4, heroStacked: false };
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
