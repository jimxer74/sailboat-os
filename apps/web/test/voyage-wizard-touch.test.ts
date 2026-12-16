import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { HOLD_MS, HOLD_RING_DELAY_MS } from "../src/voyage-wizard-map.ts";
import { renderVoyageWizard } from "../src/voyage-wizard-view.ts";

class FakeTimers {
  now = 0; next = 1; pending = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = this.next++; this.pending.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: unknown) => { this.pending.delete(id as number); };
  advance(ms: number) {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.pending.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.now = due[1].at; this.pending.delete(due[0]); due[1].fn();
    }
    this.now = end;
  }
}

function setup() {
  const { document, Event } = parseHTML("<html></html>");
  const timers = new FakeTimers();
  const view = renderVoyageWizard(document, { timers, vibrate: () => {}, reducedMotion: () => false, loadLand: async () => [] });
  document.body.append(view);
  const svg = view.querySelector("svg")!;
  const pointer = (type: string, id: number, x: number, y: number, extra: object = {}) =>
    svg.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId: id, clientX: x, clientY: y, button: 0, pointerType: "touch", ...extra }));
  const pan = () => svg.querySelector(".wz-pan")!.getAttribute("transform") ?? "";
  const zoomed = () => /scale\(/.test(pan());
  return { document, Event, view, timers, svg, pointer, pan, zoomed, points: () => view.list.points, indicator: () => view.querySelector(".wz-hold") };
}

