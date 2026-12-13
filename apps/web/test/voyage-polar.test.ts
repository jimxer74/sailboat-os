import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { polarSpeed } from "../src/voyage-polar.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 40, windLimit: 30, waveLimit: 2 };
const conditions = { wind: 12, windFrom: 230, wave: .5, waveFrom: 140, period: 7 };

test("example polar interpolates both axes and distinguishes no-go from missing coverage", () => {
  assert.equal(polarSpeed(4, 45), 1.5);
  assert.equal(polarSpeed(25, 180), 5.8);
  assert.ok(Math.abs(polarSpeed(10, 75)! - (4 + 5.2 + 4.6 + 5.8) / 4) < 1e-10);
  assert.equal(polarSpeed(3.9, 90), 0);
  assert.equal(polarSpeed(12, 44.9), 0);
  assert.equal(polarSpeed(26, 90), null);
  assert.equal(polarSpeed(NaN, 90), null);
  assert.equal(polarSpeed(10, 181), null);
});

test("sailing speed changes ETA and ignores the motor speed setting", () => {
  const search = (wind: number, speed: number) => planTrip({ ...trip, speed }, 0,
    () => ({ ...conditions, wind }), "sail").preferred!;
  const fast = search(12, 5);
  assert.ok(fast.arrival < search(8, 5).arrival);
  assert.equal(fast.arrival, search(12, 9).arrival);
  assert.equal(fast.motorHours, 0);
  assert.ok(fast.legs.every(l => l.speed > 0 && l.speed <= 6.6));
  assert.ok(Math.abs(fast.legs.reduce((n, l) => n + (l.end - l.start) * l.speed, 0) - fast.miles) < 1e-8);
});

test("light air and upwind starts block sailing, motor fallback still respects limits and coverage", () => {
  for (const change of [{ wind: 2 }, { windFrom: 320 }]) {
    const field = () => ({ ...conditions, ...change });
    const sail = planTrip(trip, 120, field, "sail");
    assert.equal(sail.options.length, 0);
    assert.ok(sail.polarBlocked);
    const motor = planTrip(trip, 120, field, "fallback").preferred!;
    assert.ok(Math.abs(motor.motorHours - motor.miles / trip.speed) < 1e-8);
  }
  for (const sample of [null, { ...conditions, wind: 26 }, { ...conditions, wind: 1, wave: 3 }])
    assert.equal(planTrip(trip, 120, () => sample, "fallback").options.length, 0);
  assert.equal(planTrip({ ...trip, windLimit: 10 }, 120, () => conditions, "fallback").options.length, 0);
});

test("quarter-leg steps use elapsed time and reject missing weather and late arrivals", () => {
  const field = (_r: number, _l: number, t: number) => ({ ...conditions, wind: t < 8 ? 2 : 12 });
  const mixed = planTrip(trip, 0, field, "fallback").preferred!;
  assert.ok(mixed.motorHours >= 2 && mixed.motorHours < 2.5);
  assert.ok(mixed.legs.at(-1)!.motorHours === 0);
  assert.equal(planTrip({ ...trip, arriveBy: mixed.arrival - .01 }, 0, field, "fallback").options.length, 0);
  const gap = planTrip(trip, 0, (r, l, t) => r === .25 ? null : field(r, l, t), "fallback");
  assert.ok(gap.coverageGap);
  assert.equal(gap.options.length, 0);
});

test("speed model controls recalculate locally and restore the fixed-speed example", () => {
  const { document } = parseHTML("<html></html>");
  const view = plannerView(document);
  const pick = (name: string) => view.querySelector<HTMLButtonElement>(`[data-model="${name}"]`)!.click();
  const speed = view.querySelector<HTMLInputElement>('[name="planner-speed"]')!;
  const results = view.querySelector(".planner-results")!;
  const original = results.textContent;
  pick("sail");
  assert.ok(speed.disabled);
  assert.match(results.textContent!, /True wind angle/);
  assert.match(results.textContent!, /Motoring 0 min/);
  assert.doesNotMatch(results.textContent!, /Leave 06:00/);
  pick("fallback");
  assert.ok(!speed.disabled);
  assert.match(view.textContent!, /Motor speed/);
  assert.match(results.textContent!, /Leave 06:00/);
  assert.match(results.textContent!, /Less motoring/);
  assert.match(results.textContent!, /Motoring 1h/);
  pick("fixed");
  assert.equal(results.textContent, original);
});
