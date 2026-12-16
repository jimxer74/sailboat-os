import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import {
  LAND_RELOAD_MS, clampMapMid, landPathD, projector, wizardMap,
} from "../src/voyage-wizard-map.ts";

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

test("projector keeps a floor on cos so longitude never explodes", () => {
  const pr = projector({ mid: { latitude: 89, longitude: 0 }, span: 1, w: 800, h: 600 });
  assert.ok(pr.cos >= 0.2);
  const p = pr.inverse(800, 300);
  assert.ok(Number.isFinite(p.longitude));
  assert.ok(Math.abs(p.longitude) < 50);
});

test("clampMapMid caps latitude", () => {
  assert.equal(clampMapMid({ latitude: 95, longitude: 20 }).latitude, 80);
  assert.equal(clampMapMid({ latitude: -95, longitude: 20 }).latitude, -80);
});

test("landPathD collapses sub-pixel samples", () => {
  const pr = projector({ mid: { latitude: 39, longitude: 20 }, span: 1, w: 400, h: 300 });
  const dense: [number, number][] = Array.from({ length: 40 }, (_, i) => [20 + i * 0.00001, 39]);
  const d = landPathD([dense], pr);
  const points = d.match(/[\d.-]+,[\d.-]+/g) ?? [];
  assert.ok(points.length < 10, "dense ring should simplify: " + points.length);
});

test("async land reload during a pan keeps the visual drag offset", async () => {
  const { document, Event } = parseHTML("<html></html>");
  const timers = new FakeTimers();
  let resolveLand!: (rings: [number, number][][]) => void;
  const landPromise = new Promise<[number, number][][]>(resolve => { resolveLand = resolve; });
  let loads = 0;
  const map = wizardMap(
    document,
    { points: () => [], route: () => undefined, conflict: () => undefined },
    { add() {}, remove() {}, announce() {} },
    {
      timers,
      holdMs: 900,
      reducedMotion: () => false,
      loadLand: async () => {
        loads++;
        if (loads === 1) return [];
        return landPromise;
      },
    },
  );
  document.body.append(map.element);
  const svg = map.svg;
  const pan = () => svg.querySelector(".wz-pan")!.getAttribute("transform") ?? "";
  const pointer = (type: string, x: number, y: number) =>
    svg.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      pointerId: 1, clientX: x, clientY: y, button: 0, pointerType: "mouse", isPrimary: true,
    }));

  // Initial land settles.
  await Promise.resolve();
  assert.equal(loads, 1);

  // First pan commits and schedules a land reload.
  pointer("pointerdown", 200, 300);
  pointer("pointermove", 200, 220);
  pointer("pointerup", 200, 220);
  timers.advance(LAND_RELOAD_MS);
  assert.equal(loads, 2);

  // Second pan starts while that reload is still in flight.
  pointer("pointerdown", 200, 300);
  pointer("pointermove", 260, 300);
  assert.match(pan(), /translate\(60/);

  // Land arrives mid-drag — must not clear the visual offset.
  resolveLand([[ [19.9, 39.3], [20.1, 39.3], [20.1, 39.5], [19.9, 39.5] ]]);
  await Promise.resolve();
  await Promise.resolve();
  assert.match(pan(), /translate\(60/, "land reload must not wipe an in-progress pan");

  pointer("pointerup", 260, 300);
});