const drag = (ui: ReturnType<typeof setup>, id: number, from: [number, number], to: [number, number], steps = 4, end: "pointerup" | "none" | "pointercancel" = "pointerup") => {
  ui.pointer("pointerdown", id, ...from);
  for (let i = 1; i <= steps; i++) ui.pointer("pointermove", id, from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
  if (end !== "none") ui.pointer(end, id, ...to);
};

test("a one-finger drag pans and never changes the scale", () => {
  const ui = setup();
  const span = ui.view.map.view.span;
  drag(ui, 2, [200, 300], [200, 200]);
  assert.equal(ui.zoomed(), false);
  assert.equal(ui.view.map.view.span, span);
  assert.notEqual(ui.view.map.view.mid.latitude, 39.35);
  assert.equal(ui.points().length, 0);
});

test("a pointer whose end was never delivered does not turn the next one-finger drag into a pinch", () => {
  const ui = setup();
  // The finger lifts, but the browser never delivers pointerup or pointercancel for it (for example the page lost it).
  ui.pointer("pointerdown", 2, 200, 300, { isPrimary: true });
  ui.pointer("pointermove", 2, 205, 280, { isPrimary: true });
  ui.pointer("pointermove", 2, 210, 260, { isPrimary: true });
  const span = ui.view.map.view.span;
  const mid = { ...ui.view.map.view.mid };
  ui.pointer("pointerdown", 3, 150, 300, { isPrimary: true });
  ui.pointer("pointermove", 3, 150, 270, { isPrimary: true });
  assert.equal(ui.zoomed(), false, "the drag must not scale the map: " + ui.pan());
  ui.pointer("pointermove", 3, 150, 220, { isPrimary: true });
  assert.equal(ui.zoomed(), false, "the drag must not scale the map: " + ui.pan());
  ui.pointer("pointerup", 3, 150, 220, { isPrimary: true });
  assert.equal(ui.view.map.view.span, span, "span unchanged");
  assert.notDeepEqual(ui.view.map.view.mid, mid, "the drag pans");
});

test("after a lost pointer a new press and hold still adds a point", () => {
  const ui = setup();
  ui.pointer("pointerdown", 2, 200, 300, { isPrimary: true });
  ui.pointer("pointermove", 2, 210, 260, { isPrimary: true });
  ui.pointer("pointerdown", 4, 180, 250, { isPrimary: true });
  ui.timers.advance(HOLD_RING_DELAY_MS);
  assert.ok(ui.indicator(), "the ring shows for the new press");
  ui.timers.advance(HOLD_MS - HOLD_RING_DELAY_MS);
  assert.equal(ui.points().length, 1);
  ui.pointer("pointerup", 4, 180, 250);
});

test("pointercancel mid-gesture followed by a one-finger pan pans without zoom", () => {
  const ui = setup();
  ui.pointer("pointerdown", 2, 200, 300);
  ui.pointer("pointermove", 2, 200, 280);
  ui.pointer("pointercancel", 2, 200, 280);
  const span = ui.view.map.view.span;
  drag(ui, 3, [180, 300], [180, 200]);
  assert.equal(ui.zoomed(), false);
  assert.equal(ui.view.map.view.span, span);
  assert.equal(ui.points().length, 0);
});

test("a pan after a finished pinch pans without zoom, and a hold after that pan adds a point", () => {
  const ui = setup();
  ui.pointer("pointerdown", 2, 150, 300);
  ui.pointer("pointerdown", 3, 250, 300, { isPrimary: false });
  ui.pointer("pointermove", 3, 300, 300, { isPrimary: false });
  ui.pointer("pointerup", 3, 300, 300, { isPrimary: false });
  ui.pointer("pointerup", 2, 150, 300);
  const span = ui.view.map.view.span;
  assert.ok(span < 1.4, "pinch apart zoomed in");
  const mid = { ...ui.view.map.view.mid };
  drag(ui, 4, [200, 300], [200, 200]);
  assert.equal(ui.zoomed(), false);
  assert.equal(ui.view.map.view.span, span, "pan keeps the zoom level");
  assert.notDeepEqual(ui.view.map.view.mid, mid);
  ui.pointer("pointerdown", 5, 220, 260);
  ui.timers.advance(HOLD_MS - 50);
  ui.pointer("pointermove", 5, 223, 262);
  ui.timers.advance(50);
  assert.equal(ui.points().length, 1);
  ui.pointer("pointerup", 5, 223, 262);
});

test("lostpointercapture while the finger is still down does not end the hold", () => {
  const ui = setup();
  ui.pointer("pointerdown", 2, 200, 300);
  ui.timers.advance(HOLD_RING_DELAY_MS + 160);
  ui.pointer("lostpointercapture", 2, 200, 300);
  assert.ok(ui.indicator(), "the ring stays");
  ui.timers.advance(HOLD_MS - HOLD_RING_DELAY_MS - 160);
  assert.equal(ui.points().length, 1);
  ui.pointer("pointerup", 2, 200, 300);
  // and the next drag pans without zoom
  const span = ui.view.map.view.span;
  drag(ui, 3, [150, 300], [150, 220]);
  assert.equal(ui.view.map.view.span, span);
});

test("a finger lifted outside the map still ends the gesture, so the next drag is not a pinch", () => {
  const ui = setup();
  const win = ui.document.defaultView!;
  ui.pointer("pointerdown", 2, 200, 300);
  ui.pointer("pointermove", 2, 200, 340);
  // The end is delivered to the window only, not to the svg.
  win.dispatchEvent(Object.assign(new ui.Event("pointerup", { bubbles: true }), { pointerId: 2, clientX: 200, clientY: 900, button: 0, pointerType: "touch" }));
  const span = ui.view.map.view.span;
  ui.pointer("pointerdown", 3, 150, 300);
  ui.pointer("pointermove", 3, 150, 250);
  assert.equal(ui.zoomed(), false, ui.pan());
  ui.pointer("pointerup", 3, 150, 250);
  assert.equal(ui.view.map.view.span, span);
});

test("lifting one finger of a pinch lets the other finger pan, and lifting it ends the gesture cleanly", () => {
  const ui = setup();
  ui.pointer("pointerdown", 2, 150, 300);
  ui.pointer("pointerdown", 3, 250, 300, { isPrimary: false });
  ui.pointer("pointermove", 3, 300, 300, { isPrimary: false });
  ui.pointer("pointerup", 3, 300, 300, { isPrimary: false });
  const span = ui.view.map.view.span;
  const mid = { ...ui.view.map.view.mid };
  ui.pointer("pointermove", 2, 150, 240);
  ui.pointer("pointermove", 2, 150, 200);
  assert.equal(ui.zoomed(), false);
  ui.pointer("pointerup", 2, 150, 200);
  assert.equal(ui.view.map.view.span, span);
  assert.notDeepEqual(ui.view.map.view.mid, mid, "the remaining finger pans the map");
  drag(ui, 4, [200, 300], [240, 300]);
  assert.equal(ui.view.map.view.span, span);
  assert.equal(ui.points().length, 0);
});


