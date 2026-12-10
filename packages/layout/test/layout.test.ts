import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addSlotCells,
  clampFraction,
  columnsForWidth,
  defaultLayout,
  deviceClassForWidth,
  genericSettingsSchema,
  loadLayout,
  nextGridCell,
  presentGeneric,
  resolveBinding,
  rowsForWidgets,
  thresholdTone,
  type Reading,
} from "../src/index.ts";

test("the default layout is valid and keeps the four built-in pages", () => {
  const layout = defaultLayout();
  assert.equal(layout.layoutSchemaVersion, 5);
  assert.deepEqual(
    layout.pages.map((page) => page.id),
    ["now", "wind", "alarms", "nav", "anchor", "engine"],
  );
  const wind = layout.pages[1]?.rows[0]?.widgets[0];
  assert.equal(wind?.type, "windDial");
  assert.equal(wind?.kind, "compound");
  assert.equal(layout.pages[1]?.rows[0]?.columns, 1);
  const alarms = layout.pages[2]?.rows ?? [];
  assert.equal(alarms.length, 2);
  assert.equal(alarms[0]?.widgets[0]?.type, "alarms");
  assert.equal(alarms[1]?.widgets[0]?.type, "aisTargets");
  assert.equal(alarms[0]?.columns, 1);
  const now = layout.pages[0]?.rows ?? [];
  assert.equal(now[0]?.columns, 1);
  assert.equal(now[0]?.widgets[0]?.type, "generic");
  assert.equal(now[1]?.columns, 2);
  const depth = now[1]?.widgets[0];
  const soc = now[1]?.widgets[1];
  const starter = now[1]?.widgets[2];
  assert.equal(depth?.kind, "simple");
  if (depth?.kind === "simple") {
    assert.equal(depth.settings.style, "number");
    assert.equal(depth.bindings[0]?.paths[0], "environment.depth.belowTransducer");
  }
  if (soc?.kind === "simple") assert.equal(soc.settings.style, "gauge");
  if (starter?.kind === "simple") assert.equal(starter.settings.style, "bar");
  assert.equal(layout.pages[3]?.rows[0]?.widgets[0]?.type, "miniMap");
  assert.equal(layout.pages[4]?.rows[0]?.columns, 1);
  assert.equal(layout.pages[4]?.rows[0]?.widgets[0]?.type, "anchorWatch");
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
  assert.equal(loaded.layout.layoutSchemaVersion, 5);
  const rows = loaded.layout.pages[0]?.rows ?? [];
  assert.equal(rows.length, 3);
  assert.equal(rows[0]?.columns, 1);
  assert.equal(rows[0]?.widgets[0]?.kind, "compound");
  assert.equal(rows[0]?.widgets[0]?.type, "windDial");
  assert.equal(rows[0]?.widgets[0]?.header, "Breeze");
  assert.equal("bindings" in (rows[0]?.widgets[0] ?? {}), false);
  assert.equal(rows[1]?.widgets[0]?.type, "alarms");
  const depth = rows[2]?.widgets[0];
  assert.equal(depth?.type, "generic");
  if (depth?.kind === "simple") {
    assert.equal(depth.bindings[0]?.paths[0], "environment.depth.belowTransducer");
    assert.equal(depth.settings.format, "decimal");
    assert.equal(depth.settings.style, "number");
    assert.equal(depth.header, "Depth");
  }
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
  assert.equal(rowsForWidgets(3, 1), 3);
});

test("the add-widget placeholder takes the empty cells on that line", () => {
  assert.deepEqual(nextGridCell([], 3), { row: 1, column: 1 });
  assert.deepEqual(nextGridCell([1], 3), { row: 1, column: 2 });
  assert.deepEqual(addSlotCells([], 3), [
    { row: 1, column: 1 },
    { row: 1, column: 2 },
    { row: 1, column: 3 },
  ]);
  assert.deepEqual(addSlotCells([1], 3), [
    { row: 1, column: 2 },
    { row: 1, column: 3 },
  ]);
  assert.deepEqual(addSlotCells([1, 1, 1], 3), [
    { row: 2, column: 1 },
    { row: 2, column: 2 },
    { row: 2, column: 3 },
  ]);
  assert.deepEqual(addSlotCells([1, 1], 2), [
    { row: 2, column: 1 },
    { row: 2, column: 2 },
  ]);
  assert.deepEqual(addSlotCells([2], 3), [{ row: 1, column: 3 }]);
  const phoneColumns = columnsForWidth(4, 390);
  assert.equal(phoneColumns, 2);
  assert.deepEqual(nextGridCell([1, 1, 1], phoneColumns), { row: 2, column: 2 });
  assert.deepEqual(addSlotCells([1, 1, 1], phoneColumns), [{ row: 2, column: 2 }]);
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
  assert.equal(loaded.layout.layoutSchemaVersion, 5);
  const page = loaded.layout.pages[0];
  assert.equal(page?.rows.length, 1);
  assert.equal(page?.rows[0]?.columns, 4);
  assert.equal(page?.rows[0]?.widgets[0]?.type, "generic");
  assert.equal("nav" in (page ?? {}), false);
  assert.equal("template" in (page ?? {}), false);
  assert.equal("slots" in (page ?? {}), false);
});

