import assert from "node:assert/strict";
import { test } from "node:test";
import { corridor, CorridorError, maxWaypoints, PointConflict, routeCoverage } from "../src/voyage-corridor.ts";
import { touchesLand } from "../src/voyage-coast.ts";
import { samplingPoints } from "../src/voyage-weather.ts";

const p = (latitude: number, longitude: number) => ({ latitude, longitude });
const a = p(38.93, 20.68), b = p(39.43, 20.2);
const via = [p(39, 20.45), p(39.1, 20.35), p(39.2, 20.25), p(39.3, 20.21)];

test("four and eight waypoint routes preserve the ordered inputs, stations and units", async () => {
  assert.equal(maxWaypoints, 8);
  const eight = Array.from({ length: 10 }, (_, i) => p(37, 18 + i * .05));
  for (const points of [[a, ...via, b], eight]) {
    const grid = await corridor(points[0], points.at(-1)!, points.slice(1, -1));
    assert.deepEqual(grid.route.filter(v => v.kind !== "turn").map(v => v.position), points);
    assert.equal(grid.route[0].kind, "departure");
    assert.equal(grid.route[0].nm, 0);
    assert.equal(grid.route.at(-1)!.kind, "arrival");
    assert.equal(grid.route.filter(v => v.kind === "waypoint").length, points.length - 2);
    assert.equal(grid.routeNm, grid.legs.reduce((n, leg) => n + leg.nm, 0));
    const stations = samplingPoints(grid.position);
    assert.deepEqual(grid.stops.map(r => stations[3 * r / 2 + 1]), points.slice(1, -1).map(q => p(q.latitude, +q.longitude.toFixed(4))));
  }
});

test("preview geometry avoids land on connected grids and wider detours", async () => {
  for (const [from, to] of [[p(39.2, 20), p(39.2, 20.35)], [p(39.2, 20.1), p(39.2, 20.22)]]) {
    const grid = await corridor(from, to);
    assert.ok(grid.blocked(from, to));
    assert.ok(grid.route.some(v => v.kind === "turn"));
    assert.ok(grid.routeNm > grid.miles);
    assert.equal(grid.coverage.covered, true);
    assert.equal(grid.legs.length, grid.route.length - 1);
    grid.legs.forEach(({ from, to, nm }, i) => {
      assert.deepEqual(from, grid.route[i].position);
      assert.deepEqual(to, grid.route[i + 1].position);
      assert.ok(nm > 0 && nm === grid.route[i + 1].nm);
      assert.equal(touchesLand([from.longitude, from.latitude], [to.longitude, to.latitude], grid.land), false);
    });
  }
});

test("missing and partial detailed coastline evidence stay unknown", async () => {
  const open = await corridor(p(36, 15), p(36, 15.1));
  assert.equal(open.coverage.covered, true);
  assert.equal(routeCoverage(open.bbox, false).covered, false);
  const grid = await corridor(p(50, -2), p(50, -1.9));
  assert.equal(grid.coverage.covered, false);
  assert.match(grid.coverage.reason!, /unknown/);
  assert.equal(routeCoverage({ west: 36, east: 38, south: 36, north: 38 }, true).covered, false);
});

test("typed refusals retain point conflict compatibility and distance limits", async () => {
  await assert.rejects(corridor(a, b, Array(9).fill(a)), { code: "too-many-waypoints" });
  await assert.rejects(corridor(a, a), { code: "too-close" });
  await assert.rejects(corridor(p(37, 18), p(43, 18)), e =>
    e instanceof CorridorError && e.code === "too-long" && e.actualNm === 360 && e.limitNm === 300);
  await assert.rejects(corridor(a, p(39.65, 19.88)), e =>
    e instanceof PointConflict && e.code === "point-conflict" && e.index === 1);
});
