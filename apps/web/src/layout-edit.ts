import { isCompoundType, type Binding, type Layout, type Page, type TemplateId, type Widget } from "@sailboat/layout";

const PRIMARY: Record<TemplateId, string> = {
  single: "main",
  grid: "cells",
  split: "main",
  stack: "list",
  dashboard: "tiles",
  tv: "cells",
};

export function slugId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "page";
}

export function addPage(layout: Layout, name: string): Layout {
  const next = structuredClone(layout);
  const id = unique(next.pages.map((page) => page.id), slugId(name));
  next.pages.push({
    id,
    name: name.trim() || "Page",
    icon: "page",
    order: next.pages.length,
    nav: { phone: true, tablet: true, laptop: true, tv: false },
    template: "stack",
    night: "follow",
    columns: 2,
    phoneColumns: 1,
    slots: { list: [] },
    deviceOverride: undefined,
  });
  return next;
}

export function renamePage(layout: Layout, pageId: string, name: string): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (page && name.trim()) page.name = name.trim();
  return next;
}

export function movePage(layout: Layout, pageId: string, direction: -1 | 1): Layout {
  const next = structuredClone(layout);
  const ordered = [...next.pages].sort((a, b) => a.order - b.order);
  const index = ordered.findIndex((page) => page.id === pageId);
  const swap = ordered[index + direction];
  const current = ordered[index];
  if (!current || !swap) return layout;
  const order = current.order;
  current.order = swap.order;
  swap.order = order;
  return next;
}

export function deletePage(layout: Layout, pageId: string): Layout {
  if (layout.pages.length < 2) return layout;
  const next = structuredClone(layout);
  next.pages = next.pages.filter((page) => page.id !== pageId);
  return next;
}

export function setTemplate(layout: Layout, pageId: string, template: TemplateId): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page || page.template === template) return next;
  const widgets = Object.values(page.slots).flat();
  page.template = template;
  page.slots = emptySlots(template);
  page.slots[PRIMARY[template]] = widgets;
  return next;
}

export function setColumns(layout: Layout, pageId: string, columns: 2 | 3 | 4): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (page) page.columns = columns;
  return next;
}

export function addWidget(layout: Layout, pageId: string, slot: string, type: string, title: string): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  if (!page.slots[slot]) page.slots[slot] = [];
  const id = unique(
    Object.values(page.slots).flat().map((widget) => widget.id),
    slugId(type),
  );
  if (isCompoundType(type)) {
    page.slots[slot].push({ id, kind: "compound", type, title, settings: {}, night: "follow" });
  } else {
    page.slots[slot].push({ id, kind: "simple", type, title, bindings: [], settings: {}, night: "follow" });
  }
  return next;
}

export function setWidgetHeader(layout: Layout, pageId: string, widgetId: string, header: string): Layout {
  const next = structuredClone(layout);
  const widget = findWidget(next, pageId, widgetId);
  if (!widget) return layout;
  const trimmed = header.trim();
  if (!trimmed) {
    delete widget.header;
    delete widget.title;
    return next;
  }
  widget.header = trimmed;
  return next;
}

export function removeWidget(layout: Layout, pageId: string, widgetId: string): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  for (const slot of Object.keys(page.slots)) {
    page.slots[slot] = page.slots[slot].filter((widget) => widget.id !== widgetId);
  }
  return next;
}

export function setWidgetTitle(layout: Layout, pageId: string, widgetId: string, title: string): Layout {
  const next = structuredClone(layout);
  const widget = findWidget(next, pageId, widgetId);
  if (widget) widget.title = title;
  return next;
}

export function setWidgetBinding(
  layout: Layout,
  pageId: string,
  widgetId: string,
  path: string,
  unit: Binding["unit"],
): Layout {
  const next = structuredClone(layout);
  const widget = findWidget(next, pageId, widgetId);
  if (!widget || widget.kind !== "simple") return layout;
  if (!path) {
    widget.bindings = [];
    return next;
  }
  const previous = widget.bindings[0];
  widget.bindings = [
    {
      paths: [path],
      unit: unit ?? previous?.unit,
      staleAfterS: previous?.staleAfterS ?? 15,
      transform: previous?.transform,
      sourcePreference: previous?.sourcePreference,
    },
  ];
  return next;
}

export function slotNames(page: Page): string[] {
  if (page.template === "split") return ["main", "side"];
  if (page.template === "dashboard") return ["hero", "tiles"];
  if (page.template === "single") return ["main"];
  if (page.template === "stack") return ["list"];
  return ["cells"];
}

function findWidget(layout: Layout, pageId: string, widgetId: string): Widget | undefined {
  const page = layout.pages.find((item) => item.id === pageId);
  if (!page) return undefined;
  return Object.values(page.slots).flat().find((widget) => widget.id === widgetId);
}

function emptySlots(template: TemplateId): Record<string, Widget[]> {
  if (template === "split") return { main: [], side: [] };
  if (template === "dashboard") return { hero: [], tiles: [] };
  return { [PRIMARY[template]]: [] };
}

function unique(existing: string[], base: string): string {
  if (!existing.includes(base)) return base;
  let n = 2;
  while (existing.includes(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
