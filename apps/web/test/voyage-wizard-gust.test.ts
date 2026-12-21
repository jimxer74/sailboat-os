import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor } from "../src/voyage-corridor.ts";
import { cacheAge } from "../src/ionian-forecast.ts";
import { benchKey } from "../src/voyage-wizard-gust.ts";
import { defaultSettings, type Settings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";
import { bench, start } from "./maplibre-bench.ts";

const grid = await corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 39.43, longitude: 20.2 });
const settings = { ...defaultSettings(start, "UTC"), ensemble: false, currents: false };
function setup(b = bench()) {
  const values = new Map<string, string>();
  function open(mode: "bench" | "stock" | "svg" = "bench") {
    const { document } = parseHTML("<html></html>");
    Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    const view = renderResultsStep(document, {
      ...defaultResultsDeps(), loadLand: async () => [], now: b.now, fetch: b.request,
    }, mode === "svg" ? undefined : { bench: mode === "bench" ? b : undefined });
    document.body.append(view);
    const text = (selector: string) => view.querySelector(selector)?.textContent ?? "";
    async function run(changes: Partial<Settings> = {}) {
      view.enter({ settings: { ...settings, ...changes }, grid });
      for (let i = 0; i < 500 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
      assert.ok(!view.busy, view.status);
    }
    return { run, view, text, gust: () => text(".wz-selected .gust-advisory") };
  }
  return { b, values, open };
}

test("MapLibre uses the selected route and preserves the ordinary planner", async () => {
  const { open, b, values } = setup();
  const ui = open();
  await ui.run();
  assert.match(ui.gust(), /Maximum 18.0 kn · partial route coverage/);
  assert.match(ui.gust(), /ETA 12-19 09:07 UTC/);
  assert.match(ui.gust(), /Sustained wind \+10 kn · completed · ETA 12-19 07:05 UTC/);
  assert.match(ui.gust(), /Gust \+10 kn · completed · ETA 12-19 09:07 UTCOriginal schedule 28.0 kn/);
  assert.equal(ui.view.querySelectorAll(".gust-advisory li").length, 6);
  assert.equal(b.calls(), 4);
  assert.deepEqual([...values.keys()], [benchKey]);
  const stock = open("stock"), svg = open("svg");
  await stock.run();
  await svg.run();
  assert.equal(b.calls(), 8);
  assert.deepEqual(ui.view.summary?.cards, stock.view.summary?.cards);
  assert.deepEqual(stock.view.summary?.cards, svg.view.summary?.cards);
  assert.match(stock.gust(), /disabled/);
  assert.equal(svg.gust(), "");
  ui.view.querySelector('.wz-opt-label[data-option="opt-1"]')!
    .dispatchEvent(new ui.view.ownerDocument.defaultView!.Event("pointerdown", { bubbles: true }));
  assert.equal(ui.view.querySelector(".wz-selected")?.getAttribute("data-option"), "opt-1");
  assert.match(ui.gust(), /ETA 12-19 09:41 UTC/);
  assert.match(ui.gust(), /Maximum unknown · unsupported stationary handling window/);
  assert.doesNotMatch(ui.gust(), /Maximum 18.0 kn/);
  assert.equal(ui.view.querySelectorAll(".gust-advisory").length, 1);
  ui.view.cancel();
  assert.equal(ui.gust(), "");
  await ui.run({ weather: false });
  assert.equal(ui.gust(), "");
  assert.equal(b.calls(), 8);
});

test("interruption retains the fresh pair in memory and on offline reopen, expiry drops it", async () => {
  const { open, b, values } = setup();
  const ui = open();
  await ui.run();
  const original = values.get(benchKey)!;
  b.failGust();
  await ui.run();
  assert.match(ui.text(".wz-source"), /previous paired forecast/);
  assert.match(ui.gust(), /Maximum 18.0 kn/);
  assert.equal(ui.view.summary?.cards[0].peakWind, 10);
  assert.ok(values.get(benchKey) === original);
  b.disconnect();
  const count = b.calls();
  const restored = open();
  await restored.run();
  assert.match(restored.gust(), /Maximum 18.0 kn/);
  assert.equal(restored.view.summary?.cards[0].peakWind, 10);
  const mismatched = open();
  await mismatched.run({ currents: true });
  assert.doesNotMatch(mismatched.gust(), /Maximum/);
  const corrupted = JSON.parse(original);
  corrupted.gust.wind[0].hourly_units.wind_gusts_10m = "m/s";
  values.set(benchKey, JSON.stringify(corrupted));
  const corrupt = open();
  await corrupt.run();
  assert.match(corrupt.gust(), /unavailable/);
  assert.equal(corrupt.view.summary?.cards[0].peakWind, 10);
  values.set(benchKey, original);
  b.advance(cacheAge);
  await restored.run({ local: "2026-12-19T08:00" });
  assert.doesNotMatch(restored.gust(), /Maximum/);
  assert.equal(b.calls(), count);
});

test("unsupported window, distant date and excess retrieval skew do not claim a peak", async () => {
  const ui = setup().open();
  await ui.run({ timingMode: "window", localEnd: "2026-12-19T02:00" });
  assert.match(ui.gust(), /unavailable/);
  await ui.run({ local: "2026-12-21T01:00" });
  assert.match(ui.gust(), /Outside the two-day/);
  const late = setup(bench(12001)).open();
  await late.run();
  assert.match(late.gust(), /unavailable/);
});

test("expiry during refresh drops the prior pair and keeps independent wind", async () => {
  const { open, b } = setup();
  const ui = open();
  await ui.run();
  b.failGust();
  b.advance(cacheAge);
  await ui.run({ local: "2026-12-19T08:00" });
  assert.equal(ui.view.summary?.cards[0].peakWind, 22);
  assert.match(ui.gust(), /unavailable/);
  assert.doesNotMatch(ui.gust(), /18.0 kn/);
});

test("cancelled downloads cannot publish a card or replace the stored pair", async () => {
  const { open, values } = setup();
  const ui = open();
  ui.view.enter({ settings, grid });
  ui.view.cancel();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(values.size, 0);
  assert.equal(ui.view.summary, undefined);
  assert.equal(ui.gust(), "");
});
