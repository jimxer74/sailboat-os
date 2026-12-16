import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { HOLD_MS, HOLD_RING_DELAY_MS, MOVE_TOLERANCE } from "../src/voyage-wizard-map.ts";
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

function setup(options: { reduced?: boolean } = {}) {
  const { document, Event } = parseHTML("<html></html>");
  const timers = new FakeTimers();
  const buzz: number[] = [];
  const view = renderVoyageWizard(document, { timers, vibrate: ms => buzz.push(ms), reducedMotion: () => !!options.reduced, loadLand: async () => [] });
  document.body.append(view);
  const svg = view.querySelector("svg")!;
  const pointer = (type: string, id: number, x: number, y: number, extra: object = {}) =>
    svg.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId: id, clientX: x, clientY: y, button: 0, pointerType: "touch", ...extra }));
  return { document, Event, view, timers, buzz, svg, pointer, points: () => view.list.points, live: () => view.querySelector(".wz-live")!.textContent,
    indicator: () => view.querySelector(".wz-hold"), markers: () => Array.from(view.querySelectorAll(".wz-marker"), m => m.textContent!.replace(/Departure|Arrival|Waypoint \d/, "")) };
}

test("a completed hold adds a point where it was pressed, with an indicator that disappears and a light buzz", () => {
  const ui = setup();
  assert.equal(HOLD_MS, 900);
  ui.pointer("pointerdown", 1, 300, 200);
  assert.equal(ui.indicator(), null, "ring is deferred so pans do not flash it");
  ui.timers.advance(HOLD_RING_DELAY_MS);
  assert.ok(ui.indicator(), "the dotted ring appears after a short delay");
  assert.equal(ui.indicator()!.querySelectorAll(".wz-dot").length, 16);
  assert.match(ui.indicator()!.getAttribute("transform")!, /translate\(300\.0 200\.0\)/);
  ui.timers.advance(HOLD_MS - HOLD_RING_DELAY_MS - 1);
  assert.equal(ui.points().length, 0);
  assert.ok(ui.indicator());
  ui.timers.advance(1);
  assert.equal(ui.points().length, 1);
  assert.equal(ui.indicator(), null);
  assert.deepEqual(ui.buzz, [15]);
  const expected = ui.view.map.toPoint(300, 200);
  assert.ok(Math.abs(ui.points()[0].latitude - expected.latitude) < 1e-9 && Math.abs(ui.points()[0].longitude - expected.longitude) < 1e-9);
  assert.match(ui.live()!, /Departure added/);
  // The finger is still down: releasing it must not add or pan anything.
  ui.pointer("pointerup", 1, 300, 200);
  assert.equal(ui.points().length, 1);
  assert.equal(ui.view.map.view.mid.latitude, 39.35);
});

test("an early release cancels the hold and adds nothing", () => {
  const ui = setup();
  ui.pointer("pointerdown", 1, 100, 100);
  ui.timers.advance(HOLD_MS - 100);
  ui.pointer("pointerup", 1, 100, 100);
  assert.equal(ui.indicator(), null);
  assert.equal(ui.timers.pending.size, 0, "the timer was cleared");
  ui.timers.advance(5000);
  assert.equal(ui.points().length, 0);
  assert.deepEqual(ui.buzz, []);
});

test("movement beyond the tolerance is a pan and cancels, a small wobble does not", () => {
  const ui = setup();
  assert.equal(MOVE_TOLERANCE, 10);
  ui.pointer("pointerdown", 1, 100, 100);
  ui.timers.advance(400);
  ui.pointer("pointermove", 1, 106, 108);
  assert.ok(ui.indicator(), "10 px or less is still a hold");
  ui.timers.advance(HOLD_MS);
  assert.equal(ui.points().length, 1);
  assert.deepEqual([ui.points()[0].latitude, ui.points()[0].longitude], [ui.view.map.toPoint(100, 100).latitude, ui.view.map.toPoint(100, 100).longitude], "placed where it was pressed");
  ui.pointer("pointerup", 1, 106, 108);

  const pan = setup();
  const before = pan.view.map.view.mid;
  pan.pointer("pointerdown", 1, 100, 100);
  pan.timers.advance(300);
  pan.pointer("pointermove", 1, 100, 112);
  assert.equal(pan.indicator(), null);
  assert.equal(pan.timers.pending.size, 0);
  assert.match(pan.svg.querySelector(".wz-pan")!.getAttribute("transform")!, /translate\(0\.0 12\.0\)/);
  pan.timers.advance(HOLD_MS * 2);
  assert.equal(pan.points().length, 0);
  pan.pointer("pointerup", 1, 100, 112);
  assert.ok(pan.view.map.view.mid.latitude > before.latitude, "dragging down moves the view north");
  assert.equal(pan.points().length, 0);
});

