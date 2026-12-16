import assert from "node:assert/strict";
import { test } from "node:test";
import { launcherItems, pageFromHash, VOYAGE_WIZARD_PAGE } from "../src/home.ts";
import { manageButtonVisible } from "../src/manage-panel.ts";
import { PointList, roleOf } from "../src/voyage-wizard-model.ts";

const p = (latitude: number, longitude: number) => ({ latitude, longitude });

test("roles follow the order of the points and update as points are added and removed", () => {
  const letters = (n: number) => Array.from({ length: n }, (_, i) => roleOf(i, n).letter).join("");
  assert.equal(letters(1), "D");
  assert.equal(letters(2), "DA");
  assert.equal(letters(3), "D1A");
  assert.equal(letters(5), "D123A");
  assert.deepEqual(roleOf(2, 4), { kind: "waypoint", letter: "2", label: "Waypoint 2" });
  assert.equal(roleOf(0, 3).label, "Departure");
  assert.equal(roleOf(2, 3).label, "Arrival");
});

test("every change is one undo step and clear can be undone", () => {
  const list = new PointList();
  let changes = 0;
  list.onChange(() => changes++);
  assert.equal(list.canUndo, false);
  list.add(p(1, 2)); list.add(p(3, 4)); list.add(p(5, 6));
  list.removeAt(1);
  assert.deepEqual(list.points.map(x => x.latitude), [1, 5]);
  list.replace(1, p(7, 8));
  assert.equal(list.points[1].latitude, 7);
  list.clear();
  assert.equal(list.points.length, 0);
  list.clear();
  assert.equal(changes, 6, "clearing nothing is not a change");
  assert.ok(list.undo());
  assert.deepEqual(list.points.map(x => x.latitude), [1, 7]);
  assert.ok(list.undo());
  assert.deepEqual(list.points.map(x => x.latitude), [1, 5]);
  assert.ok(list.undo() && list.undo() && list.undo() && list.undo());
  assert.equal(list.points.length, 0);
  assert.equal(list.undo(), false);
});

test("the wizard has its own hash route and leaves the demo and launcher list alone", () => {
  assert.equal(VOYAGE_WIZARD_PAGE, "voyage/new");
  assert.equal(pageFromHash("#voyage/new", ["now"]), "voyage/new");
  assert.equal(pageFromHash("#voyage/demo", ["now"]), "voyage/demo");
  assert.equal(pageFromHash("#voyage/maplibre", ["now"]), "voyage/maplibre");
  assert.ok(!launcherItems([]).some(item => item.id === VOYAGE_WIZARD_PAGE), "shared launcher list is unchanged");
  assert.equal(manageButtonVisible(VOYAGE_WIZARD_PAGE), false);
});
