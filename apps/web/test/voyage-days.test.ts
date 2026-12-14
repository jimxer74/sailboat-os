import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { plannerView } from "../src/voyage-planner-view.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { dailyProgress, deadlineHour, utcDate } from "../src/voyage-days.ts";
import { planTrip, weather, type WeatherField } from "../src/voyage-planner.ts";
import { samplingPoints, forecastField } from "../src/voyage-weather.ts";
import { downloadBatch, hour, parseBatch } from "../src/ionian-forecast.ts";

const start = Date.UTC(2026, 11, 30);
const date = "2026-12-30";
const trip = { earliest: 6, latest: 6, arriveBy: 71, speed: 5, windLimit: 25, waveLimit: 2 };
const a = { latitude: 37.3, longitude: 15.4 }, b = { latitude: 37.3, longitude: 20.4 };

test("the form suggests an overnight deadline and respects a manually tightened deadline", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document, async () => assert.fail("unexpected download"), () => start);
  const input = (name: string) => view.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const form = view.querySelector("form")!;
  const submit = () => form.dispatchEvent(new Event("submit"));
  input("planner-earliest").value = "20";
  input("planner-latest").value = "20";
  input("planner-latest").dispatchEvent(new Event("input", { bubbles: true }));
  const deadline = input("arrival-date");
  assert.equal(deadline.value, "2027-01-01");
  submit();
  const results = view.querySelector(".planner-results")!;
  assert.match(results.textContent!, /Daily progress/);
  assert.match(results.textContent!, /Arrive 2027-01-01/);
  deadline.value = "2026-12-31";
  deadline.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(results.childElementCount, 0);
  submit();
  assert.equal(results.querySelector("article"), null);
  assert.equal(deadline.value, "2026-12-31");
});

test("UTC deadlines roll into the next year and simulation repeats the afternoon sea", () => {
  assert.equal(utcDate(date, 2), "2027-01-01");
  assert.equal(deadlineHour(date, "2027-01-01", 0), 48);
  assert.equal(deadlineHour(date, "2027-01-03", 23), 119);
  for (const end of ["", "2026-12-29", "2027-01-04"]) assert.throws(() => deadlineHour(date, end, 12));
  assert.deepEqual(weather(6, 2, 62), weather(6, 2, 14));
});

test("five-day cached wind and waves cover a continuous Ionian passage across two midnights", async () => {
  const grid = await corridor(a, b);
  assert.ok(grid.miles > 230 && grid.miles < 245);
  const points = samplingPoints(grid.position);
  assert.ok(points.length > 45 && points.length <= 93);
  const request: typeof fetch = async url => {
    assert.match(String(url), /forecast_days=5&/);
    const time = Array.from({ length: 120 }, (_, i) => (start + i * hour) / 1000);
    return Response.json(points.map((point, location_id) => ({
      ...point, location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°", wave_height: "m", wave_direction: "°", wave_period: "s" },
      hourly: { time, wind_speed_10m: time.map(() => 10), wind_direction_10m: time.map(() => 210),
        wave_height: time.map(() => .5), wave_direction: time.map(() => 240), wave_period: time.map(() => 7) },
    })));
  };
  const { serialized } = await downloadBatch(points, request, () => start, true, false, false, 5);
  const saved = parseBatch(JSON.parse(serialized), points, true, 5);
  const field = forecastField(saved, start, start, grid.position);
  const run = (sample: WeatherField, arriveBy = trip.arriveBy) => planTrip({ ...trip, arriveBy }, 0, sample, "fixed", false, undefined, undefined, grid);
  const route = run(field).preferred;
  assert.ok(route.arrival > 53 && route.arrival < 55);
  const days = dailyProgress(route, date);
  assert.deepEqual(days.map(d => d.date), [date, "2026-12-31", "2027-01-01"]);
  assert.ok(Math.abs(days.reduce((n, d) => n + d.miles, 0) - route.miles) < 1e-6);
  assert.equal(days[1].duration, 24);
  assert.equal(run(field, 48).options.length, 0);
  const gap = run((r, l, t) => t >= 48 ? null : field(r, l, t));
  assert.equal(gap.options.length, 0);
  assert.ok(gap.coverageGap);
  assert.equal(run((r, l, t) => t >= 48 ? { ...field(r, l, t)!, wave: 3 } : field(r, l, t)).options.length, 0);
  await assert.rejects(corridor(a, { ...b, longitude: 22 }), /300 NM/);
});
