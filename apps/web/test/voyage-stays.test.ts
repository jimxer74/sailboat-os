import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { cacheAge, downloadBatch, hour, parseBatch } from "../src/ionian-forecast.ts";
import { stays, stayHours } from "../src/voyage-stays.ts";
import { staysView } from "../src/voyage-stays-view.ts";

const start = Date.UTC(2026, 11, 14);
const request: typeof fetch = async input => {
  const url = new URL(String(input));
  assert.equal(url.searchParams.get("forecast_days"), "3");
  const marine = url.searchParams.get("hourly")!.includes("wave_height");
  const times = Array.from({ length: 72 }, (_, i) => (start + i * hour) / 1000);
  return Response.json(stays.map((place, location_id) => ({
    ...place, location_id, utc_offset_seconds: 0,
    hourly_units: marine ? { time: "unixtime", wave_height: "m", wave_direction: "°", wave_period: "s" } :
      { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°" },
    hourly: marine ? { time: times, wave_height: times.map(() => .5), wave_direction: times.map(() => 320),
      wave_period: times.map(() => 5) } : { time: times, wind_speed_10m: times.map(() => 15),
      wind_direction_10m: times.map((_, i) => i >= 48 ? 180 : 300) },
  })).reverse());
};

test("overnight review detects a wind change, distinguishes exposed sectors and retains known flags through gaps", async () => {
  const { forecasts, serialized } = await downloadBatch(stays, request, () => start, true, false, false, 3);
  assert.throws(() => parseBatch(JSON.parse(serialized), stays, true), /source/);
  const arrival = start + 42.5 * hour;
  const rows = (i: number) => stayHours(stays[i], forecasts[i], arrival, 12, start);
  assert.equal(rows(0).length, 14);
  assert.equal(rows(0).find(r => r.review.length)?.time, start + 48 * hour);
  assert.ok(rows(1).every(r => !r.review.length));
  assert.ok(rows(2).every(r => !r.review.length));
  forecasts[0].waves.direction!.delete(start + 48 * hour);
  assert.ok(rows(0)[6].gap);
  assert.deepEqual(rows(0)[6].review, ["wind"]);
  forecasts[0].waves.direction!.set(start + 48 * hour, 90);
  assert.deepEqual(rows(0)[6].review, ["wind", "waves"]);
  assert.equal(stayHours(stays[0], forecasts[0], arrival, 12, start + cacheAge).length, 0);
  assert.ok(stayHours(stays[0], forecasts[0], start + 68 * hour, 12, start).at(-1)?.gap);
});

test("picks swap roles, forecast refresh is manual, and offline reload preserves choices and expires weather", async () => {
  const { document } = parseHTML("<html></html>");
  const data = new Map<string, string>();
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
  let calls = 0;
  let time = start;
  const view = () => staysView(document, async url => {
    if (++calls > 2) throw Error("offline");
    return request(url);
  }, () => time, store);
  const { panel, setETA } = view();
  const buttons = panel.querySelectorAll<HTMLButtonElement>(".stay-list button");
  buttons[0].click();
  buttons[3].click();
  buttons[2].click();
  assert.equal(buttons[1].getAttribute("aria-pressed"), "true");
  assert.equal(buttons[2].getAttribute("aria-pressed"), "true");
  setETA(start + 43 * hour);
  panel.querySelector<HTMLButtonElement>(".stay-eta")!.click();
  assert.equal(panel.querySelector<HTMLInputElement>("[name=stay-time]")!.value, "2026-12-15T19:00");
  assert.equal(calls, 0);
  const refresh = panel.querySelector<HTMLButtonElement>(".stay-refresh")!;
  refresh.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.match(panel.textContent!, /First wind.*12-16 00:00/);
  refresh.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(panel.textContent!, /Refresh failed/);
  const offline = view().panel;
  assert.equal(offline.querySelectorAll(".stay-outlook table").length, 3);
  assert.match(offline.querySelector(".stay-comparison")!.textContent!, /7\/13/);
  assert.match(offline.querySelector(".stay-choice")!.textContent!, /Gouvia.*Backup · Garitsa/);
  time += cacheAge;
  assert.equal(view().panel.querySelectorAll("table").length, 0);
  assert.equal(calls, 4);
});