test("an invalid layout falls back to the built-in pages", () => {
  const broken = loadLayout({ layoutSchemaVersion: 1, pages: [] });
  assert.equal(broken.fallback, true);
  assert.deepEqual(
    broken.layout.pages.map((page) => page.name),
    ["Now", "Wind", "Alarms", "Nav", "Anchor", "Engine"],
  );
  const nonsense = loadLayout("nope");
  assert.equal(nonsense.fallback, true);
  assert.match(nonsense.error ?? "", /layoutSchemaVersion|Expected/);
});

test("an old simple widget becomes a generic widget and an unknown type does too", () => {
  const layout = defaultLayout();
  const tiles = layout.pages[0]?.rows[1];
  assert.ok(tiles);
  tiles.widgets.push({
    id: "later",
    kind: "simple",
    type: "generic",
    title: "Target",
    bindings: [],
    settings: { format: "integer", decimals: 1, style: "number", thresholdSide: "high" },
    night: "follow",
  });
  const loaded = loadLayout(layout);
  assert.equal(loaded.fallback, false);
  assert.equal(loaded.layout.pages[0]?.rows[1]?.widgets.at(-1)?.type, "generic");
  const migrated = loadLayout({
    layoutSchemaVersion: 4,
    pages: [
      {
        id: "now",
        name: "Now",
        icon: "boat",
        order: 0,
        template: "grid",
        columns: 2,
        slots: {
          cells: [
            { id: "depth", kind: "simple", type: "number", title: "Depth", bindings: [{ paths: ["environment.depth.belowTransducer"], unit: "m" }] },
            {
              id: "soc",
              kind: "simple",
              type: "socBattery",
              title: "House",
              bindings: [{ paths: ["electrical.batteries.house.capacity.stateOfCharge"], unit: "percent" }],
            },
            { id: "odd", kind: "simple", type: "polarTarget", title: "Odd", bindings: [] },
          ],
        },
      },
    ],
  });
  assert.equal(migrated.fallback, false);
  const widgets = migrated.layout.pages[0]?.rows.flatMap((row) => row.widgets) ?? [];
  assert.equal(widgets.length, 3);
  assert.ok(widgets.every((widget) => widget.type === "generic"));
  const soc = widgets[1];
  if (soc?.kind === "simple") {
    assert.equal(soc.settings.style, "bar");
    assert.equal(soc.settings.format, "percentage");
    assert.equal(soc.settings.min, 0);
    assert.equal(soc.settings.max, 100);
    assert.equal(soc.bindings[0]?.paths[0], "electrical.batteries.house.capacity.stateOfCharge");
    assert.equal(soc.header, "House");
  }
  assert.equal(migrated.layout.pages[0]?.rows[0]?.columns, 2);
  assert.equal(migrated.layout.pages[0]?.rows[0]?.widgets.length, 2);
  assert.equal(migrated.layout.pages[0]?.rows[1]?.widgets.length, 1);
});

test("older templates become rows", () => {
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
  assert.equal(loaded.layout.layoutSchemaVersion, 5);
  const pages = loaded.layout.pages;
  const ids = (index: number) => pages[index]?.rows.map((row) => row.widgets.map((widget) => widget.id));
  assert.deepEqual(ids(0), [["solo"]]);
  assert.equal(pages[0]?.rows[0]?.columns, 1);
  assert.deepEqual(ids(1), [["a"], ["b"]]);
  assert.equal(pages[1]?.rows[0]?.columns, 1);
  assert.deepEqual(ids(2), [["main", "side"]]);
  assert.equal(pages[2]?.rows[0]?.columns, 2);
  assert.deepEqual(ids(3), [["g"]]);
  assert.equal(pages[3]?.rows[0]?.columns, 3);
  assert.deepEqual(ids(4), [["hero"], ["tile"]]);
  assert.equal(pages[4]?.rows[0]?.columns, 1);
  assert.equal(pages[4]?.rows[1]?.columns, 2);
  assert.deepEqual(ids(5), [["first"], ["second", "third"]]);
  assert.equal(pages[5]?.rows[0]?.columns, 1);
  assert.equal(pages[5]?.rows[1]?.columns, 4);
});

