import assert from "node:assert/strict";
import { test } from "node:test";
import { corridor } from "../src/voyage-corridor.ts";
import { touchesLand } from "../src/voyage-coast.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { samplingPoints } from "../src/voyage-weather.ts";

// Fixed bench geometry, no claims about real-world depths or access.
const lefkada = { latitude: 38.86, longitude: 20.74 };
const meganisi = { latitude: 38.67, longitude: 20.82 };
const trip = { earliest: 6, latest: 6, arriveBy: 23, windLimit: 30, waveLimit: 4, speed: 5 };
const uniform = () => ({ wind: 10, windFrom: 270, wave: .3, waveFrom: 270, period: 6 });

for (const reverse of [false, true]) {
  const direction = reverse ? "northbound" : "southbound";
  test(`Lefkada to Ithaca via Meganisi ${direction} keeps the waypoint and its forecast station`, async () => {
    const ithaca = { latitude: 38.37, longitude: 20.77 };
    const [a, b] = reverse ? [ithaca, lefkada] : [lefkada, ithaca];
    const grid = await corridor(a, b, [meganisi]);
    const samples = samplingPoints(grid.position);
    assert.ok(samples.length <= 93);
    assert.deepEqual(grid.stops.map(row => samples[row / 2 * 3 + 1]), [meganisi]);
    const { options } = planTrip(trip, 120, uniform, "fixed", false, undefined, undefined, grid);
    assert.ok(options.length);
    for (const { route } of options) {
      const points = route.legs.map(l => grid.position(l.endPoint.row, l.endPoint.lane));
      assert.deepEqual(points.filter(q => q.latitude === meganisi.latitude && q.longitude === meganisi.longitude), [meganisi]);
      assert.deepEqual(points.at(-1), b);
    }
  });

  for (const margin of [0, .005, .05]) {
    test(`Lefkada channel ${direction} preserves ${margin} NM clearance and endpoint order`, async () => {
      const [a, b] = reverse ? [meganisi, lefkada] : [lefkada, meganisi];
      const grid = await corridor(a, b, [], margin);
      const samples = samplingPoints(grid.position);
      assert.ok(samples.length <= 93);
      assert.ok(grid.gates.every(i => i % 2 === 0 && samples[i / 2 * 3 + 1]));
      const { options } = planTrip(trip, 120, uniform, "fixed", false, undefined, undefined, grid);
      assert.ok(options.length);
      for (const { route } of options) {
        let prev = a;
        for (const { endPoint } of route.legs) {
          const next = grid.position(endPoint.row, endPoint.lane);
          assert.equal(touchesLand([prev.longitude, prev.latitude], [next.longitude, next.latitude],
            grid.land, margin, grid.scale), false);
          prev = next;
        }
        assert.deepEqual(prev, b);
        assert.ok(Math.abs(route.arrival - 6 - route.miles / 5) < 1e-8);
      }
      const shortest = Math.min(...options.map(o => o.route.miles));
      if (margin < .01) assert.ok(shortest < 18, "avoid the former 41 NM detour");
      else assert.ok(shortest > 30, "the wider margin must bypass the mapped channel");
    });
  }

  test(`nearby endpoints retain the short mapped passage ${direction}`, async () => {
    for (const offset of [-.001, .001]) {
      const point = { ...meganisi, longitude: meganisi.longitude + offset };
      const grid = reverse ? await corridor(point, lefkada) : await corridor(lefkada, point);
      assert.ok(grid.sections.reduce((sum, s) => sum + 60 * s.length, 0) < 18);
    }
  });
}
