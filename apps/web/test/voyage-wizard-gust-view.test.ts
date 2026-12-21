import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor } from "../src/voyage-corridor.ts";
import { cacheAge, downloadBatch, hour, memberCount } from "../src/ionian-forecast.ts";
import { defaultSettings, type Settings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";
import { plannerWeatherNote, renderGustReport } from "../src/voyage-wizard-gust-view.ts";
import { pairedWeather } from "../src/voyage-gust-provider.ts";
import type { GustReport } from "../src/voyage-planner-weather.ts";
import type { GustWindow, ScenarioRow } from "../src/voyage-gust-replay.ts";
import { scenarios } from "../src/voyage-gust-replay.ts";
import { bench } from "./maplibre-bench.ts";
import { trialWeather } from "../src/voyage-weather-trial.ts";

const start = Date.UTC(2026, 11, 19);
const grid = await corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 39.43, longitude: 20.2 });
const settings = { ...defaultSettings(start, "UTC"), ensemble: false, currents: false };

function window(peakKn: number | undefined, covered: number, required: number, reason?: string): GustWindow {
  return {
    basis: "original-schedule",
    status: peakKn === undefined ? "unknown" : "partial",
    peakKn,
    covered,
    required,
    sampledCells: [0],
    replayCompleted: true,
    coverageBasis: covered ? "full-route" : "unavailable",
    reason,
  };
}

function rows(): ScenarioRow[] {
  return scenarios.map((scenario, index) => ({
    scenario,
    status: scenario.id === "waves" ? "failed" : "met",
    arrival: scenario.id === "sustained" || scenario.id === "combined" ? 7 + 5 / 60 : 9 + 7 / 60,
    originalGust: window(scenario.gust ? 28 : 18, 17, 17),
    retimedGust: scenario.id === "waves" ? window(undefined, 0, 0) : window(scenario.gust ? 28 : 18, 17, 17),
    firstFailure: scenario.id === "waves" ? { reason: "waves", leg: 1, start: 1 } : undefined,
    limitation: "Independent sensitivity assumption.",
  }));
}

function forecast(): Extract<GustReport, { kind: "forecast" }> {
  return {
    kind: "forecast",
    retrieved: start,
    lastIntervalEnd: start + 47 * hour,
    midnight: start,
    rows: rows(),
  };
}

function syntheticFetch() {
  const urls: string[] = [];
  const request: typeof fetch = async input => {
    urls.push(String(input));
    const url = new URL(String(input));
    const count = Number(url.searchParams.get("forecast_days") ?? "5") * 24;
    const times = Array.from({ length: count }, (_, i) => start / 1000 + i * 3600);
    const lat = url.searchParams.get("latitude")!.split(",").map(Number);
    const lon = url.searchParams.get("longitude")!.split(",").map(Number);
    const hourlyName = url.searchParams.get("hourly") ?? "";
    return Response.json(lat.map((latitude, location_id) => ({
      latitude, longitude: lon[location_id], location_id, utc_offset_seconds: 0,
      hourly_units: {
        time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°",
        wave_height: "m", wave_direction: "°", wave_period: "s",
        ocean_current_velocity: "kn", ocean_current_direction: "°",
        wind_gusts_10m: "kn",
      },
      hourly: {
        time: times,
        wind_speed_10m: times.map(() => 10),
        wind_direction_10m: times.map(() => 90),
        wave_height: times.map(() => location_id % 3 === 1 ? 1.8 : 0.3),
        wave_direction: times.map(() => 150),
        wave_period: times.map(() => 7),
        ocean_current_velocity: times.map(() => 0.2),
        ocean_current_direction: times.map(() => 180),
        wind_gusts_10m: hourlyName.includes("wind_gusts_10m") ? times.map(() => 18) : undefined,
      },
    })));
  };
  return { request, urls };
}

