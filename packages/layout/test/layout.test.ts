import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clampSpan,
  columnsForWidth,
  defaultLayout,
  nextGridCell,
  rowsForWidgets,
  deviceClassForWidth,
  loadLayout,
  reflow,
  resolveBinding,
  slotPlacement,
  type Reading,
} from "../src/index.ts";

test("the default layout is valid and keeps the four built-in pages", () => {
  const layout = defaultLayout();
  assert.equal(layout.layoutSchemaVersion, 4);
  assert.deepEqual(
    layout.pages.map((page) => page.id),
    ["now", "wind", "alarms", "anchor"],
  );
  assert.equal(layout.pages[1]?.template, "grid");
  assert.equal(layout.pages[1]?.columns, 1);
  const wind = layout.pages[1]?.slots.cells[0];
  assert.equal(wind?.type, "windDial");
  assert.equal(wind?.kind, "compound");
  assert.equal(wind && "bindings" in wind, false);
  const alarms = layout.pages[2]?.slots.cells ?? [];
  assert.equal(alarms.length, 2);
  assert.equal(alarms[0]?.type, "alarms");
  assert.equal(alarms[1]?.type, "aisTargets");
  assert.equal(alarms[1]?.kind, "compound");
  assert.equal(alarms[0]?.kind, "compound");
  const depth = layout.pages[0]?.slots.grid[0];
  assert.equal(depth?.kind, "simple");
  if (depth?.kind === "simple") assert.ok(depth.bindings.length > 0);
});

test("version 1 layouts gain a header and drop bindings on compound widgets", () => {
  const loaded = loadLayout({
    layoutSchemaVersion: 1,
    pages: [
      {
        id: "wind",
        name: "Wind",
        icon: "wind",
        order: 0,
        nav: { phone: true, tablet: true, laptop: true, tv: true },
        template: "stack",
        slots: {
          list: [
            {
              id: "wind-dial",
              type: "windDial",
              title: "Breeze",
              bindings: [{ paths: ["environment.wind.angleApparent"] }],
            },
            { id: "active", type: "activeAlarms", title: "Active" },
            { id: "history", type: "alarmHistory", title: "Recent" },
            {
              id: "depth",
              type: "number",
              title: "Depth",
              bindings: [{ paths: ["environment.depth.belowTransducer"], unit: "m" }],
            },
          ],
        },
      },
    ],
  });
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.layout.layoutSchemaVersion, 4);
  assert.equal(loaded.layout.pages[0]?.template, "grid");
  assert.equal(loaded.layout.pages[0]?.columns, 1);
  const widgets = loaded.layout.pages[0]?.slots.cells ?? [];
  assert.equal(widgets.length, 3);
  assert.equal(widgets[0]?.kind, "compound");
  assert.equal(widgets[0]?.type, "windDial");
  assert.equal(widgets[0]?.header, "Breeze");
  assert.equal("bindings" in (widgets[0] ?? {}), false);
  assert.equal(widgets[1]?.kind, "compound");
  assert.equal(widgets[1]?.type, "alarms");
  assert.equal(widgets[2]?.kind, "simple");
  if (widgets[2]?.kind === "simple") assert.equal(widgets[2].bindings[0]?.paths[0], "environment.depth.belowTransducer");
});

test("columns per row wrap, and one column stays one column", () => {
  assert.equal(columnsForWidth(2, 390), 2);
  assert.equal(columnsForWidth(3, 390), 2);
  assert.equal(columnsForWidth(3, 820), 3);
  assert.equal(columnsForWidth(6, 820), 3);
  assert.equal(columnsForWidth(6, 1440), 6);
  assert.equal(columnsForWidth(1, 390), 1);
  assert.equal(columnsForWidth(1, 820), 1);
  assert.equal(columnsForWidth(1, 1440), 1);
  assert.equal(rowsForWidgets(6, 2), 3);
  assert.equal(rowsForWidgets(6, 3), 2);
  assert.equal(rowsForWidgets(6, 1), 6);
  assert.deepEqual(reflow("grid", 390, 2), { template: "grid", columns: 2 });
  assert.deepEqual(reflow("grid", 1440, 3), { template: "grid", columns: 3 });
  assert.deepEqual(reflow("grid", 390, 1), { template: "grid", columns: 1 });
  assert.deepEqual(reflow("dashboard", 1440, 1), { template: "dashboard", columns: 1 });
  assert.deepEqual(slotPlacement(reflow("grid", 1440, 3), "cells"), { columns: 3 });
  assert.deepEqual(slotPlacement(reflow("dashboard", 1440, 3), "grid"), { columns: 3 });
  assert.deepEqual(slotPlacement(reflow("dashboard", 390, 1), "grid"), { columns: 1 });
  assert.deepEqual(slotPlacement(reflow("dashboard", 1440, 4), "top"), { columns: 1 });
  assert.equal(clampSpan(4, 2), 2);
  assert.equal(clampSpan(3, 1), 1);
});

