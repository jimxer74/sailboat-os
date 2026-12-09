import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultLayout,
  deviceClassForWidth,
  loadLayout,
  reflow,
  resolveBinding,
  type Reading,
} from "../src/index.ts";

test("the default layout is valid and keeps the four built-in pages", () => {
  const layout = defaultLayout();
  assert.equal(layout.layoutSchemaVersion, 1);
  assert.deepEqual(
    layout.pages.map((page) => page.id),
    ["now", "wind", "alarms", "anchor"],
  );
  assert.equal(layout.pages[1]?.template, "single");
  assert.equal(layout.pages[1]?.slots.main[0]?.type, "windDial");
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
  assert.deepEqual(reflow("grid", 390, 4, 2), { template: "grid", columns: 2 });
  assert.deepEqual(reflow("grid", 800, 4, 1), { template: "grid", columns: 2 });
  assert.deepEqual(reflow("grid", 1280, 4, 1), { template: "grid", columns: 4 });
  assert.deepEqual(reflow("split", 390), { template: "split", stacked: true });
  assert.deepEqual(reflow("split", 900), { template: "split", stacked: false });
  assert.deepEqual(reflow("dashboard", 390), { template: "dashboard", tileColumns: 2, heroStacked: true });
  assert.deepEqual(reflow("dashboard", 800), { template: "dashboard", tileColumns: 3, heroStacked: false });
  assert.deepEqual(reflow("dashboard", 1280), { template: "dashboard", tileColumns: 4, heroStacked: false });
  assert.deepEqual(reflow("single", 390), { template: "single" });
  assert.deepEqual(reflow("stack", 1280), { template: "stack" });
  assert.deepEqual(reflow("tv", 390), { template: "tv", columns: 4, rows: 2 });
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
