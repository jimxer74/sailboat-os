import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { renderVoyage } from "../src/voyage-view.ts";
import { cacheAge, hour } from "../src/ionian-forecast.ts";
import { plannerKey } from "../src/voyage-weather.ts";

const start = Date.UTC(2026, 11, 19);
const tick = () => new Promise(resolve => setImmediate(resolve));

function bench(gustDelayMs = 0, missingSlot = 33) {
  const values = new Map<string, string>();
  let time = start, offline = false, calls = 0, gustFailure = false;
  const request: typeof fetch = async input => {
    calls++;
    const url = new URL(String(input));
    const gust = url.searchParams.get("hourly")!.includes("wind_gusts_10m");
    if (offline || (gust && gustFailure)) throw Error("offline");
    if (gust) time += gustDelayMs;
    const count = Number(url.searchParams.get("forecast_days")) * 24;
    const times = Array.from({ length: count }, (_, i) => start / 1000 + i * 3600);
    const lat = url.searchParams.get("latitude")!.split(",").map(Number);
    const lon = url.searchParams.get("longitude")!.split(",").map(Number);
    return Response.json(lat.map((latitude, location_id) => ({
      latitude, longitude: lon[location_id], location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°",
        wave_height: "m", wave_direction: "°", wave_period: "s", wind_gusts_10m: "kn" },
      hourly: { time: times, wind_speed_10m: times.map(() => gustFailure ? 22 : 10), wind_direction_10m: times.map(() => 150),
        wave_height: times.map((_, i) => i < 32 ? 1 : 0.5), wave_direction: times.map(() => 150),
        wave_period: times.map(() => 7), wind_gusts_10m: gust ? times.map((_, i) => i === missingSlot ? null : 18) : undefined },
    })));
  };
  function open(inject = true) {
    const { document } = parseHTML("<html></html>");
    Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    const view = renderVoyage(document, undefined, inject ? { request, now: () => time } : undefined);
    const root = view.querySelector<HTMLElement>(".voyage-planner")!;
    const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
    return { root, button, advisory: () => root.querySelector(".gust-advisory")?.textContent ?? "" };
  }
  return { open, values, calls: () => calls, offline() { offline = true; }, failGust() { gustFailure = true; },
    expire() { time += cacheAge; } };
}

test("Active passage binds two-day gusts to the selected option and isolates bench cache across restart", async () => {
  const b = bench();
  const ui = b.open();
  assert.equal(b.calls(), 0);
  ui.button(".refresh").click();
  await tick();
  assert.equal(b.calls(), 4);
  assert.match(ui.advisory(), /Maximum 18.0 kn/);
  assert.match(ui.advisory(), /28.0 kn/);
  assert.equal(ui.root.querySelectorAll(".gust-advisory li").length, 6);
  assert.equal(ui.root.querySelectorAll(".voyage-stress li").length, 6 * ui.root.querySelectorAll(".planner-options article").length);
  assert.ok(!b.values.has(plannerKey));
  const next = ui.button(".planner-options article:not(.selected) > button");
  assert.ok(next);
  next.click();
  assert.equal(ui.root.querySelectorAll(".selected .gust-advisory").length, 1);
  assert.equal(ui.root.querySelectorAll(".gust-advisory").length, 1);
  const saved = ui.advisory();
  b.offline();
  ui.button(".refresh").click();
  await tick();
  assert.equal(ui.advisory(), "");
  const calls = b.calls();
  const restarted = b.open();
  restarted.button(".cached").click();
  assert.match(restarted.advisory(), /Maximum 18.0 kn/);
  assert.match(saved, /simulated bench/);
  assert.equal(b.calls(), calls);
  restarted.button(".simulate").click();
  assert.equal(restarted.advisory(), "");
  assert.equal(b.open(false).button(".cached").disabled, true);
  b.expire();
  assert.equal(b.open().button(".cached").disabled, true);
});

