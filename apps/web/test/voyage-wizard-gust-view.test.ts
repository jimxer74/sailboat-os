import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { corridor } from "../src/voyage-corridor.ts";
import { hour } from "../src/ionian-forecast.ts";
import { defaultSettings, type Settings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";
import { plannerWeatherNote, renderGustReport } from "../src/voyage-wizard-gust-view.ts";
import type { GustReport } from "../src/voyage-planner-weather.ts";
import type { GustWindow, ScenarioRow } from "../src/voyage-gust-replay.ts";
import { scenarios } from "../src/voyage-gust-replay.ts";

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
  assert.match(text, /last supported interval ends 2026-12-20 23:00 UTC/);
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
