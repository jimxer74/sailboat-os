import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { COMPONENTS, DEFAULT, move, parseLayouts, put, repair, type Arrangement, type ComponentId, type Direction } from "../src/layout.js";
import type { Command } from "../src/link.js";
import { mount } from "../src/view.js";
import { supplied, SUPPLIED } from "./helpers.js";

const ALL = new Set(COMPONENTS);
const text = (arrangement: Arrangement | null) => arrangement && arrangement.map((ids) => ids.join(" ")).join(" | ");

test("anything saved still gives every part exactly once", () => {
  for (const saved of [null, 3, "x", {}, [], [[]], [null, null], [["gone"], ["gone"]], [[{}], 4]]) assert.equal(text(repair(saved)), text(DEFAULT), JSON.stringify(saved));
  assert.equal(text(repair([["water", "water", "gone"], ["weather", "water", "energy", "anchor-alarm"]])), "water fuel | weather energy anchor-alarm");
  assert.equal(text(repair([[], [...COMPONENTS]])), text(DEFAULT), "one column is always the first");
});

test("a part that a saved layout does not know goes after the one it follows by default", () => {
  assert.equal(text(repair([["energy", "weather"], ["anchor-alarm"]])), "energy water fuel weather | anchor-alarm");
  assert.equal(text(repair([["water"], ["energy", "anchor-alarm"]])), "weather water fuel | energy anchor-alarm");
});

test("each context has its own layout, and damaged storage gives the defaults", () => {
  for (const raw of [null, "", "{", "null", "[]", "7", '{"at-anchor":"x","elsewhere":[["water"],[]]}']) assert.deepEqual(parseLayouts(raw), {}, String(raw));
  const saved = parseLayouts('{"at-anchor":[["energy"],["water","anchor-alarm","weather"]],"moored":[["fuel"],[]],"departure":[["water","weather","anchor-alarm","energy"],[]]}');
  assert.equal(text(saved["at-anchor"]!), "energy | water fuel anchor-alarm weather");
  assert.equal(text(saved.departure!), "water fuel weather anchor-alarm energy | ");
  assert.deepEqual([saved.underway, saved.moored], [undefined, undefined], "a marina shares the layout of Stay");
});

test("on a wide screen a part moves within its column or across", () => {
  const at: Arrangement = [["weather", "anchor-alarm"], ["energy", "water"]];
  const go = (id: ComponentId, direction: Direction, from = at) => text(move(from, id, direction, ALL, true));
  assert.equal(go("anchor-alarm", "up"), "anchor-alarm weather | energy water");
  assert.equal(go("weather", "down"), "anchor-alarm weather | energy water");
  assert.equal(go("water", "left"), "weather water anchor-alarm | energy");
  assert.equal(go("weather", "right"), "anchor-alarm | weather energy water");
  for (const [id, direction] of [["weather", "up"], ["weather", "left"], ["anchor-alarm", "down"], ["energy", "up"], ["water", "right"], ["water", "down"]] as const) assert.equal(go(id, direction), null, `${id} ${direction}`);
  assert.equal(go("weather", "right", [["weather"], ["anchor-alarm", "energy", "water"]]), "weather anchor-alarm energy water | ", "an emptied column closes");
});

test("on a narrow screen up and down run through both columns", () => {
  const at: Arrangement = [["weather", "anchor-alarm"], ["energy", "water"]];
  const go = (id: ComponentId, direction: Direction, from = at) => text(move(from, id, direction, ALL, false));
  assert.equal(go("energy", "up"), "weather anchor-alarm energy | water");
  assert.equal(go("anchor-alarm", "down"), "weather | anchor-alarm energy water");
  assert.equal(go("water", "down"), null);
  assert.equal(go("water", "right"), null);
  assert.equal(go("fuel", "down", DEFAULT), null, "no second column is made where none is seen");
});

test("parts that are not shown are stepped over and stay in the layout", () => {
  const shown = new Set<ComponentId>(["weather", "water"]);
  assert.equal(text(move(DEFAULT, "water", "up", shown, false)), "water weather anchor-alarm energy fuel | ");
  assert.equal(move(DEFAULT, "weather", "up", shown, false), null);
  assert.equal(move(DEFAULT, "energy", "up", shown, false), null);
  assert.equal(text(put(DEFAULT, "energy", 1, null)), "weather anchor-alarm water fuel | energy");
  assert.equal(put(DEFAULT, "energy", 0, "energy"), DEFAULT);
});

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

