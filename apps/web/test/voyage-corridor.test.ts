import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor, type Corridor } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { coordinatePair } from "../src/voyage-endpoints.ts";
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

test("mandatory waypoints anchor route alternatives, forecast samples and continuous replay", async () => {
  const start = p(38.93, 20.68), end = p(39.62, 19.96);
  const via = [p(39.15, 20.33), p(39.4, 20.12)];
  const grid = await corridor(start, end, via);
  const result = plan(grid);
  const samples = samplingPoints(grid.position);
  assert.ok(result.options.length);
  assert.deepEqual(grid.stops.map(row => samples[row / 2 * 3 + 1]), via);
  for (const { route } of result.options) {
    let previous = start;
    for (const leg of route.legs) {
      const next = grid.position(leg.endPoint.row, leg.endPoint.lane);
      assert.ok(!grid.blocked(previous, next));
      previous = next;
    }
    assert.deepEqual(grid.stops.map(row => {
      const point = route.legs[row - 1].endPoint;
      return grid.position(point.row, point.lane);
    }), via);
    const replay = replayRoute(route, result.replay, { label: "unchanged" });
    assert.equal(replay.status, "met");
    assert.equal(replay.arrival, route.arrival);
  }
  const required = [via[0], p(39.35, 20.12)];
  const difficult = await corridor(start, end, required);
  assert.ok(difficult.gates.length > difficult.stops.length);
  assert.deepEqual(difficult.stops.map(r => difficult.position(r, 4)), required);
  verifyDetour(difficult, start, end);
  await assert.rejects(corridor(start, end, [start]), /apart/);
  // The detailed coastline places the old rejection point in the harbour.
  await assert.rejects(corridor(start, end, [p(39.65, 19.88)]), /Waypoint 1 touches/);
  const approach = p(39.649, 19.853);
  for (const [a, b] of [[start, approach], [approach, start]]) {
    const harbour = await corridor(a, b);
    assert.ok(harbour.gates.length > 0);
    assert.ok(harbour.sections.every(s => 60 * s.length / (s.rows / 2) <= 10));
    assert.ok(samplingPoints(harbour.position).length <= 45);
    verifyDetour(harbour, a, b);
  }
});

function verifyDetour(grid: Corridor, start: ReturnType<typeof p>, end: ReturnType<typeof p>) {
  const result = plan(grid);
  assert.ok(result.options.length);
  for (const { route } of result.options) {
    let previous = start;
    const visited = [];
    for (const { endPoint } of route.legs) {
      const next = grid.position(endPoint.row, endPoint.lane);
      assert.ok(!grid.blocked(previous, next));
      if (grid.gates.includes(endPoint.row)) {
        assert.equal(endPoint.lane, 4);
        visited.push(endPoint.row);
      }
      previous = next;
    }
    assert.deepEqual(previous, end);
    assert.deepEqual(visited, grid.gates);
    const replay = replayRoute(route, result.replay, { label: "unchanged" });
    assert.equal(replay.status, "met");
    assert.equal(replay.arrival, route.arrival);
  }
}

test("island detours work in both directions and do not invent skipper waypoints", async () => {
  const west = p(39.2, 20.1), east = p(39.2, 20.22);
  for (const [a, b] of [[west, east], [east, west]]) {
    const grid = await corridor(a, b);
    assert.ok(grid.blocked(a, b));
    assert.ok(grid.gates.length > 0);
    assert.deepEqual(grid.stops, []);
    verifyDetour(grid, a, b);
  }
});

test("short offshore trips preserve the selected coordinates", async () => {
  const a = p(50, -2), b = p(50.005, -2);
  const grid = await corridor(a, b);
  assert.ok(Math.abs(plan(grid).preferred.miles - .3) < 1e-6);
  verifyDetour(grid, a, b);
});

test("new passages clear all old route markers and accept signed coordinate pairs", async () => {
  assert.deepEqual(coordinatePair(" 50.25, -2.4 "), p(50.25, -2.4));
  assert.deepEqual(coordinatePair("-30.2 111.0"), p(-30.2, 111));
  for (const value of ["", "51,", "91, 33", "0, -181", "39.2, 20.1, 0"])
    assert.equal(coordinatePair(value), undefined);
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, async () => assert.fail("unexpected network request"));
  const click = (selector: string) => view.querySelector<HTMLButtonElement>(selector)!.click();
  click(".new-trip");
  assert.equal(view.querySelector("polyline"), null);
  assert.ok(Array.from(view.querySelectorAll<HTMLInputElement>(".endpoint-pair input")).every(el => el.value === ""));
  click(".apply-trip");
  assert.match(view.querySelector(".voyage-endpoints [role=status]")!.textContent!, /departure/);
  const search = view.querySelector<HTMLInputElement>(".place-search")!;
  for (const pair of ["39.2, 20.1", "39.2, 20.22"]) {
    search.value = pair;
    search.dispatchEvent(new Event("input", { bubbles: true }));
    click(".place-list button");
  }
  click(".apply-trip");
  for (let i = 0; i < 100 && !view.querySelector(".planner-map"); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.match(view.querySelector(".trip-preview")!.textContent!, /Simulation.*NM/);
  assert.ok(view.querySelector(".voyage-endpoints polyline"));
  assert.ok(view.querySelector("a.navily"));
  assert.equal(view.querySelector(".voyage-stays"), null);
});

test("offline place search sets only the targeted point, waypoints reverse and can be removed", async () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, async () => assert.fail("unexpected network request"));
  const click = (selector: string) => view.querySelector<HTMLButtonElement>(selector)!.click();
  const input = (name: string) => view.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  const search = view.querySelector<HTMLInputElement>(".place-search")!;
  search.value = "gouvia";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(view.querySelectorAll(".place-list button").length, 1);
  assert.ok(view.querySelector(".planner-map"));
  click(".place-list button");
  assert.equal(input("lat-1").value, "39.649");
  assert.equal(input("lat-0").value, "38.93");
  click(".demo-trip");
  click(".add-via");
  input("lat-2").value = "39.15";
  input("lon-2").value = "20.33";
  click(".add-via");
  input("lat-3").value = "39.4";
  input("lon-3").value = "20.12";
  click(".swap-trip");
  assert.equal(input("lat-0").value, "39.62");
  assert.equal(input("lat-2").value, "39.4");
  assert.equal(input("lat-3").value, "39.15");
  for (let i = 0; i < 50 && !view.querySelector(".planner-map"); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.match(view.querySelector(".planner-map")!.textContent!, /Waypoint 1 .*Waypoint 2/);
  click(".endpoint-pair button");
  assert.equal(input("lat-2").value, "39.15");
  assert.equal(view.querySelector(".planner-map"), null);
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
