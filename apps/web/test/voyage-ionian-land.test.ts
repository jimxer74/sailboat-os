import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { touchesLand } from "../src/voyage-coast.ts";
import { coastline, corridor, coverage } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const p = (latitude: number, longitude: number) => ({ latitude, longitude });
const west = p(39.2, 20.1), east = p(39.2, 20.22);

test("Ionian extract matches land and ocean probes from the source tiles", async () => {
  for (const [lat, lon, sea] of [[38.67, 20.8, 20.81], [38.37, 20.75, 20.77]]) {
    const view = { mid: p(lat, lon), radius: .04, scale: .78 };
    const rings = await coastline(view);
    assert.equal(coverage(view), "Ionian detail");
    assert.ok(touchesLand([lon, lat], [lon, lat], rings));
    assert.ok(!touchesLand([sea, lat], [sea, lat], rings));
    await assert.rejects(corridor(p(lat, sea), p(lat, lon)), /Arrival touches mapped land/);
  }
});

test("crossing the detail boundary preserves mapped land and open water", async () => {
  const view = { mid: p(39.6, 20), radius: .25, scale: .77 };
  const rings = await coastline(view);
  assert.equal(coverage(view), "Ionian detail + Natural Earth");
  assert.ok(touchesLand([19.85, 39.599], [19.85, 39.601], rings));
  assert.ok(!touchesLand([20, 39.599], [20, 39.601], rings));
  assert.equal(coverage({ ...view, mid: p(50, -2) }), "Natural Earth");
});

test("clearance checks the whole leg and projects east-west distances", () => {
  const island: [number, number][][] = [[[0,0],[.01,0],[.01,.01],[0,.01]]];
  assert.ok(!touchesLand([-.1,.012], [.1,.012], island, .1, .5));
  assert.ok(touchesLand([-.1,.012], [.1,.012], island, .13, .5));
  assert.ok(touchesLand([.013,-.1], [.013,.1], island, .1, .5));
  assert.ok(!touchesLand([.013,-.1], [.013,.1], island, .1, 1));
  assert.ok(touchesLand([.004,.012], [.004,.012], island, .13, 1));
  assert.ok(touchesLand([-.1,.005], [.1,.005], island, .001, 1));
});

test("margin rejects invalid or too-close points and covers the full sailing detour", async () => {
  await assert.rejects(corridor(west, east, [], NaN), /margin/);
  await assert.rejects(corridor(west, east, [], -1), /margin/);
  await assert.rejects(corridor(p(38.86, 20.74), p(38.67, 20.81), [], .1), /Departure is within/);
  const grid = await corridor(west, east, [], .25);
  const plan = planTrip({ earliest: 6, latest: 6, speed: 5, arriveBy: 30, windLimit: 30, waveLimit: 4 },
    120, () => ({ wind: 14, windFrom: 90, wave: .3, waveFrom: 270, period: 6 }), "fallback", true, undefined, undefined, grid);
  assert.ok(plan.options.some(o => o.route.legs.length > grid.levels));
  for (const { route } of plan.options) {
    let a = west;
    for (const { endPoint } of route.legs) {
      const b = grid.position(endPoint.row, endPoint.lane);
      // Bypass both spatial indexes to check the returned geometry.
      assert.ok(!touchesLand([a.longitude, a.latitude], [b.longitude, b.latitude], grid.land, .25, grid.scale));
      a = b;
    }
    assert.deepEqual(a, east);
  }
});

test("editing shore margin clears stale geometry and prevents stale forecast selection", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, async () => assert.fail("unexpected download"));
  const margin = view.querySelector<HTMLInputElement>("[name=shore-margin]")!;
  margin.value = ".25";
  margin.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(view.querySelector("polyline"), null);
  assert.ok(view.querySelector<HTMLButtonElement>(".refresh")!.disabled);
  view.querySelector<HTMLButtonElement>(".demo-trip")!.click();
  assert.equal(margin.value, "0");
});
