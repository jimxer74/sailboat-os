import assert from "node:assert/strict";
import test from "node:test";
import { corridor, CorridorError } from "../src/voyage-corridor.ts";
import { deadlineHour } from "../src/voyage-days.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { TRIP, UNIFORM_FIELD, lowerBoundNm } from "./ionian-routing-fixtures.ts";

const canaries = { latitude: 27.7, longitude: -16.7 };
const cape = { latitude: 17, longitude: -25 };
const portugal = { latitude: 37, longitude: -9 };

test("Atlantic arc preserves the waypoint and cannot extend forecast coverage", async () => {
  const via = { latitude: 23, longitude: -20 };
  const grid = await corridor(canaries, cape, [via]);
  assert.ok(grid.ocean && grid.coverage.covered);
  assert.equal(grid.stops.length, 1);
  assert.deepEqual(grid.route.filter(v => v.kind === "waypoint").map(v => v.position), [via]);
  assert.ok(Math.abs(grid.miles - lowerBoundNm([canaries, via, cape])) < 1e-6);
  assert.ok(grid.legs.every(l => l.nm <= 100.001));
  assert.ok(grid.levels <= 60);
  assert.ok(grid.blocked(canaries, { latitude: 20, longitude: -28 }));
  const trip = { ...TRIP, arriveBy: deadlineHour("2026-12-29", "2027-01-07", 23, true) };
  assert.equal(trip.arriveBy, 239);
  assert.throws(() => deadlineHour("2026-12-29", "2027-01-08", 0, true));
  const result = planTrip(trip, 120, (_r, _l, t) => t < 120 ? UNIFORM_FIELD : null,
    "fixed", false, undefined, undefined, grid);
  assert.equal(result.options.length, 0);
  assert.ok(result.failure?.reasons.includes("gap"));
});

test("ocean limit applies to the combined arc distance", async () => {
  await assert.rejects(corridor(portugal, cape, [canaries]), e =>
    e instanceof CorridorError && e.code === "too-long" && e.limitNm === 1000 && e.actualNm! > 1000);
});