function open(mode: "ordinary" | "svg", fetchImpl: typeof fetch, now = () => start) {
  const { document } = parseHTML("<html></html>");
  Object.defineProperty(document.defaultView, "navigator", { configurable: true, value: { onLine: true } });
  const view = renderResultsStep(document, {
    ...defaultResultsDeps(), loadLand: async () => [], now, fetch: fetchImpl,
  }, mode === "svg" ? undefined : {});
  document.body.append(view);
  const text = (selector: string) => view.querySelector(selector)?.textContent ?? "";
  async function run(changes: Partial<Settings> = {}) {
    view.enter({ settings: { ...settings, ...changes }, grid });
    for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(!view.busy, view.status);
  }
  return { view, text, run, gust: () => text(".wz-selected .gust-advisory") };
}

test("ordinary MapLibre gust presentation covers unavailable reasons and paired forecast rows", () => {
  const { document } = parseHTML("<html></html>");
  for (const reason of ["disabled", "missing", "incompatible", "expired", "outside-window", "unsupported", "offline"] as const) {
    const node = renderGustReport(document, { kind: "unavailable", reason }, start);
    assert.match(node.textContent ?? "", /Gusts unavailable/);
    assert.doesNotMatch(node.textContent ?? "", /simulated/i);
  }
  const panel = renderGustReport(document, forecast(), start + 5 * 60000);
  const text = panel.textContent ?? "";
  assert.match(text, /Sampled gusts/);
  assert.match(text, /Maximum 18.0 kn · partial route coverage · 17\/17/);
  assert.match(text, /retrieved 5 min ago/);
  assert.match(text, /two-day window ends 2026-12-20 23:00 UTC/);
  assert.match(text, /Missing cells or intervals stay unknown/);
  assert.doesNotMatch(text, /last supported interval/);
  assert.match(text, /CC BY 4.0/);
  assert.match(text, /Missing evidence cannot establish clearance/);
  assert.equal(panel.querySelectorAll("li").length, 6);
  assert.match(text, /Sustained wind \+10 kn · completed · ETA 12-19 07:05 UTC/);
  assert.match(text, /Gust \+10 kn · completed · ETA 12-19 09:07 UTC/);
  assert.match(text, /Original schedule 28.0 kn · partial route coverage/);
  assert.match(text, /Retimed 28.0 kn · partial route coverage/);
  assert.doesNotMatch(text, /simulated bench/i);
  assert.equal(plannerWeatherNote("retained", "Weather routing · downloaded forecast."),
    "Refresh incomplete · using previous paired forecast.");
  assert.equal(plannerWeatherNote("cached", "Weather routing · downloaded forecast."), "Saved paired forecast.");
  assert.equal(plannerWeatherNote("retained", "Weather routing · downloaded forecast.", false),
    "Refresh incomplete · using previous downloaded forecast.");
  assert.equal(plannerWeatherNote("cached", "Weather routing · downloaded forecast.", false), "Saved forecast.");
  assert.equal(plannerWeatherNote("paired", "Weather routing · downloaded forecast.", false),
    "Weather routing · downloaded forecast.");
});