/** The app with working storage, on a wide or narrow screen. */
function withApp(use: (app: { open: () => App; kept: Map<string, string> }) => void, wide = false): void {
  const kept = new Map<string, string>();
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) }, configurable: true });
  try {
    use({ kept, open: () => openApp(wide) });
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}
type App = ReturnType<typeof openApp>;
function openApp(wide: boolean) {
  const { document, window } = parseHTML(page) as unknown as { document: Document; window: Window };
  Object.defineProperty(document.defaultView ?? window, "matchMedia", { value: () => ({ matches: wide, addEventListener() {} }), configurable: true });
  let send = (_: Command) => {};
  mount(document, SUPPLIED.map(supplied), { send() {}, listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const press = (element: Element) => {
    const event = document.createEvent("Event");
    event.initEvent("click", true, true);
    element.dispatchEvent(event);
  };
  return {
    document,
    get,
    send: (command: Command) => send(command),
    click: (id: string) => press(get(id)),
    go: (id: ComponentId, direction: Direction) => press(document.querySelector(`[data-component="${id}"] [data-move="${direction}"]`)!),
    order: () => ["column-1", "column-2"].map((id) => [...get(id).children].map((part) => (part as HTMLElement).dataset.component).join(" ")).join(" | "),
  };
}

test("the page starts with the recommended order and nothing to move it by", () => {
  withApp(({ open, kept }) => {
    const app = open();
    assert.equal(app.order(), "weather anchor-alarm energy water fuel | ");
    assert.equal(app.get("arrange-bar").hidden, true);
    assert.ok([...app.document.querySelectorAll<HTMLElement>(".strip")].every((strip) => strip.hidden));
    assert.equal(kept.has("sailboat-next-layout"), false);
  });
});

test("an arrangement is remembered for its context, and the default can be restored", () => {
  withApp(({ open, kept }) => {
    const app = open();
    app.click("arrange");
    app.go("water", "up");
    app.go("water", "up");
    assert.equal(app.order(), "weather water anchor-alarm energy fuel | ");
    assert.equal(app.get("arrange-said").textContent, "Fresh water, 2 of 5");
    app.click("hold-moored");
    assert.equal(app.order(), "weather water anchor-alarm energy fuel | ", "a marina is the same page");
    app.click("context-button-underway");
    assert.equal(app.order(), "weather anchor-alarm energy water fuel | ", "underway starts with its own default");
    app.click("arrange");
    app.go("anchor-alarm", "up");
    assert.equal(app.order(), "anchor-alarm weather energy water fuel | ");
    app.click("context-button-stay");
    assert.equal(app.order(), "weather water anchor-alarm energy fuel | ");
    app.click("anchor-power");
    app.click("context-button-underway");
    assert.deepEqual([app.get("arrange").hidden, app.get("arrange-bar").hidden], [true, true], "one part cannot be arranged");
    assert.equal(app.order(), "anchor-alarm weather energy water fuel | ");
    app.click("context-button-stay");
    const again = open();
    assert.equal(again.order(), "weather water anchor-alarm energy fuel | ");
    again.click("arrange");
    again.click("arrange-reset");
    assert.equal(again.order(), "weather anchor-alarm energy water fuel | ");
    assert.equal(kept.get("sailboat-next-layout"), '{"underway":[["anchor-alarm","weather","energy","water","fuel"],[]]}', "only this context is restored");
  });
});

test("moving a part keeps the same element, what is open in it, and every setting", () => {
  withApp(({ open }) => {
    const app = open();
    app.send({ kind: "scenario", index: 1 });
    for (let n = 0; n < 6; n += 1) app.send({ kind: "step" });
    app.click("anchor-toggle");
    app.click("radius-less");
    app.click("anchor-pause");
    app.click("water-toggle");
    app.click("water-more");
    app.click("energy-charge");
    const anchor = app.get("anchor");
    const state = () => ["headline", "details", "limits", "readings", "radius", "anchor-status", "water-rate", "water-status", "water-summary", "energy-charge", "energy-status"].map((id) => app.get(id).textContent).join("|");
    const before = state();
    assert.match(before, /Paused/);
    app.click("arrange");
    app.go("anchor-alarm", "right");
    app.go("water", "right");
    app.go("water", "up");
    assert.equal(app.order(), "weather energy fuel | water anchor-alarm");
    assert.equal(app.get("anchor"), anchor);
    assert.deepEqual([app.get("anchor-panel").hidden, app.get("water-panel").hidden], [false, false]);
    assert.equal(state(), before);
    app.send({ kind: "step" });
    app.click("arrange-reset");
    app.click("arrange-done");
    assert.match(app.get("anchor-status").textContent!, /Paused/, "restoring the layout does not touch the alarm");
  }, true);
});

test("time, warnings and alerts never move anything, and the message stays above the parts", () => {
  withApp(({ open }) => {
    const app = open();
    app.click("arrange");
    app.go("anchor-alarm", "down");
    app.go("anchor-alarm", "down");
    app.click("arrange-done");
    const order = app.order();
    app.send({ kind: "scenario", index: 1 });
    const levels = new Set<string>();
    for (let n = 0; n < 34; n += 1) {
      app.send({ kind: "step" });
      levels.add(app.get("outlook").dataset.level!);
      assert.equal(app.order(), order);
    }
    assert.deepEqual([...levels].sort(), ["alert", "warning"]);
    const parts = [...app.get("front").children].map((part) => part.id || part.className);
    assert.deepEqual(parts, ["situation", "outlook", "departure", "suggestion", "columns", "unknowns", "arrange-bar"]);
    assert.equal(app.document.querySelector("#columns #outlook, #columns #unknowns"), null);
  });
});

test("a column whose parts are all hidden takes no room", () => {
  withApp(({ open }) => {
    const app = open();
    app.click("hold-moored");
    app.click("anchor-power");
    app.click("arrange");
    for (const id of ["weather", "energy", "water", "fuel"] as const) app.go(id, "right");
    app.click("arrange-done");
    assert.equal(app.order(), "anchor-alarm | fuel water energy weather");
    assert.deepEqual([app.get("anchor").hidden, app.get("column-1").hidden, app.get("column-2").hidden, app.get("columns").dataset.split], [true, true, false, "false"]);
  }, true);
});
