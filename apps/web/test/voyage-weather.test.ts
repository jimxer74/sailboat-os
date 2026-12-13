import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { cacheAge, downloadBatch, hour } from "../src/ionian-forecast.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { forecastField, plannerPoints } from "../src/voyage-weather.ts";

const start = Date.UTC(2026, 11, 13);
const tomorrow = start + 24 * hour;
const trip = { earliest: 6, latest: 12, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };
const request: typeof fetch = async url => {
  const wind = String(url).includes("wind_speed_10m");
  const field = wind ? "wind_speed_10m" : "wave_height";
  const time = Array.from({ length: 48 }, (_, i) => (start + i * hour) / 1000);
  return Response.json(plannerPoints.map((point, location_id) => ({
    ...point, location_id, utc_offset_seconds: 0,
    hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m" },
    hourly: { time, [field]: time.map((_, i) => wind ? (i < 32 ? 30 : 10) : 0.5) },
  })).reverse());
};

test("forecast search rejects early departures and records actual leg samples", async () => {
  const { forecasts } = await downloadBatch(plannerPoints, request, () => start);
  const sample = forecastField(forecasts, tomorrow, start);
  assert.deepEqual(sample(0, 4, 7.5), { wind: 20, wave: 0.5 });
  assert.equal(sample(0, 4, 23.01), null);
  const { options } = planTrip(trip, 120, sample);
  assert.equal(Math.min(...options.map(o => o.route.departure)), 8);
  assert.ok(options.every(o => o.route.legs.every(l => l.wind === 10 && l.wave === 0.5)));
  forecasts[1].waves.values.set(tomorrow + 8 * hour, null);
  assert.equal(sample(0, 4, 8.5), null);
  assert.ok(sample(0, 7, 8.5));
  const missing = planTrip({ ...trip, earliest: 8, latest: 8 }, 120, sample);
  assert.equal(missing.coverageGap, true);
  assert.equal(missing.options.length, 0);
  assert.throws(() => forecastField(forecasts, tomorrow, start + cacheAge), /expired/);
  assert.throws(() => forecastField(forecasts, tomorrow, start - 1), /expired/);
});

test("a local wave limit violation changes the chosen path at a fixed departure", async () => {
  const { forecasts } = await downloadBatch(plannerPoints, request, () => start);
  const search = () => planTrip({ ...trip, earliest: 8, latest: 8 }, 120,
    forecastField(forecasts, tomorrow, start)).preferred;
  const calm = search();
  const middle = forecasts[7].waves.values;
  for (const t of middle.keys()) middle.set(t, 3);
  const detour = search();
  assert.ok(calm && detour);
  assert.notDeepEqual(detour.path, calm.path);
  assert.ok(detour.miles > calm.miles);
  assert.equal(detour.peakWave, 0.5);
});

test("planner switches sources explicitly, handles failed refresh and blocks stale results", async () => {
  const { document, Event } = parseHTML("<html></html>");
  let time = start, fail = false, calls = 0;
  const view = plannerView(document, async url => {
    calls++;
    return fail ? Response.error() : request(url);
  }, () => time);
  const click = (name: string) => view.querySelector<HTMLButtonElement>("." + name)!.click();
  const submit = () => view.querySelector("form")!.dispatchEvent(new Event("submit"));
  const results = view.querySelector(".planner-results")!;
  assert.equal(calls, 0);
  click("refresh");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.match(results.textContent!, /forecast waves at 08:00/);
  assert.match(results.textContent!, /10.0 kn/);
  const date = view.querySelector<HTMLInputElement>('[name="forecast-date"]')!;
  date.value = "2026-12-15";
  date.dispatchEvent(new Event("change"));
  assert.match(view.textContent!, /without complete forecast/);
  assert.equal(results.querySelector("article"), null);
  date.value = "2026-12-14";
  fail = true;
  click("refresh");
  await new Promise(resolve => setImmediate(resolve));
  submit();
  assert.equal(results.childElementCount, 0);
  click("cached");
  assert.match(results.textContent!, /forecast waves/);
  time += cacheAge;
  submit();
  assert.match(view.textContent!, /expired/);
  assert.equal(results.childElementCount, 0);
  click("simulate");
  assert.match(results.textContent!, /simulated waves/);
});