test("the add-widget placeholder takes the first empty cell", () => {
  assert.deepEqual(nextGridCell([], 3), { row: 1, column: 1 });
  assert.deepEqual(nextGridCell([1], 3), { row: 1, column: 2 });
  assert.deepEqual(nextGridCell([1, 1, 1, 1], 3), { row: 2, column: 2 });
  assert.deepEqual(nextGridCell([1, 1, 1], 2), { row: 2, column: 2 });
  assert.deepEqual(nextGridCell([1, 1, 1], 3), { row: 2, column: 1 });
  assert.deepEqual(nextGridCell([1, 1], 1), { row: 3, column: 1 });
  assert.deepEqual(nextGridCell([2, 2], 3), { row: 2, column: 3 });
  assert.deepEqual(nextGridCell([2], 3), { row: 1, column: 3 });
  const phoneColumns = columnsForWidth(4, 390);
  assert.equal(phoneColumns, 2);
  assert.deepEqual(nextGridCell([1, 1, 1], phoneColumns), { row: 2, column: 2 });
  assert.deepEqual(nextGridCell([1, 1, 1], 4), { row: 1, column: 4 });
  assert.deepEqual(nextGridCell([1], columnsForWidth(1, 1440)), { row: 2, column: 1 });
});

test("version 2 device overrides collapse to one maximum column count", () => {
  const loaded = loadLayout({
    layoutSchemaVersion: 2,
    pages: [
      {
        id: "grid",
        name: "Grid",
        icon: "grid",
        order: 0,
        nav: { phone: true, tablet: true, laptop: true, tv: false },
        template: "grid",
        columns: 2,
        phoneColumns: 2,
        deviceOverride: {
          laptop: { columns: 4 },
          tv: { columns: 3, template: "tv" },
        },
        slots: {
          cells: [{ id: "depth", kind: "simple", type: "number", title: "Depth", bindings: [] }],
        },
      },
    ],
  });
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.layout.layoutSchemaVersion, 4);
  const page = loaded.layout.pages[0];
  assert.equal(page?.columns, 4);
  assert.equal(page?.template, "grid");
  assert.equal("nav" in (page ?? {}), false);
  assert.equal("phoneColumns" in (page ?? {}), false);
  assert.equal("deviceOverride" in (page ?? {}), false);
  assert.equal(page?.slots.cells[0]?.kind, "simple");
});

test("an invalid layout falls back to the built-in pages", () => {
  const broken = loadLayout({ layoutSchemaVersion: 1, pages: [] });
  assert.equal(broken.fallback, true);
  assert.deepEqual(
    broken.layout.pages.map((page) => page.name),
    ["Now", "Wind", "Alarms", "Anchor"],
  );
  const nonsense = loadLayout("nope");
  assert.equal(nonsense.fallback, true);
  assert.match(nonsense.error ?? "", /layoutSchemaVersion|Expected/);
});

test("an unknown widget type stays in a valid layout for the placeholder", () => {
  const layout = defaultLayout();
  layout.pages[0]?.slots.grid.push({
    id: "later",
    kind: "simple",
    type: "polarTarget",
    title: "Target",
    bindings: [],
    settings: {},
    night: "follow",
  });
  const loaded = loadLayout(layout);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.layout.pages[0]?.slots.grid.at(-1)?.type, "polarTarget");
});