test("corrupt or interrupted gust input leaves wind and waves usable without false peaks", async () => {
  const b = bench();
  const ui = b.open();
  ui.button(".refresh").click();
  await tick();
  const key = plannerKey + "-simulated-bench";
  const original = b.values.get(key)!;
  for (const corrupt of [
    (data: any) => data.benchGust.retrieved++,
    (data: any) => { data.wind[0].run_id = "old"; data.benchGust.wind[0].run_id = "other"; },
    (data: any) => data.benchGust.wind[0].hourly.time[47] += 3600,
    (data: any) => data.benchGust.wind[0].hourly.wind_speed_10m[1]++,
    (data: any) => data.benchGust.wind[0].longitude += 0.1,
    (data: any) => data.benchGust.wind[0].hourly_units.wind_gusts_10m = "m/s",
    (data: any) => data.benchGust.windSource += "&extra=1",
  ]) {
    const data = JSON.parse(original);
    corrupt(data);
    b.values.set(key, JSON.stringify(data));
    const restarted = b.open();
    restarted.button(".cached").click();
    assert.match(restarted.advisory(), /unavailable/);
    assert.ok(restarted.root.querySelector(".voyage-stress"));
  }
  b.values.set(key, original);
  b.failGust();
  ui.button(".refresh").click();
  await tick();
  function assertPriorPair(view: typeof ui) {
    const card = view.root.querySelector(".planner-options article.selected")!;
    const wind = Array.from(card.querySelectorAll("dt")).find(label => label.textContent === "Peak sampled wind");
    assert.equal(wind?.nextElementSibling?.textContent, "10.0 kn");
    assert.match(view.advisory(), /Maximum 18.0 kn · partial route coverage/);
    assert.ok(card.querySelector(".voyage-stress"));
  }
  assertPriorPair(ui);
  assert.match(ui.root.querySelector(".weather-state")!.textContent!, /previous paired forecast/);
  ui.button(".cached").click();
  assertPriorPair(ui);
  assert.equal(b.values.get(key), original);
  const restored = b.open();
  restored.button(".cached").click();
  assertPriorPair(restored);
  b.expire();
  ui.button(".refresh").click();
  await tick();
  assert.match(ui.advisory(), /unavailable/);
  assert.match(ui.root.querySelector("article.selected")!.textContent!, /Peak sampled wind22\.0 kn/);
});

test("even complete sample counts are partial and the 12-second skew limit is inclusive", async () => {
  const within = bench(12000, -1).open();
  within.button(".refresh").click();
  await tick();
  assert.match(within.advisory(), /partial route coverage · ([1-9]\d*)\/\1 sampled cell-intervals/);
  assert.match(within.advisory(), /Coverage between samples and exact event times are unknown/);
  assert.match(within.advisory(), /CC BY 4.0/);
  const late = bench(12001).open();
  late.button(".refresh").click();
  await tick();
  assert.match(late.advisory(), /unavailable/);
  assert.ok(late.root.querySelector(".voyage-stress"));
});

test("custom passage uses its own snapshot and clears results on edits", async () => {
  const b = bench();
  const ui = b.open();
  ui.button(".new-trip").click();
  for (const [name, value] of Object.entries({ "lat-0": "38.93", "lon-0": "20.68", "lat-1": "39.2", "lon-1": "20.2" }))
    ui.root.querySelector<HTMLInputElement>('[name="' + name + '"]')!.value = value;
  ui.button(".apply-trip").click();
  for (let i = 0; i < 100 && !ui.root.querySelector(".planner-map"); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  ui.button(".refresh").click();
  await tick();
  assert.ok(b.values.has(plannerKey + "-simulated-bench-custom"));
  assert.match(ui.advisory(), /Maximum 18.0 kn/);
  const date = ui.root.querySelector<HTMLInputElement>('[name="forecast-date"]')!;
  date.value = "2026-12-22";
  date.dispatchEvent(new date.ownerDocument.defaultView!.Event("input", { bubbles: true }));
  assert.equal(ui.advisory(), "");
});