test("ordinary MapLibre keeps the gust gate closed and preserves planning", async () => {
  const ordinaryFetch = syntheticFetch();
  const svgFetch = syntheticFetch();
  const ordinary = open("ordinary", ordinaryFetch.request);
  const svg = open("svg", svgFetch.request);
  await ordinary.run();
  await svg.run();
  assert.match(ordinary.gust(), /Gust downloads are disabled/);
  assert.equal(svg.gust(), "");
  assert.equal(ordinary.view.summary?.cards.length, svg.view.summary?.cards.length);
  assert.equal(ordinary.view.summary?.cards[0].arriveUtc, svg.view.summary?.cards[0].arriveUtc);
  assert.equal(ordinary.view.summary?.cards[0].peakWind, 10);
  assert.equal(ordinary.view.summary?.cards[0].peakWave, svg.view.summary?.cards[0].peakWave);
  assert.ok(ordinaryFetch.urls.length >= 2);
  assert.ok(ordinaryFetch.urls.every(url => !url.includes("wind_gusts_10m")));
  assert.ok(svgFetch.urls.every(url => !url.includes("wind_gusts_10m")));
  assert.match(ordinary.text(".wz-comfort-note"), /Gusts excluded from comfort score/);
  const wind = [...ordinary.view.querySelectorAll("[aria-label]")].map(node => node.getAttribute("aria-label"))
    .find(label => label?.startsWith("Wind ·"));
  assert.match(wind ?? "", /see separate gust advisory/);
  ordinary.view.querySelector('.wz-opt-label[data-option="opt-1"]')!
    .dispatchEvent(new ordinary.view.ownerDocument.defaultView!.Event("pointerdown", { bubbles: true }));
  assert.equal(ordinary.view.querySelector(".wz-selected")?.getAttribute("data-option"), "opt-1");
  assert.match(ordinary.gust(), /Gust downloads are disabled/);
  ordinary.view.cancel();
  assert.equal(ordinary.gust(), "");
  assert.equal(ordinary.view.summary, undefined);
});

test("ordinary defaults, window, timing-only, empty and malformed input stay fail-closed", async () => {
  const defaults = syntheticFetch();
  const ui = open("ordinary", defaults.request);
  await ui.run({ ensemble: true, currents: true });
  assert.match(ui.gust(), /disabled|unavailable|unsupported/);
  assert.ok(defaults.urls.every(url => !url.includes("wind_gusts_10m")));
  assert.ok((ui.view.summary?.cards.length ?? 0) >= 1);

  await ui.run({ timingMode: "window", localEnd: "2026-12-19T02:00" });
  assert.match(ui.gust(), /unavailable|unsupported/);
  assert.doesNotMatch(ui.gust(), /Maximum 18/);

  await ui.run({ weather: false });
  assert.equal(ui.gust(), "");

  const emptyView = renderResultsStep(parseHTML("<html></html>").document, {
    ...defaultResultsDeps(), loadLand: async () => [], now: () => start,
    fetch: async () => { throw new Error("no fetch"); },
    download: async () => ({ forecasts: [], serialized: "" }),
  }, {});
  emptyView.ownerDocument.body.append(emptyView);
  emptyView.enter({ settings, grid });
  for (let i = 0; i < 800 && emptyView.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.match(emptyView.querySelector(".gust-advisory")?.textContent ?? "", /unavailable/);
  assert.doesNotMatch(emptyView.querySelector(".gust-advisory")?.textContent ?? "", /Maximum/);

  const broken: typeof fetch = async () => { throw new Error("malformed"); };
  const failed = open("ordinary", broken);
  await failed.run();
  assert.match(failed.gust(), /unavailable/);
  assert.doesNotMatch(failed.gust(), /Maximum 0/);
});

function pairedUi(b = bench(), delay = 0, layers = false, trial = false) {
  const urls: string[] = [];
  const values = new Map<string, string>();
  const navigator = { onLine: true };
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  if (trial) Object.assign(navigator, { locks: { request: async (_: string, _opts: unknown, run: () => boolean) => run() } });
  const weatherDoc = { defaultView: { navigator, localStorage: storage } } as unknown as Document;
  const fetchImpl: typeof fetch = async (input, init) => {
    urls.push(String(input));
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const response = await b.request(input, init);
    if (!layers) return response;
    const url = String(input);
    const cells = await response.json();
    for (const { hourly, hourly_units } of cells) {
      if (url.includes("ocean_current_velocity")) {
        hourly_units.ocean_current_velocity = "kn";
        hourly_units.ocean_current_direction = "°";
        hourly.ocean_current_velocity = hourly.time.map(() => 0.1);
        hourly.ocean_current_direction = hourly.time.map(() => 90);
      }
      if (url.includes("ensemble-api")) {
        for (let i = 1; i < memberCount; i++) {
          const suffix = "_member" + String(i).padStart(2, "0");
          for (const field of ["wind_speed_10m", "wind_direction_10m"]) {
            hourly[field + suffix] = hourly[field];
            hourly_units[field + suffix] = hourly_units[field];
          }
        }
      }
    }
    return Response.json(cells);
  };
  function mount() {
    const document = parseHTML("<html></html>").document;
    Object.defineProperty(document.defaultView, "navigator", { configurable: true, value: navigator });
    Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: storage });
    const view = renderResultsStep(document, {
      ...defaultResultsDeps(), loadLand: async () => [], now: b.now, fetch: fetchImpl, download: downloadBatch,
    }, trial ? { trial: (_doc, deps, consume) => trialWeather(weatherDoc, deps, consume) } : { weather: pairedWeather(weatherDoc, { download: downloadBatch, fetch: fetchImpl, now: b.now }) });
    document.body.append(view);
    const text = (selector: string) => view.querySelector(selector)?.textContent ?? "";
    async function run(changes: Partial<Settings> = {}, useGrid = grid) {
      view.enter({ settings: { ...settings, ...changes }, grid: useGrid });
      for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
      assert.ok(!view.busy, view.status);
    }
    return { view, text, run, gust: () => text(".wz-selected .gust-advisory") };
  }
  return { b, urls, values, navigator, remount: mount, ...mount() };
}