test("older templates become grid or dashboard", () => {
  const page = (template: string, slots: Record<string, unknown[]>, columns = 3) => ({
    id: template,
    name: template,
    icon: "page",
    order: 0,
    template,
    columns,
    slots,
  });
  const widget = (id: string) => ({ id, kind: "simple", type: "number", title: id, bindings: [] });
  const loaded = loadLayout({
    layoutSchemaVersion: 3,
    pages: [
      page("single", { main: [widget("solo")] }),
      page("stack", { list: [widget("a"), widget("b")] }, 4),
      page("split", { main: [widget("main")], side: [widget("side")] }, 4),
      page("grid", { cells: [widget("g")] }, 3),
      page("dashboard", { hero: [widget("hero")], tiles: [widget("tile")] }, 2),
      page("tv", { cells: [widget("first"), widget("second"), widget("third")] }, 4),
    ],
  });
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.layout.layoutSchemaVersion, 4);
  const pages = loaded.layout.pages;
  assert.equal(pages[0]?.template, "grid");
  assert.equal(pages[0]?.columns, 1);
  assert.equal(pages[0]?.slots.cells[0]?.id, "solo");
  assert.equal(pages[1]?.template, "grid");
  assert.equal(pages[1]?.columns, 1);
  assert.deepEqual(pages[1]?.slots.cells.map((item) => item.id), ["a", "b"]);
  assert.equal(pages[2]?.template, "grid");
  assert.equal(pages[2]?.columns, 2);
  assert.deepEqual(pages[2]?.slots.cells.map((item) => item.id), ["main", "side"]);
  assert.equal(pages[3]?.template, "grid");
  assert.equal(pages[3]?.columns, 3);
  assert.equal(pages[4]?.template, "dashboard");
  assert.equal(pages[4]?.columns, 2);
  assert.equal(pages[4]?.slots.top[0]?.id, "hero");
  assert.equal(pages[4]?.slots.grid[0]?.id, "tile");
  assert.equal(pages[5]?.template, "dashboard");
  assert.equal(pages[5]?.columns, 4);
  assert.equal(pages[5]?.slots.top[0]?.id, "first");
  assert.deepEqual(pages[5]?.slots.grid.map((item) => item.id), ["second", "third"]);
});

test("templates reflow across phone, tablet, and laptop widths", () => {
  assert.equal(deviceClassForWidth(390), "phone");
  assert.equal(deviceClassForWidth(800), "tablet");
  assert.equal(deviceClassForWidth(1280), "laptop");
  assert.deepEqual(reflow("grid", 390, 2), { template: "grid", columns: 2 });
  assert.deepEqual(reflow("dashboard", 900, 6), { template: "dashboard", columns: 3 });
});

test("a fresh zero is a value, and a quiet path is stale or missing", () => {
  const now = 50_000;
  const binding = {
    paths: ["environment.wind.speedApparent"],
    staleAfterS: 15,
  };
  const missing = resolveBinding(binding, now, () => undefined);
  assert.equal(missing.status, "missing");
  const stale = resolveBinding(binding, now, () => ({ value: 0, at: now - 20_000 }));
  assert.equal(stale.status, "stale");
  const zero = resolveBinding(binding, now, () => ({ value: 0, at: now - 1000 }));
  assert.deepEqual(zero, { status: "ok", value: 0, values: [0] });
});

test("window transforms and VMG use only real samples", () => {
  const now = 100_000;
  const reading: Reading = {
    value: 4,
    at: now,
    history: [
      { value: 2, at: now - 10_000 },
      { value: 10, at: now - 40_000 },
    ],
  };
  const avg = resolveBinding(
    { paths: ["x"], staleAfterS: 30, transform: { op: "avg", windowS: 30 } },
    now,
    () => reading,
  );
  assert.equal(avg.status, "ok");
  if (avg.status === "ok") assert.equal(avg.value, 3);
  const diff = resolveBinding(
    { paths: ["x"], staleAfterS: 30, transform: { op: "difference", windowS: 30 } },
    now,
    () => reading,
  );
  assert.equal(diff.status, "ok");
  if (diff.status === "ok") assert.equal(diff.value, 2);
  const vmg = resolveBinding(
    { paths: ["sog", "twa"], staleAfterS: 15, transform: { op: "derived", derived: "vmg" } },
    now,
    (path) => (path === "sog" ? { value: 4, at: now } : { value: 0, at: now }),
  );
  assert.equal(vmg.status, "ok");
  if (vmg.status === "ok") assert.equal(vmg.value, 4);
});
