import assert from "node:assert/strict";
import { test } from "node:test";
import { columnsForWidth, defaultLayout, rowsForWidgets } from "@sailboat/layout";
import { addRow, addWidget, deleteRow, moveRow, moveWidgetToRow, moveWidgetWithin, setRowColumns } from "../src/layout-edit.ts";

test("add, move, and delete a row", () => {
  const start = defaultLayout();
  const added = addRow(start, "now");
  const rows = added.pages[0]?.rows ?? [];
  const created = rows[rows.length - 1];
  assert.equal(created?.columns, 2);
  assert.deepEqual(created?.widgets, []);
  const moved = moveRow(added, "now", created?.id ?? "", -1);
  assert.equal(moved.pages[0]?.rows[rows.length - 2]?.id, created?.id);
  const emptied = deleteRow(moved, "now", created?.id ?? "");
  assert.equal(emptied.pages[0]?.rows.some((row) => row.id === created?.id), false);
  const withWidget = addWidget(added, "now", created?.id ?? "", "generic", "Clock");
  const kept = withWidget.pages[0]?.rows.find((row) => row.id === created?.id);
  assert.equal(kept?.widgets.length, 1);
  const removed = deleteRow(withWidget, "now", created?.id ?? "");
  assert.equal(removed.pages[0]?.rows.some((row) => row.widgets.some((widget) => widget.type === "generic" && widget.title === "Clock")), false);
});

test("narrowing a row keeps every widget so the extras wrap", () => {
  const layout = setRowColumns(defaultLayout(), "now", "now-tiles", 1);
  const row = layout.pages[0]?.rows.find((item) => item.id === "now-tiles");
  assert.equal(row?.columns, 1);
  assert.equal(row?.widgets.length, 3);
  assert.equal(rowsForWidgets(row?.widgets.length ?? 0, columnsForWidth(1, 1440)), 3);
  assert.equal(rowsForWidgets(row?.widgets.length ?? 0, columnsForWidth(1, 390)), 3);
});

test("widgets move inside a row and onto the row above or below", () => {
  const layout = defaultLayout();
  const swapped = moveWidgetWithin(layout, "now", "soc", -1);
  assert.deepEqual(
    swapped.pages[0]?.rows[1]?.widgets.map((widget) => widget.id),
    ["soc", "depth", "starter"],
  );
  const up = moveWidgetToRow(swapped, "now", "starter", -1);
  assert.deepEqual(
    up.pages[0]?.rows[0]?.widgets.map((widget) => widget.id),
    ["position", "starter"],
  );
  assert.deepEqual(
    up.pages[0]?.rows[1]?.widgets.map((widget) => widget.id),
    ["soc", "depth"],
  );
  const down = moveWidgetToRow(up, "now", "starter", 1);
  assert.equal(down.pages[0]?.rows[1]?.widgets[0]?.id, "starter");
  assert.equal(moveWidgetToRow(layout, "now", "position", -1), layout);
});
