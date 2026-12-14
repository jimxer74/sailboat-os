import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { crossesLand, dominates, excluded, levels, passageTimeline, planTrip } from "../src/voyage-planner.ts";
import { touchesLand } from "../src/voyage-coast.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const trip = { earliest: 6, latest: 12, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };

test("land screening catches crossings, boundary contact and enclosed legs", () => {
  const island: [number, number][][] = [[[1,1],[1,2],[2,2],[2,1]]];
  assert.ok(touchesLand([0,1.5], [3,1.5], island));
  assert.ok(touchesLand([0,0], [1,1], island));
  assert.ok(touchesLand([0,1], [3,1], island));
  assert.ok(touchesLand([1.2,1.2], [1.7,1.7], island));
  assert.equal(touchesLand([0,0], [0,3], island), false);
  assert.ok(crossesLand(6,5,5));
});

test("crew flexibility selects among feasible routes and the timeline agrees with the search", () => {
  const first = planTrip(trip, 0).preferred!;
  const middle = planTrip(trip, 120).preferred!;
  const later = planTrip(trip, 360).preferred!;
  assert.ok(first.arrival < middle.arrival && middle.arrival <= first.arrival + 2);
  assert.ok(first.dose > middle.dose && middle.dose > later.dose);
  assert.ok(planTrip(trip, 359).preferred!.dose > later.dose);
  assert.ok(later.arrival <= trip.arriveBy);
  assert.throws(() => planTrip(trip, -1));
  const legs = passageTimeline(middle);
  assert.equal(legs[0].start, middle.departure);
  assert.ok(Math.abs(legs[levels - 1].end - middle.arrival) < 1e-8);
  assert.ok(Math.abs(Math.max(...legs.map(l => l.wave)) - middle.peakWave) < 1e-8);
});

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
        assert.equal(crossesLand(row - 1, route.path[row - 1], lane), false);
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
  assert.equal(view.querySelectorAll(".planner-options article").length, 3);
  assert.equal(view.querySelectorAll(".planner-map tbody tr").length, levels);
  const buttons = view.querySelectorAll<HTMLButtonElement>(".planner-options button");
  buttons[1].click();
  assert.equal(view.querySelectorAll(".planner-options button")[1].getAttribute("aria-pressed"), "true");
  const limit = view.querySelector<HTMLInputElement>('[name="planner-waveLimit"]')!;
  limit.value = "0.1";
  limit.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(view.querySelector(".planner-results")!.childElementCount, 0);
  view.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  assert.match(view.textContent!, /No option found/);
  assert.match(view.textContent!, /Waves exceeded your 0.1 m limit.*departure window/);
  assert.equal(view.querySelectorAll("polyline").length, 0);
});
