import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { dominates, excluded, levels, planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const trip = { earliest: 6, latest: 12, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };

test("planner generates distinct earlier and lower-exposure routes within constraints", () => {
  const { options } = planTrip(trip);
  assert.ok(options.length >= 2);
  assert.ok(options[0].route.arrival < options[1].route.arrival);
  assert.ok(options[0].route.dose > options[1].route.dose);
  assert.notDeepEqual(options[0].route.path, options[1].route.path);
  for (const { route } of options) {
    assert.equal(route.path.length, levels + 1);
    assert.equal(route.path[0], 4);
    assert.equal(route.path[levels], 4);
    assert.ok(route.arrival <= trip.arriveBy);
    assert.ok(route.peakWave <= trip.waveLimit && route.peakWind <= trip.windLimit);
    route.path.forEach((lane, row) => {
      assert.equal(excluded(row, lane), false);
      if (row) {
        assert.ok(Math.abs(lane - route.path[row - 1]) <= 1);
        assert.equal(excluded(row - 1, lane), false);
        assert.equal(excluded(row, route.path[row - 1]), false);
      }
    });
    assert.ok(!options.some(other => dominates(other.route, route)));
  }
});

test("infeasible limits return no alternatives and malformed trips are rejected", () => {
  for (const change of [{ arriveBy: 8 }, { waveLimit: 0.1 }, { windLimit: 1 }])
    assert.equal(planTrip({ ...trip, ...change }).options.length, 0);
  for (const change of [{ latest: 5 }, { speed: NaN }, { earliest: -1 }, { speed: 0 }])
    assert.throws(() => planTrip({ ...trip, ...change }));
  const single = planTrip({ ...trip, earliest: 8, latest: 8 });
  assert.ok(single.options.every(o => o.route.departure === 8));
});

test("trip form replaces stale results, renders constraints and switches the map selection", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document);
  assert.equal(view.querySelectorAll(".planner-options article").length, 2);
  const buttons = view.querySelectorAll<HTMLButtonElement>(".planner-options button");
  buttons[1].click();
  assert.equal(view.querySelectorAll(".planner-options button")[1].getAttribute("aria-pressed"), "true");
  const limit = view.querySelector<HTMLInputElement>('[name="planner-waveLimit"]')!;
  limit.value = "0.1";
  limit.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(view.querySelector(".planner-results")!.childElementCount, 0);
  view.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  assert.match(view.textContent!, /No option found/);
  assert.equal(view.querySelectorAll("polyline").length, 0);
});
