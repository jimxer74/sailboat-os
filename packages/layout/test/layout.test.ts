import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clampSpan,
  columnsForWidth,
  defaultLayout,
  deviceClassForWidth,
  loadLayout,
  reflow,
  resolveBinding,
  slotPlacement,
  type Reading,
} from "../src/index.ts";

test("the default layout is valid and keeps the four built-in pages", () => {
  const layout = defaultLayout();
  assert.equal(layout.layoutSchemaVersion, 3);
  assert.deepEqual(
    layout.pages.map((page) => page.id),
    ["now", "wind", "alarms", "anchor"],
  );
  assert.equal(layout.pages[1]?.template, "single");
  const wind = layout.pages[1]?.slots.main[0];
  assert.equal(wind?.type, "windDial");
  assert.equal(wind?.kind, "compound");
  assert.equal(wind && "bindings" in wind, false);
  const alarms = layout.pages[2]?.slots.list ?? [];
  assert.equal(alarms.length, 1);
  assert.equal(alarms[0]?.type, "alarms");
  assert.equal(alarms[0]?.kind, "compound");
  const depth = layout.pages[0]?.slots.tiles[0];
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
  assert.equal(loaded.layout.layoutSchemaVersion, 3);
  const widgets = loaded.layout.pages[0]?.slots.list ?? [];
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

test("grid columns are stored on the cells slot, not on an empty page wrapper", () => {
  const wide = reflow("grid", 1440, 3);
  assert.deepEqual(slotPlacement(wide, "cells"), { columns: 3 });
  assert.equal(slotPlacement(wide, "main"), null);
  assert.deepEqual(slotPlacement(reflow("grid", 390, 3), "cells"), { columns: 1 });
  assert.deepEqual(slotPlacement(reflow("grid", 820, 3), "cells"), { columns: 2 });
  assert.deepEqual(slotPlacement(reflow("tv", 1920, 4), "cells"), { columns: 4, rows: 2 });
  assert.deepEqual(slotPlacement(reflow("dashboard", 1440, 4), "tiles"), { columns: 4 });
  assert.equal(slotPlacement(reflow("dashboard", 1440, 4), "hero"), null);
});

test("column count is a maximum and shrinks on narrower screens", () => {
  assert.equal(columnsForWidth(3, 390), 1);
  assert.equal(columnsForWidth(3, 820), 2);
  assert.equal(columnsForWidth(3, 1440), 3);
  assert.equal(columnsForWidth(4, 1440), 4);
  assert.equal(columnsForWidth(2, 1600), 2);
  assert.deepEqual(reflow("grid", 390, 3), { template: "grid", columns: 1 });
  assert.deepEqual(reflow("grid", 820, 3), { template: "grid", columns: 2 });
  assert.deepEqual(reflow("grid", 1440, 3), { template: "grid", columns: 3 });
  assert.deepEqual(reflow("dashboard", 390, 4), { template: "dashboard", tileColumns: 1, heroStacked: true });
  assert.deepEqual(reflow("dashboard", 820, 4), { template: "dashboard", tileColumns: 2, heroStacked: false });
  assert.deepEqual(reflow("tv", 390, 4), { template: "tv", columns: 1 });
  assert.deepEqual(reflow("tv", 1440, 4), { template: "tv", columns: 4, rows: 2 });
  assert.equal(clampSpan(3, 1), 1);
  assert.equal(clampSpan(3, 3), 3);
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
  assert.equal(loaded.layout.layoutSchemaVersion, 3);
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
  layout.pages[0]?.slots.tiles.push({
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
  assert.equal(loaded.layout.pages[0]?.slots.tiles.at(-1)?.type, "polarTarget");
});

test("templates reflow across phone, tablet, and laptop widths", () => {
  assert.equal(deviceClassForWidth(390), "phone");
  assert.equal(deviceClassForWidth(800), "tablet");
  assert.equal(deviceClassForWidth(1280), "laptop");
  assert.deepEqual(reflow("split", 390), { template: "split", stacked: true });
  assert.deepEqual(reflow("split", 900), { template: "split", stacked: false });
  assert.deepEqual(reflow("single", 390), { template: "single" });
  assert.deepEqual(reflow("stack", 1280), { template: "stack" });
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
