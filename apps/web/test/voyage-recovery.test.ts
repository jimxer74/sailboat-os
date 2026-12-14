import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor, nearbyPoints, PointConflict } from "../src/voyage-corridor.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { planTrip } from "../src/voyage-planner.ts";

const p = (latitude: number, longitude: number) => ({ latitude, longitude });
const a = p(38.93, 20.68), b = p(39.649, 19.853);
const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };

test("nearby points honour the shore margin in either direction and never change the request", async () => {
  for (const [from, to, index] of [[a, b, 1], [b, a, 0]] as const) {
    const error = await corridor(from, to, [], .1).catch(e => e);
    assert.ok(error instanceof PointConflict);
    assert.equal(error.index, index);
    const choices = await nearbyPoints([from, to], error, .1);
    assert.ok(choices.length && choices.length <= 3);
    for (const { point } of choices) {
      const grid = await corridor(a, point, [], .1);
      assert.equal(grid.blocked(point, point), false);
    }
    assert.deepEqual(b, p(39.649, 19.853));
  }
});

test("a rejected waypoint stays editable until a specific replacement is chosen", async () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, async () => assert.fail("unexpected download"));
  const click = (selector: string) => view.querySelector<HTMLButtonElement>(selector)!.click();
  const input = (name: string) => view.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  click(".add-via");
  input("lat-2").value = "39.65";
  input("lon-2").value = "19.88";
  const check = async () => {
    click(".apply-trip");
    for (let i = 0; i < 100 && !view.querySelector(".point-choices button"); i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(view.querySelector(".point-choices button"));
  };
  await check();
  assert.match(view.textContent!, /Waypoint 1 touches mapped land/);
  assert.ok(view.querySelector(".point-conflict"));
  assert.equal(input("lat-2").value, "39.65");
  assert.equal(input("lon-2").getAttribute("aria-invalid"), "true");
  input("lon-2").dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(view.querySelector(".point-choices button"), null);
  await check();
  click(".point-choices button");
  assert.equal(view.querySelector(".point-choices button"), null);
  assert.equal(view.querySelector(".point-conflict"), null);
  assert.equal(view.querySelector(".planner-map"), null);
  assert.ok(input("lat-2").value !== "39.65" || input("lon-2").value !== "19.88");
  assert.equal(input("lat-0").value, "38.93");
  assert.equal(input("lat-1").value, "39.62");
});

test("explain the last reachable step without blaming limits on earlier discarded paths", () => {
  const plan = planTrip(trip, 120, (row, lane) => ({
    wind: row >= 7 ? 35 : 10, wave: row < 2 && lane > 4 ? 4 : .4, windFrom: 270, waveFrom: 180, period: 7,
  }));
  assert.ok(plan.failure);
  assert.equal(plan.failure.step, 7);
  assert.ok(plan.failure.reasons.includes("wind"));
  assert.ok(!plan.failure.reasons.includes("waves"));
  assert.ok(planTrip({ ...trip, arriveBy: 8 }).failure?.reasons.includes("deadline"));
  assert.ok(planTrip(trip, 120, () => null).failure?.reasons.includes("gap"));
  assert.equal(planTrip(trip).failure, undefined);
});
