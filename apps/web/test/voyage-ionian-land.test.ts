import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { touchesLand } from "../src/voyage-coast.ts";
import { coastalDetour, detour } from "../src/voyage-detour.ts";
import { coastline, corridor, coverage } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const p = (latitude: number, longitude: number) => ({ latitude, longitude });
const west = p(39.2, 20.1), east = p(39.2, 20.22);

test("Ionian extract retains the original chart pack's land and ocean probes", async () => {
  for (const [lat, lon, sea] of [[38.67, 20.8, 20.81], [38.37, 20.75, 20.77]]) {
    const view = { mid: p(lat, lon), radius: .04, scale: .78 };
    const rings = await coastline(view);
    assert.equal(coverage(view), "Mediterranean detail");
    assert.ok(touchesLand([lon, lat], [lon, lat], rings));
    assert.ok(!touchesLand([sea, lat], [sea, lat], rings));
    await assert.rejects(corridor(p(lat, sea), p(lat, lon)), /Arrival touches mapped land/);
  }
});

test("refinement recovers an off-grid channel and honours the margin when the gap is too small", () => {
  const wall = (lo: number, hi: number): [number, number][] => [[-.004,lo],[.004,lo],[.004,hi],[-.004,hi]];
  for (const [low, high] of [[.0028, .0034], [.00316, .00328]]) {
    const land = [wall(-.065, low), wall(high, .065)];
    const view = { mid: p(0, 0), radius: .1, scale: 1 };
    for (const sign of [-1, 1]) {
      const a = p(0, -.06 * sign), b = p(0, .06 * sign);
      for (const margin of [0, .025]) {
        const blocked = (from: ReturnType<typeof p>, to: ReturnType<typeof p>) =>
          touchesLand([from.longitude, from.latitude], [to.longitude, to.latitude], land, margin);
        assert.ok(detour(a, b, view, blocked)?.some(q => Math.abs(q.latitude) >= .065));
        const bends = coastalDetour(a, b, view, blocked);
        assert.ok(bends?.length);
        assert.equal(bends.some(q => Math.abs(q.latitude) >= .065), margin > 0);
        let prev = a;
        for (const q of [...bends, b]) {
          assert.ok(!blocked(prev, q));
          prev = q;
        }
      }
    }
  }
});

test("the former northern boundary is now fully covered, including the Corfu approach", async () => {
  const view = { mid: p(39.6, 20), radius: .25, scale: .77 };
  const rings = await coastline(view);
  assert.equal(coverage(view), "Mediterranean detail");
  assert.ok(touchesLand([19.85, 39.599], [19.85, 39.601], rings));
  assert.ok(!touchesLand([20, 39.599], [20, 39.601], rings));
  assert.equal(coverage({ ...view, mid: p(50, -2) }), "Natural Earth");
  assert.ok(!touchesLand([19.8999, 39.66], [19.9001, 39.66], rings));
});

test("basin coverage includes Sicily, Taranto, southern Greece and the northern islands", async () => {
  for (const [lat, lon] of [[37.5, 15.06], [40.46, 17.26], [36.78, 21.7], [39.85, 19.41]]) {
    const view = { mid: p(lat, lon), radius: .05, scale: .8 };
    assert.equal(coverage(view), "Mediterranean detail");
    assert.ok(touchesLand([lon, lat], [lon, lat], await coastline(view)));
  }
  const seam = { mid: p(37.1, 14), radius: .8, scale: .8 };
  assert.equal(coverage(seam), "Mediterranean detail");
  const rings = await coastline(seam);
  assert.ok(touchesLand([13.99, 37.6], [14.01, 37.6], rings));
  assert.ok(!touchesLand([13.99, 36.5], [14.01, 36.5], rings));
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
