import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { exampleComfort } from "../src/voyage-comfort.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { replayRoute, stressTest } from "../src/voyage-robustness.ts";

const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };
const sea = { wind: 14, windFrom: 340, wave: .75, waveFrom: 270, period: 5 };

test("unchanged replay follows intermediate sailing turns with the original timing and exposure", () => {
  const plan = planTrip(trip, 0, () => sea, "fallback", true, undefined, exampleComfort);
  const route = plan.options.find(o => o.route.manoeuvres > 0)!.route;
  assert.ok(route.legs.length > 12);
  const before = structuredClone(route);
  const result = replayRoute(route, plan.replay, { label: "Control" });
  assert.equal(result.status, "met");
  assert.equal(result.arrival, route.arrival);
  assert.equal(result.motorHours, route.motorHours);
  assert.equal(result.dose, route.dose);
  assert.deepEqual(result.stretch, route.stretch);
  const light = replayRoute(route, plan.replay, { label: "Calm", wind: -20 });
  assert.equal(light.reason, "polar");
  assert.deepEqual(route, before);
});

test("a gap remains unknown and wind and wave violations report the first affected leg", () => {
  const plan = planTrip(trip, 0, (row, _lane, time) => time > 18 ? null : {
    ...sea, wind: row >= 2 ? 22 : 14, wave: row >= 5 ? 1.8 : .75,
  });
  const check = stressTest(plan.preferred, plan.replay);
  assert.equal(check.results.length, 6);
  assert.equal(check.failed, 2);
  assert.equal(check.unknown, 1);
  assert.equal(check.met, 3);
  assert.equal(check.results.find(r => r.reason === "wind")?.segment, 2);
  assert.equal(check.results.find(r => r.reason === "waves")?.segment, 5);
  assert.equal(check.results.find(r => r.status === "unknown")?.reason, "gap");
});

test("less wind changes motor use and arrival while sail-only can miss the deadline", () => {
  const field = () => ({ ...sea, wind: 8, windFrom: 230 });
  const plan = planTrip({ ...trip, arriveBy: 30 }, 0, field, "fallback");
  const light = replayRoute(plan.preferred, plan.replay, { label: "Light", wind: -5 });
  assert.equal(light.status, "met");
  assert.equal(plan.preferred.motorHours, 0);
  assert.ok(Math.abs(light.motorHours - plan.preferred.miles / trip.speed) < 1e-8);
  assert.notEqual(light.arrival, plan.preferred.arrival);
  const sailing = planTrip({ ...trip, arriveBy: 16 }, 0, () => ({ ...sea, windFrom: 230 }), "sail");
  assert.equal(replayRoute(sailing.preferred, sailing.replay, { label: "Light", wind: -5 }).reason, "deadline");
});

test("stronger waves change crew exposure without failing a route inside hard limits", () => {
  const plan = planTrip(trip, 0, () => ({ ...sea, period: 3, wave: .25 }), "fixed", false, undefined, exampleComfort);
  const waves = replayRoute(plan.preferred, plan.replay, { label: "Higher", waves: .5 });
  assert.equal(waves.status, "met");
  assert.equal(plan.preferred.stretch.longest, 0);
  assert.ok(waves.stretch.longest > 10);
  assert.equal(waves.arrival, plan.preferred.arrival);
});

test("cards use four tests without direction, six with it and clear stale comparisons", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document);
  assert.equal(view.querySelectorAll(".voyage-stress li").length, 12);
  view.querySelector<HTMLButtonElement>('[data-model="sail"]')!.click();
  assert.equal(view.querySelectorAll(".planner-options article:first-child .voyage-stress li").length, 6);
  assert.match(view.textContent!, /Counts are not probabilities/);
  assert.match(view.textContent!, /Outside sailing model · Leg/);
  view.querySelector("form")!.dispatchEvent(new Event("input"));
  assert.equal(view.querySelector(".voyage-stress"), null);
});
