import { DEFAULT_STREAM_MAX_AGE_S } from "@sailboat/data-quality";
import { isCompoundType, type Binding, type ColumnsPerRow, type GenericSettings, type Layout, type Widget } from "@sailboat/layout";
import { GENERIC_PRESETS, type GenericPresetId } from "./catalog";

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
    night: "follow",
    rows: [{ id: "row", columns: 2, widgets: [] }],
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

export function addRow(layout: Layout, pageId: string): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  const id = unique(page.rows.map((row) => row.id), "row");
  page.rows.push({ id, columns: 2, widgets: [] });
  return next;
}

export function deleteRow(layout: Layout, pageId: string, rowId: string): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  page.rows = page.rows.filter((row) => row.id !== rowId);
  return next;
}

export function moveRow(layout: Layout, pageId: string, rowId: string, direction: -1 | 1): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  const index = page.rows.findIndex((row) => row.id === rowId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= page.rows.length) return layout;
  const [row] = page.rows.splice(index, 1);
  if (!row) return layout;
  page.rows.splice(target, 0, row);
  return next;
}

export function setRowColumns(layout: Layout, pageId: string, rowId: string, columns: ColumnsPerRow): Layout {
  const next = structuredClone(layout);
  const row = next.pages.find((item) => item.id === pageId)?.rows.find((item) => item.id === rowId);
  if (!row) return layout;
  row.columns = columns;
  return next;
}

export function addWidget(
  layout: Layout,
  pageId: string,
  rowId: string,
  type: string,
  title: string,
  preset?: GenericPresetId,
): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  const row = page?.rows.find((item) => item.id === rowId);
  if (!page || !row) return layout;
  const id = unique(
    page.rows.flatMap((item) => item.widgets.map((widget) => widget.id)),
    slugId(preset ?? type),
  );
  if (isCompoundType(type)) {
    row.widgets.push({ id, kind: "compound", type, title, settings: {}, night: "follow" });
    return next;
  }
  const chosen = preset ? GENERIC_PRESETS[preset] : undefined;
  row.widgets.push({
    id,
    kind: "simple",
    type: "generic",
    title: chosen?.title ?? title,
    header: chosen?.title,
    bindings: chosen ? [{ paths: [chosen.path], unit: chosen.unit, staleAfterS: DEFAULT_STREAM_MAX_AGE_S }] : [],
    settings: chosen?.settings ?? { format: "decimal", decimals: 1, style: "number", thresholdSide: "high" },
    night: "follow",
  });
  return next;
}

export function setGenericConfig(
  layout: Layout,
  pageId: string,
  widgetId: string,
  input: { header: string; path: string; unit: Binding["unit"]; settings: GenericSettings },
): Layout {
  const next = structuredClone(layout);
  const widget = findWidget(next, pageId, widgetId);
  if (!widget || widget.kind !== "simple") return layout;
  const trimmed = input.header.trim();
  if (trimmed) widget.header = trimmed;
  else {
    delete widget.header;
    delete widget.title;
  }
  widget.bindings = input.path
    ? [{ paths: [input.path], unit: input.unit, staleAfterS: widget.bindings[0]?.staleAfterS ?? DEFAULT_STREAM_MAX_AGE_S }]
    : [];
  widget.settings = input.settings;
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
  for (const row of page.rows) row.widgets = row.widgets.filter((widget) => widget.id !== widgetId);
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
      staleAfterS: previous?.staleAfterS ?? DEFAULT_STREAM_MAX_AGE_S,
      transform: previous?.transform,
      sourcePreference: previous?.sourcePreference,
    },
  ];
  return next;
}

/** Swap a widget with its neighbour in the same row. */
export function moveWidgetWithin(layout: Layout, pageId: string, widgetId: string, direction: -1 | 1): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  for (const row of page.rows) {
    const index = row.widgets.findIndex((widget) => widget.id === widgetId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= row.widgets.length) continue;
    const [widget] = row.widgets.splice(index, 1);
    if (!widget) return layout;
    row.widgets.splice(target, 0, widget);
    return next;
  }
  return layout;
}

/** Move a widget onto the row above or below. It stays next to the boundary it crossed. */
export function moveWidgetToRow(layout: Layout, pageId: string, widgetId: string, direction: -1 | 1): Layout {
  const next = structuredClone(layout);
  const page = next.pages.find((item) => item.id === pageId);
  if (!page) return layout;
  const rowIndex = page.rows.findIndex((row) => row.widgets.some((widget) => widget.id === widgetId));
  const destination = rowIndex + direction;
  if (rowIndex < 0 || destination < 0 || destination >= page.rows.length) return layout;
  const row = page.rows[rowIndex];
  const target = page.rows[destination];
  if (!row || !target) return layout;
  const index = row.widgets.findIndex((widget) => widget.id === widgetId);
  const [widget] = row.widgets.splice(index, 1);
  if (!widget) return layout;
  if (direction < 0) target.widgets.push(widget);
  else target.widgets.unshift(widget);
  return next;
}

function findWidget(layout: Layout, pageId: string, widgetId: string): Widget | undefined {
  const page = layout.pages.find((item) => item.id === pageId);
  if (!page) return undefined;
  for (const row of page.rows) {
    const widget = row.widgets.find((item) => item.id === widgetId);
    if (widget) return widget;
  }
  return undefined;
}

function unique(existing: string[], base: string): string {
  if (!existing.includes(base)) return base;
  let n = 2;
  while (existing.includes(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