test("public trial requires an explicit download and clears idle gusts without another request", async () => {
  const ui = pairedUi(bench(), 0, false, true);
  const passage = await corridor({ latitude: 38.3, longitude: 18.9 }, { latitude: 38.65, longitude: 19.1 });
  await ui.run({}, passage);
  assert.equal(ui.urls.length, 0);
  const button = ui.view.querySelector<HTMLButtonElement>(".wz-trial-refresh")!;
  assert.ok(!button.disabled);
  button.click();
  for (let i = 0; i < 800 && ui.view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.urls.length, 4, ui.view.status);
  assert.match(ui.gust(), /Sampled gusts/, ui.view.status);
  ui.b.advance(cacheAge - 1000);
  await ui.run({ ...defaultSettings(start + cacheAge, "UTC"), ensemble: false, currents: false }, passage);
  assert.match(ui.gust(), /Sampled gusts/);
  ui.b.advance(1000);
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.match(ui.gust(), /expired/i);
  assert.doesNotMatch(ui.gust(), /Maximum/);
  assert.equal(ui.urls.length, 4);
  ui.view.cancel();
});

test("injected paired weather binds selected-route gust rows without opening the runtime gate", async () => {
  const ui = pairedUi();
  await ui.run();
  assert.match(ui.gust(), /Sampled gusts/);
  assert.doesNotMatch(ui.gust(), /simulated bench/i);
  assert.match(ui.gust(), /Maximum 18.0 kn · partial route coverage/);
  assert.match(ui.gust(), /ETA 12-19 09:07 UTC/);
  assert.match(ui.gust(), /Sustained wind \+10 kn · completed · ETA 12-19 07:05 UTC/);
  assert.match(ui.gust(), /Gust \+10 kn · completed · ETA 12-19 09:07 UTC/);
  assert.match(ui.gust(), /Original schedule 28.0 kn · partial route coverage/);
  assert.match(ui.gust(), /Retimed 28.0 kn · partial route coverage/);
  assert.match(ui.gust(), /CC BY 4.0/);
  assert.match(ui.gust(), /Missing evidence cannot establish clearance/);
  assert.equal(ui.view.querySelectorAll(".gust-advisory li").length, 6);
  assert.match(ui.text(".wz-source"), /Two-day gusts are paired with this forecast/);
  assert.match(ui.text(".wz-comfort-note"), /Gusts excluded from comfort score/);
  const wind = [...ui.view.querySelectorAll("[aria-label]")].map(node => node.getAttribute("aria-label"))
    .find(label => label?.startsWith("Wind ·"));
  assert.match(wind ?? "", /see separate gust advisory/);
  assert.equal(ui.view.summary?.cards[0].peakWind, 10);
  assert.ok(ui.urls.some(url => url.includes("wind_gusts_10m") && url.includes("forecast_days=2")));
  ui.view.querySelector('.wz-opt-label[data-option="opt-1"]')!
    .dispatchEvent(new ui.view.ownerDocument.defaultView!.Event("pointerdown", { bubbles: true }));
  assert.equal(ui.view.querySelector(".wz-selected")?.getAttribute("data-option"), "opt-1");
  assert.match(ui.gust(), /ETA 12-19 09:41 UTC/);
  assert.match(ui.gust(), /Maximum unknown · unsupported stationary handling window/);
  assert.doesNotMatch(ui.gust(), /Maximum 18.0 kn/);

  await ui.run({ local: "2026-12-21T01:00" });
  assert.match(ui.gust(), /Outside the two-day gust window/);
  assert.doesNotMatch(ui.gust(), /Maximum 18/);

  await ui.run({ timingMode: "window", localEnd: "2026-12-19T02:00" });
  assert.match(ui.gust(), /unsupported|unavailable/);
  assert.doesNotMatch(ui.gust(), /Maximum 18/);

  const stock = open("ordinary", syntheticFetch().request);
  await stock.run();
  assert.match(stock.gust(), /Gust downloads are disabled/);
});

