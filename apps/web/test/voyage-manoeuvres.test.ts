import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { clearSegment, crossing, minutes } from "../src/voyage-manoeuvres.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };
const up = () => ({ windFrom: 340, wind: 14, wave: .5, waveFrom: 240, period: 6 });
const down = () => ({ ...up(), windFrom: 140 });

test("course crossings use the local wind and wrap across north", () => {
  assert.equal(crossing(310, 50, 0), "Tack");
  assert.equal(crossing(50, 310, 0), "Tack");
  assert.equal(crossing(310, 50, 180), "Gybe");
  assert.equal(crossing(310, 320, 0), undefined);
  assert.equal(crossing(310, 310, 120), undefined);
  assert.equal(crossing(180, 160, 0), undefined);
  assert.equal(clearSegment({ row: 4, lane: 2 }, { row: 4, lane: 5 }), false);
  assert.equal(clearSegment({ row: 6, lane: 5 }, { row: 7, lane: 5 }), false);
});

test("tacks open an upwind path with screened geometry and time for each turn", () => {
  assert.equal(planTrip(trip, 0, up, "sail").options.length, 0);
  const route = planTrip(trip, 0, up, "sail", true).preferred!;
  assert.ok(route.manoeuvres > 0);
  assert.equal(route.motorHours, 0);
  let time = route.departure, point = { row: 0, lane: 4 }, count = 0;
  for (const leg of route.legs) {
    assert.ok(clearSegment(point, leg.endPoint));
    if (leg.manoeuvre) {
      count++;
      assert.equal(leg.manoeuvre, "Tack");
      time += minutes.Tack / 60;
    }
    assert.equal(leg.start, time);
    time = leg.end;
    point = leg.endPoint;
  }
  assert.equal(count, route.manoeuvres);
  assert.equal(time, route.arrival);
  assert.deepEqual(point, { row: 12, lane: 4 });
  assert.equal(planTrip({ ...trip, arriveBy: route.arrival - .01 }, 0, up, "sail", true).options.length, 0);
});

test("downwind options include gybes, while motor and fixed speed omit sailing turns", () => {
  const result = planTrip(trip, 0, down, "sail", true);
  assert.ok(result.options.some(o => o.route.legs.length > 12 && o.route.legs.some(l => l.manoeuvre === "Gybe")));
  const calm = () => ({ ...down(), wind: 2 });
  assert.equal(planTrip(trip, 0, calm, "fallback", true).preferred!.manoeuvres, 0);
  assert.equal(planTrip(trip, 0, down, "fixed", true).preferred!.manoeuvres, 0);
  const missing = planTrip(trip, 0, (r, l) => r === 0 && l === 4 ? up() : null, "sail", true);
  assert.equal(missing.options.length, 0);
  assert.ok(missing.coverageGap);
});

test("offline example draws the actual course and labels turns on the passage timeline", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document);
  view.querySelector<HTMLButtonElement>('[data-model="sail"]')!.click();
  view.querySelector<HTMLButtonElement>('[data-wind="340"]')!.click();
  assert.equal(view.querySelector("polyline"), null);
  const turns = view.querySelector<HTMLInputElement>('[name="planner-turns"]')!;
  turns.checked = true;
  turns.dispatchEvent(new Event("change"));
  const map = view.querySelector(".planner-map")!;
  assert.ok(map.querySelectorAll("svg title").length > 0);
  assert.ok(map.querySelector("polyline")!.getAttribute("points")!.split(" ").length > 13);
  assert.match(map.textContent!, /Tack · 3 min/);
  view.querySelector<HTMLButtonElement>('[data-wind="140"]')!.click();
  assert.match(view.querySelector(".planner-map")!.textContent!, /Gybe · 2 min/);
});