test("a second finger cancels the hold, and mouse buttons other than the primary are ignored", () => {
  const ui = setup();
  ui.pointer("pointerdown", 1, 100, 100);
  ui.timers.advance(500);
  ui.pointer("pointerdown", 2, 200, 100);
  assert.equal(ui.indicator(), null);
  assert.equal(ui.timers.pending.size, 0);
  ui.timers.advance(HOLD_MS * 2);
  assert.equal(ui.points().length, 0);
  const before = ui.view.map.view.span;
  ui.pointer("pointermove", 2, 300, 100);
  ui.pointer("pointerup", 2, 300, 100);
  ui.pointer("pointerup", 1, 100, 100);
  assert.ok(ui.view.map.view.span < before, "pinching apart zooms in");
  assert.equal(ui.points().length, 0);
  ui.pointer("pointerdown", 3, 50, 50, { pointerType: "mouse", button: 2 });
  assert.equal(ui.indicator(), null);
  ui.pointer("pointerdown", 4, 50, 50, { pointerType: "mouse", button: 0 });
  ui.timers.advance(HOLD_MS);
  assert.equal(ui.points().length, 1, "a primary mouse press works the same way");
  ui.pointer("pointerup", 4, 50, 50, { pointerType: "mouse" });
});

test("pen input works, the context menu and text selection are suppressed", () => {
  const ui = setup();
  ui.pointer("pointerdown", 1, 400, 300, { pointerType: "pen" });
  ui.timers.advance(HOLD_MS);
  assert.equal(ui.points().length, 1);
  for (const type of ["contextmenu", "selectstart", "dragstart"]) {
    const event = new ui.Event(type, { bubbles: true, cancelable: true });
    ui.svg.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true, type);
  }
});

test("reduced motion fills the ring in four steps instead of animating it", () => {
  const ui = setup({ reduced: true });
  ui.pointer("pointerdown", 1, 100, 100);
  ui.timers.advance(HOLD_RING_DELAY_MS);
  assert.equal(ui.indicator()!.getAttribute("data-stage"), "0");
  ui.timers.advance(HOLD_MS / 4 + 1);
  assert.equal(ui.indicator()!.getAttribute("data-stage"), "1");
  ui.timers.advance(HOLD_MS / 4);
  assert.equal(ui.indicator()!.getAttribute("data-stage"), "2");
  ui.timers.advance(HOLD_MS / 4);
  assert.equal(ui.indicator()!.getAttribute("data-stage"), "3");
  ui.timers.advance(HOLD_MS);
  assert.equal(ui.points().length, 1);
  assert.equal(ui.timers.pending.size, 0);
});

test("keyboard: arrows move a crosshair, Enter adds a point and the change is announced", () => {
  const ui = setup();
  const frame = ui.view.querySelector<HTMLElement>(".wz-map")!;
  const key = (value: string, extra: object = {}) => frame.dispatchEvent(Object.assign(new ui.Event("keydown", { bubbles: true, cancelable: true }), { key: value, ...extra }));
  assert.match(frame.getAttribute("aria-label")!, /Enter to add a point/);
  assert.equal(frame.getAttribute("role"), "group");
  key("ArrowRight"); key("ArrowRight"); key("ArrowDown");
  assert.deepEqual(ui.view.map.crosshair, { x: 400 + 48, y: 300 + 24 });
  assert.ok(ui.view.querySelector(".wz-cross"), "the crosshair is shown while the keyboard is used");
  key("Enter");
  assert.equal(ui.points().length, 1);
  assert.match(ui.live()!, /Departure added/);
  const first = ui.points()[0];
  assert.ok(Math.abs(first.latitude - ui.view.map.toPoint(448, 324).latitude) < 1e-9);
  key("ArrowUp", { shiftKey: true });
  key(" ");
  assert.equal(ui.points().length, 2);
  assert.match(ui.live()!, /Arrival added/);
  assert.notDeepEqual(ui.points()[0], ui.points()[1]);
  // At the edge the map pans instead of the crosshair leaving the screen.
  const mid = ui.view.map.view.mid.longitude;
  for (let i = 0; i < 20; i++) key("ArrowRight", { shiftKey: true });
  assert.ok(ui.view.map.crosshair!.x <= 800 - 24);
  assert.ok(ui.view.map.view.mid.longitude > mid);
  const span = ui.view.map.view.span;
  key("+");
  assert.ok(ui.view.map.view.span < span);
  key("-");
  assert.ok(Math.abs(ui.view.map.view.span - span) < 1e-9);
});
