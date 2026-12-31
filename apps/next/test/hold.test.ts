import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { parseHTML } from "linkedom";
import { HOLD_MOVE_PX, HOLD_MS, watchHold } from "../src/hold.js";

function open(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { document, window } = parseHTML('<html><body><div id="map"><b id="mark"></b></div><i id="ring" hidden></i></body></html>') as unknown as { document: Document; window: Window };
  const [map, ring] = [document.getElementById("map")!, document.getElementById("ring")!];
  map.getBoundingClientRect = () => ({ left: 10, top: 20 }) as DOMRect;
  // A picture is drawn when the test says so.
  const frames = new Map<number, () => void>();
  let frame = 0;
  Object.assign(window, { requestAnimationFrame: (draw: () => void) => (frames.set(++frame, draw), frame), cancelAnimationFrame: (id: number) => frames.delete(id) });
  const draw = () => { for (let n = 0; n < 3; n += 1) for (const [id, call] of [...frames]) { frames.delete(id); call(); } };
  const placed: [number, number][] = [];
  const hold = watchHold(map, ring, (x, y) => placed.push([x, y]), (target) => target.id !== "mark");
  const send = (target: EventTarget, type: string, more: object = {}) => {
    const event = document.createEvent("Event");
    event.initEvent(type, true, true);
    target.dispatchEvent(Object.assign(event, { pointerId: 1, button: 0, pointerType: "mouse", clientX: 60, clientY: 70, ...more }));
    return event;
  };
  return { map, ring, placed, hold, document, window, send, late: (ms: number) => t.mock.timers.tick(ms), draw, pass: (ms: number) => { t.mock.timers.tick(ms); draw(); } };
}

test("a hold counts once, where it began, when the ring is full", (t) => {
  const { map, ring, placed, hold, window, send, pass } = open(t);
  send(map, "pointerdown");
  assert.deepEqual([ring.hidden, ring.style.getPropertyValue("left"), ring.style.getPropertyValue("top")], [false, "50px", "50px"]);
  send(window, "pointermove", { clientX: 60 + HOLD_MOVE_PX - 1 });
  pass(HOLD_MS - 1);
  assert.deepEqual(placed, []);
  pass(1);
  assert.deepEqual([placed, ring.hidden], [[[60, 70]], true]);
  assert.equal(send(map, "contextmenu").defaultPrevented, true);
  pass(5 * HOLD_MS);
  assert.equal(placed.length, 1, "holding on adds nothing");
  send(window, "pointerup");
  assert.deepEqual([hold.spent(), hold.spent()], [true, false], "the click after it is not a tap");
  send(map, "pointerdown");
  pass(HOLD_MS);
  assert.equal(placed.length, 2);
});

test("letting go, moving, a second finger and lost attention end it", (t) => {
  const { map, ring, placed, hold, document, window, send, pass } = open(t);
  for (const [name, stop] of [
    ["early release", () => send(window, "pointerup")],
    ["movement", () => send(window, "pointermove", { clientY: 70 + HOLD_MOVE_PX + 1 })],
    ["cancel", () => send(window, "pointercancel")],
    ["wheel", () => send(window, "wheel")],
    ["blur", () => send(window, "blur")],
    ["hidden", () => send(document, "visibilitychange")],
    ["the page", () => hold.cancel()],
  ] as const) {
    send(map, "pointerdown");
    pass(HOLD_MS - 50);
    stop();
    assert.equal(ring.hidden, true, name);
    pass(2 * HOLD_MS);
    assert.deepEqual([placed, hold.spent()], [[], false], name);
    send(window, "pointerup");
  }
  send(map, "pointerdown");
  send(map, "pointerdown", { pointerId: 2 });
  send(window, "pointerup", { pointerId: 2 });
  pass(2 * HOLD_MS);
  assert.deepEqual(placed, [], "nor does the first finger go on alone");
  send(window, "pointerup");
  send(map, "pointerdown", { button: 2 });
  send(window, "pointerup");
  send(document.getElementById("mark")!, "pointerdown");
  pass(2 * HOLD_MS);
  assert.deepEqual(placed, [], "nor another button, nor a point that is there already");
  assert.equal(send(map, "contextmenu").defaultPrevented, false, "a right click is the browser's");
});

test("a button that loses the focus to the map does not end it", (t) => {
  const { map, ring, placed, document, send, pass } = open(t);
  send(map, "pointerdown");
  const blur = document.createEvent("Event");
  blur.initEvent("blur", false, false);
  document.getElementById("mark")!.dispatchEvent(blur);
  assert.equal(ring.hidden, false);
  pass(HOLD_MS);
  assert.equal(placed.length, 1);
});

test("a movement that a busy computer tells late still ends it", (t) => {
  const { map, placed, window, send, late, draw } = open(t);
  send(map, "pointerdown");
  late(HOLD_MS + 400);
  send(window, "pointermove", { clientX: 60 + 4 * HOLD_MOVE_PX });
  draw();
  assert.deepEqual(placed, []);
  send(window, "pointerup");
  send(map, "pointerdown");
  late(HOLD_MS);
  draw();
  assert.equal(placed.length, 1);
});
