import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor, type Corridor } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { replayRoute } from "../src/voyage-robustness.ts";
import { turnPoints } from "../src/voyage-manoeuvres.ts";
import { samplingPoints, forecastField } from "../src/voyage-weather.ts";
import { hour } from "../src/ionian-forecast.ts";

const p = (latitude: number, longitude: number) => ({ latitude, longitude });
const plan = (grid: Corridor) => planTrip({ earliest: 6, latest: 6, arriveBy: 30, windLimit: 30, waveLimit: 4, speed: 5 },
  120, undefined, "fixed", false, undefined, undefined, grid);

test("a custom eastbound track diverts around mapped land and preserves both endpoints in replays", async () => {
  const a = p(39.2, 20), b = p(39.2, 20.35);
  const grid = await corridor(a, b);
  assert.ok(grid.blocked(a, b));
  const result = plan(grid);
  const route = result.preferred;
  assert.ok(route.miles > grid.miles);
  let previous = a;
  for (const { endPoint } of route.legs) {
    const next = grid.position(endPoint.row, endPoint.lane);
    assert.ok(!grid.blocked(previous, next));
    previous = next;
  }
  assert.deepEqual(previous, b);
  const replay = replayRoute(route, result.replay, { label: "unchanged" });
  assert.equal(replay.status, "met");
  assert.equal(replay.arrival, route.arrival);
});

test("remote geometry, sailing turns and model sampling follow the selected direction", async () => {
  const a = p(50, -2), b = p(50, -1.5);
  const east = await corridor(a, b);
  const west = await corridor(b, a);
  assert.equal(plan(east).preferred.legs[0].course, 90);
  assert.equal(plan(west).preferred.legs[0].course, 270);
  const turns = turnPoints({ row: 3, lane: 4 }, { row: 4, lane: 4 }, 90, east);
  assert.equal(turns.length, 2);
  assert.ok(turns.every(t => Math.abs(t.row - 3.5) < 1e-6));
  const points = samplingPoints(west.position);
  assert.deepEqual(points[1], b);
  assert.deepEqual(points[19], a);
  const now = 24 * hour;
  const reading = (value: number) => new Map([[now, value]]);
  const batch = points.map((point, index) => ({
    retrieved: now, wind: { ...point, values: reading(index), direction: reading(90) },
    waves: { ...point, values: reading(.5), direction: reading(90), period: reading(6) },
  }));
  assert.equal(forecastField(batch, now, now, west.position)(0, 4, 0)?.wind, 1);
  assert.equal(forecastField(batch, now, now, west.position)(12, 4, 0)?.wind, 19);
  assert.equal(forecastField(batch, now, now)(0, 4, 0), null);
});

test("reject invalid, unsupported and inland points", async () => {
  const a = p(50, -2);
  await assert.rejects(corridor(a, a), /apart/);
  await assert.rejects(corridor(a, p(50, NaN)), /decimal/);
  await assert.rejects(corridor(a, p(80, 10)), /apart/);
  await assert.rejects(corridor(a, p(51.5, -.12)), /Arrival touches/);
  await assert.rejects(corridor(p(51.5, -.12), a), /Departure touches/);
});

test("changing endpoints invalidates the old route and keeps downloads manual", async () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, async () => assert.fail("unexpected network request"));
  const target = view.querySelector<HTMLInputElement>("[name=lat-1]")!;
  target.value = "39.2";
  view.querySelector<HTMLInputElement>("[name=lon-1]")!.value = "20.2";
  target.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(view.querySelector(".planner-map"), null);
  const refresh = view.querySelector<HTMLButtonElement>(".refresh")!;
  assert.ok(refresh.disabled);
  view.querySelector<HTMLButtonElement>(".apply-trip")!.click();
  for (let i = 0; i < 50 && refresh.disabled; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(refresh.disabled, false);
  assert.match(view.querySelector(".planner-options")!.textContent!, /27.6 NM/);
  assert.doesNotMatch(view.querySelector(".planner-map")!.textContent!, /Hatching/);
  view.querySelector<HTMLButtonElement>(".demo-trip")!.click();
  assert.match(view.querySelector(".planner-map")!.textContent!, /Hatching/);
});