test("version 4 dashboard rows keep each top widget full width", () => {
  const widget = (id: string) => ({ id, kind: "simple", type: "number", title: id, bindings: [] });
  const loaded = loadLayout({
    layoutSchemaVersion: 4,
    pages: [
      {
        id: "dash",
        name: "Dash",
        icon: "page",
        order: 0,
        template: "dashboard",
        columns: 3,
        slots: {
          top: [widget("hero"), widget("second")],
          grid: [widget("t1"), widget("t2"), widget("t3"), widget("t4")],
        },
      },
    ],
  });
  assert.equal(loaded.fallback, false);
  const rows = loaded.layout.pages[0]?.rows ?? [];
  assert.deepEqual(
    rows.map((row) => ({ columns: row.columns, ids: row.widgets.map((item) => item.id) })),
    [
      { columns: 1, ids: ["hero"] },
      { columns: 1, ids: ["second"] },
      { columns: 3, ids: ["t1", "t2", "t3"] },
      { columns: 3, ids: ["t4"] },
    ],
  );
});

test("a row narrows on a phone and a tablet without dropping widgets", () => {
  assert.equal(deviceClassForWidth(390), "phone");
  assert.equal(deviceClassForWidth(800), "tablet");
  assert.equal(deviceClassForWidth(1280), "laptop");
  assert.equal(columnsForWidth(3, 390), 2);
  assert.equal(columnsForWidth(6, 900), 3);
  assert.equal(columnsForWidth(6, 1440), 6);
  assert.equal(rowsForWidgets(4, columnsForWidth(3, 390)), 2);
});

test("generic format, ratio scaling, clamp, and threshold colour", () => {
  const base = { decimals: 1 as const, style: "number" as const, thresholdSide: "high" as const };
  assert.equal(presentGeneric(12.4, { ...base, format: "integer" }).text, "12");
  assert.equal(presentGeneric(12.44, { ...base, format: "decimal", decimals: 1 }).text, "12.4");
  assert.equal(presentGeneric(12.44, { ...base, format: "decimal", decimals: 2 }).text, "12.44");
  assert.equal(
    presentGeneric(0.782, { ...base, format: "percentage", sourceUnit: "ratio" }).text,
    "78.2%",
  );
  assert.equal(presentGeneric(42.2, { ...base, format: "percentage", sourceUnit: "V" }).text, "42.2%");
  assert.equal(
    presentGeneric(1, { ...base, format: "decimal", sourceUnit: "m/s", displayUnit: "kn" }).text.startsWith("1.9"),
    true,
  );
  assert.equal(
    presentGeneric(273.15, { ...base, format: "decimal", decimals: 1, sourceUnit: "K", displayUnit: "C" }).text,
    "0.0°C",
  );
  assert.equal(
    presentGeneric(Math.PI / 2, { ...base, format: "integer", sourceUnit: "rad", displayUnit: "deg" }).text,
    "90°",
  );
  const bar = presentGeneric(15, {
    format: "decimal",
    decimals: 1,
    style: "bar",
    min: 0,
    max: 10,
    thresholdSide: "high",
    warn: 8,
    alarm: 12,
  });
  assert.equal(bar.fraction, 1);
  assert.equal(bar.tone, "alarm");
  const under = presentGeneric(-4, { format: "decimal", decimals: 1, style: "gauge", min: 0, max: 10, thresholdSide: "high" });
  assert.equal(under.fraction, 0);
  assert.equal(under.text, "-4.0");
  assert.equal(clampFraction(5, 0, 10), 0.5);
  assert.equal(thresholdTone(9, 8, 12, "high"), "warn");
  assert.equal(thresholdTone(7, 8, 12, "high"), "normal");
  assert.equal(thresholdTone(11, 12, 11, "low"), "alarm");
  assert.equal(thresholdTone(11.5, 12, 11, "low"), "warn");
  assert.equal(thresholdTone(13, 12, 11, "low"), "normal");
});

test("bar and gauge config requires min below max", () => {
  assert.equal(genericSettingsSchema.safeParse({ style: "bar", min: 5, max: 5 }).success, false);
  assert.equal(genericSettingsSchema.safeParse({ style: "gauge", min: 10, max: 4 }).success, false);
  assert.equal(genericSettingsSchema.safeParse({ style: "number", min: 4, max: 4 }).success, false);
  assert.equal(genericSettingsSchema.safeParse({ style: "bar" }).success, false);
  const ok = genericSettingsSchema.safeParse({ style: "gauge", min: 0, max: 100, format: "percentage" });
  assert.equal(ok.success, true);
  assert.equal(genericSettingsSchema.safeParse({ style: "number" }).success, true);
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