test("injected pair retains the last fresh forecast, then cancel and overlap stay fail-closed", async () => {
  const ui = pairedUi();
  await ui.run();
  const original = ui.values.get("sailboat-maplibre-icon-global-pair-v1");
  ui.b.failGust();
  await ui.run();
  assert.match(ui.text(".wz-source"), /Refresh incomplete · using previous paired forecast/);
  assert.match(ui.gust(), /Maximum 18.0 kn/);
  assert.equal(ui.view.summary?.cards[0].peakWind, 10);
  assert.equal(ui.values.get("sailboat-maplibre-icon-global-pair-v1"), original);

  const delayed = pairedUi(bench(), 40);
  delayed.view.enter({ settings, grid });
  delayed.view.cancel();
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(delayed.view.summary, undefined);
  assert.equal(delayed.gust(), "");
  assert.equal(delayed.text(".wz-status"), "");
  assert.equal(delayed.values.size, 0);

  const overlap = pairedUi(bench(), 30);
  overlap.view.enter({ settings, grid });
  overlap.view.enter({ settings: { ...settings, local: "2026-12-19T02:00" }, grid });
  for (let i = 0; i < 800 && overlap.view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(!overlap.view.busy, overlap.view.status);
  assert.match(overlap.gust(), /Sampled gusts/);
  assert.match(overlap.gust(), /Maximum 18.0 kn · partial route coverage/);
  assert.ok((overlap.view.summary?.cards.length ?? 0) >= 1);
});

test("injected pair covers defaults, missing slots, cached offline reuse and expiry", async () => {
  const defaults = pairedUi(bench(), 0, true);
  await defaults.run({ ensemble: true, currents: true });
  assert.match(defaults.gust(), /Sampled gusts/);
  assert.match(defaults.gust(), /Maximum 18.0 kn · partial route coverage/);
  assert.doesNotMatch(defaults.gust(), /simulated bench/i);
  assert.equal(defaults.view.summary?.cards[0].peakWind, 10);

  const missing = pairedUi(bench(0, 4));
  await missing.run();
  assert.match(missing.gust(), /Maximum 18.0 kn · partial route coverage · 16\/17 sampled cell-intervals/);
  assert.doesNotMatch(missing.gust(), /Maximum 18.0 kn · partial route coverage · 17\/17/);

  const cached = pairedUi();
  await cached.run();
  cached.navigator.onLine = false;
  const before = cached.urls.length;
  await cached.run();
  assert.equal(cached.urls.length, before);
  assert.match(cached.text(".wz-source"), /Saved paired forecast/);
  assert.match(cached.gust(), /Maximum 18.0 kn · partial route coverage/);
  assert.equal(cached.view.summary?.cards[0].peakWind, 10);
  cached.values.set("sailboat-maplibre-simulated-pair-v1", cached.values.get("sailboat-maplibre-icon-global-pair-v1")!);
  cached.values.delete("sailboat-maplibre-icon-global-pair-v1");
  const isolated = cached.remount();
  await isolated.run();
  assert.equal(cached.urls.length, before);
  assert.match(isolated.gust(), /Gusts unavailable · No offline gust fetch. Saved pair unavailable/);
  assert.doesNotMatch(isolated.gust(), /Maximum 18/);
  assert.doesNotMatch(isolated.view.textContent ?? "", /simulated bench/i);

  const expired = pairedUi();
  await expired.run();
  expired.b.failGust();
  expired.b.advance(cacheAge);
  await expired.run({ local: "2026-12-19T08:00" });
  assert.equal(expired.view.summary?.cards[0].peakWind, 22);
  assert.match(expired.gust(), /unavailable/);
  assert.doesNotMatch(expired.gust(), /18.0 kn/);
});

test("injected pair keeps window-end wording honest and source notes follow the current gust report", async () => {
  const trailing = pairedUi(bench(0, 47));
  await trailing.run({ local: "2026-12-19T01:00" });
  assert.match(trailing.gust(), /Maximum 18.0 kn · partial route coverage · 17\/17 sampled cell-intervals/);
  assert.match(trailing.gust(), /two-day window ends 2026-12-20 23:00 UTC/);
  assert.match(trailing.gust(), /Missing cells or intervals stay unknown/);
  assert.doesNotMatch(trailing.gust(), /last supported interval/);

  const corrupt = pairedUi();
  await corrupt.run();
  const saved = JSON.parse(corrupt.values.get("sailboat-maplibre-icon-global-pair-v1")!);
  saved.candidate.wind[0].hourly_units.wind_gusts_10m = "m/s";
  corrupt.values.set("sailboat-maplibre-icon-global-pair-v1", JSON.stringify(saved));
  corrupt.navigator.onLine = false;
  const remounted = corrupt.remount();
  await remounted.run();
  assert.match(remounted.text(".wz-source"), /^Saved forecast\.$/);
  assert.doesNotMatch(remounted.text(".wz-source"), /paired/i);
  assert.match(remounted.gust(), /Gusts unavailable/);
  assert.doesNotMatch(remounted.gust(), /Maximum 18/);
  assert.equal(remounted.view.summary?.cards[0].peakWind, 10);

  const stale = pairedUi();
  await stale.run();
  stale.b.advance(cacheAge);
  stale.view.querySelector('.wz-opt-label[data-option="opt-1"]')!
    .dispatchEvent(new stale.view.ownerDocument.defaultView!.Event("pointerdown", { bubbles: true }));
  assert.equal(stale.view.querySelector(".wz-selected")?.getAttribute("data-option"), "opt-1");
  assert.match(stale.gust(), /Refresh expired gust data/);
  assert.doesNotMatch(stale.text(".wz-source"), /Two-day gusts are paired/);
  assert.doesNotMatch(stale.gust(), /Maximum 18/);
});

test("ordinary corridors above 21 sample points keep planning and do not claim a gust peak", async () => {
  const wide = await corridor({ latitude: 37.90, longitude: 20.60 }, { latitude: 39.50, longitude: 20.20 });
  const ui = pairedUi();
  await ui.run({}, wide);
  assert.ok((ui.view.summary?.cards.length ?? 0) >= 1);
  assert.match(ui.gust(), /unavailable|unsupported/);
  assert.doesNotMatch(ui.gust(), /Maximum 18/);
  assert.ok(ui.urls.every(url => !url.includes("wind_gusts_10m")));
});
