import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { hour, type Forecast } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { ScheduleError } from "../src/voyage-schedule.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { renderVoyageWizard } from "../src/voyage-wizard-view.ts";
import { PROTOTYPE_SPEED_KN } from "../src/voyage-wizard-results.ts";

const NOW = Date.UTC(2026, 11, 14, 10, 20);
const start = { latitude: 38.93, longitude: 20.68 };
const sea = { latitude: 39.43, longitude: 20.2 };
const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number, clear: (id: unknown) => clearTimeout(id as never) };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fakeBatch(grid: Awaited<ReturnType<typeof corridor>>, now = NOW): Forecast[] {
  const values = (n: number) => new Map(Array.from({ length: 48 }, (_, i) => [now + i * hour, n]));
  return samplingPoints(grid.position).map(point => ({
    retrieved: now,
    wind: { ...point, values: values(10), direction: values(120) },
    waves: { ...point, values: values(0.5), direction: values(180), period: values(7) },
  }));
}

function setup(overrides: Parameters<typeof renderVoyageWizard>[1] = {}) {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyageWizard(document, {
    timers, reducedMotion: () => false, loadLand: async () => [],
    now: () => NOW, deviceZone: () => "UTC",
    ...overrides,
  });
  document.body.append(view);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => view.querySelector<T>(s)!;
  const check = (name: string, on: boolean) => {
    const el = $<HTMLInputElement>('[name="' + name + '"]');
    el.checked = on;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const type = (name: string, value: string) => {
    const el = $<HTMLInputElement>('[name="' + name + '"]');
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const toStep3 = async () => {
    view.addPoint(start); view.addPoint(sea);
    await view.createRoute();
    view.goNext();
    type("wz-time", "2026-12-15T08:00");
    check("wz-weather", false);
    $<HTMLButtonElement>(".wz-next2").click();
    await tick();
    await tick();
  };
  return { document, Event, view, $, check, type, toStep3 };
}

test("Next on step 2 opens route options and calculates a weather-off timing estimate", async () => {
  let downloads = 0;
  let planned = 0;
  const ui = setup({
    download: async () => { downloads++; throw new Error("should not download"); },
    plan: async (grid, request) => {
      planned++;
      assert.equal(request.weather, "off");
      if (request.weather !== "off") throw new Error("expected weather off");
      assert.equal(request.speed, PROTOTYPE_SPEED_KN);
      assert.deepEqual(request.departure, { utc: "2026-12-15T08:00:00Z" });
      const hours = grid.routeNm / request.speed;
      return {
        weatherUsed: false as const,
        departureUtc: "2026-12-15T08:00:00.000Z",
        arrivalUtc: new Date(Date.UTC(2026, 11, 15, 8) + hours * hour).toISOString(),
        miles: grid.routeNm,
        legs: grid.legs.map(leg => ({ ...leg, hours: leg.nm / request.speed })),
      };
    },
  });
  await ui.toStep3();
  assert.equal(ui.view.step, 3);
  assert.equal(ui.$(".wz-step3").hidden, false);
  assert.equal(ui.$(".wz-step2").hidden, true);
  assert.match(ui.$(".wz-live").textContent!, /Step 3 of 3: Route options/);
  assert.equal(downloads, 0);
  assert.equal(planned, 1);
  assert.match(ui.$(".wz-defaults").textContent!, /constant 5 kn/);
  assert.match(ui.$(".wz-source").textContent!, /Weather routing off/);
  assert.equal(ui.view.querySelectorAll(".wz-option").length, 1);
  assert.match(ui.$(".wz-option").textContent!, /Timing estimate/);
  assert.match(ui.$(".wz-chart-title").textContent!, /Point of sail/);
  assert.ok(ui.$(".wz-mix-donut"));
  assert.match(ui.$(".wz-mix-donut-total").textContent!, /\d/);
  assert.ok(ui.$(".wz-mix-legend"));
  assert.doesNotMatch(ui.$(".wz-option").textContent!, /selected/i);
  assert.match(ui.$(".wz-s3-status").textContent!, /Timing estimate ready/);
  assert.equal(ui.$(".wz-s3-map-host").hidden, false);
  assert.equal(ui.view.querySelectorAll(".wz-options-map .wz-opt-track").length, 1);
  assert.ok(ui.view.results?.cards[0].positions && ui.view.results.cards[0].positions.length >= 2);
  assert.equal(ui.$<HTMLButtonElement>(".wz-compare-open").disabled, true, "need two options to compare");
});

test("weather routing on downloads a forecast then shows plan options, never simulation", async () => {
  let downloads = 0;
  const grid = await corridor(start, sea);
  const batch = fakeBatch(grid);
  const preferred = {
    departure: 8, arrival: 14, miles: grid.routeNm, peakWind: 16, peakWave: 0.9, motorHours: 0,
    legs: [{
      start: 8, end: 14, course: 320, endPoint: { row: grid.levels, lane: 4 },
      wind: 16, wave: 0.9, motorHours: 0,
      midpoint: { wind: 16, wave: 0.9, windFrom: 235, waveFrom: 250, period: 6 },
      current: { speed: 0.7, toward: 140 },
      opposition: { time: 11, component: 0.5, weather: {}, flow: { speed: 0.7, toward: 140 } },
    }],
  } as never;
  const alternate = {
    ...preferred, arrival: 15, miles: grid.routeNm + 1, peakWind: 12, peakWave: 0.7, motorHours: 1,
    legs: [{
      start: 8, end: 15, course: 300, endPoint: { row: Math.max(1, grid.levels - 1), lane: 3 },
      wind: 12, wave: 0.7, motorHours: 1,
      midpoint: { wind: 12, wave: 0.7, windFrom: 200, waveFrom: 190, period: 5 },
      current: { speed: 0.4, toward: 300 },
    }],
  } as never;
  const trackA = [start, { latitude: 39.1, longitude: 20.5 }, sea];
  const trackB = [start, { latitude: 39.2, longitude: 20.35 }, sea];
  const ui = setup({
    download: async (_points, _fetch, _now, directional, currents, ensemble, days) => {
      downloads++;
      assert.equal(directional, true);
      assert.equal(currents, true);
      assert.equal(ensemble, true);
      assert.equal(days, 5);
      return { forecasts: batch, serialized: "[]" };
    },
    plan: async (_grid, request) => {
      assert.equal(request.weather, "forecast");
      if (request.weather !== "forecast") throw new Error("expected forecast");
      assert.equal(request.batch, batch);
      assert.equal(request.windLimit, 25);
      assert.equal(request.waveLimit, 2);
      assert.equal(request.currents, true);
      return {
        weatherUsed: true as const,
        departureUtc: "2026-12-15T08:00:00.000Z",
        arrivalUtc: "2026-12-15T14:00:00.000Z",
        miles: grid.routeNm,
        route: preferred,
        plan: {
          preferred,
          options: [
            { label: "Earliest arrival", route: preferred },
            { label: "Lower wave exposure", route: alternate },
          ],
        },
        midnightUtc: "2026-12-15T00:00:00.000Z",
        horizonUtc: "2026-12-19T12:00:00.000Z",
        assess: () => [],
        highlights: () => [
          {
            option: {
              route: preferred,
              departureUtc: "2026-12-15T08:00:00.000Z",
              arrivalUtc: "2026-12-15T14:00:00.000Z",
              positions: trackA,
            },
            labels: ["Earliest arrival"],
            withinAllowance: true,
          },
          {
            option: {
              route: alternate,
              departureUtc: "2026-12-15T08:00:00.000Z",
              arrivalUtc: "2026-12-15T15:00:00.000Z",
              positions: trackB,
            },
            labels: ["Lower wave exposure"],
            withinAllowance: true,
          },
        ],
      };
    },
  });
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  ui.view.goNext();
  ui.type("wz-time", "2026-12-15T08:00");
  ui.check("wz-weather", true);
  ui.check("wz-currents", true);
  ui.$<HTMLButtonElement>(".wz-next2").click();
  await tick();
  await tick();
  assert.equal(ui.view.step, 3);
  assert.equal(downloads, 1);
  assert.equal(ui.view.querySelectorAll(".wz-option").length, 1, "details card shows only the map selection");
  assert.match(ui.$(".wz-option").textContent!, /Earliest arrival/);
  assert.doesNotMatch(ui.$(".wz-option").textContent!, /selected/i);
  assert.match(ui.$(".wz-source").textContent!, /downloaded forecast with currents/);
  assert.match(ui.$(".wz-horizon").textContent!, /2026-12-19 12:00 UTC/);
  assert.equal(ui.view.querySelector(".wz-pass-weather"), null);
  assert.match(ui.$(".wz-comfort-value").textContent!, /\d\s*\/\s*5|Insufficient data/);
  assert.match(ui.$(".wz-comfort").textContent!, /HR38|coverage|Insufficient/i);
  const titles = Array.from(ui.view.querySelectorAll(".wz-chart-title"), el => el.textContent);
  assert.deepEqual(titles, ["Point of sail", "Wave direction", "Wave height", "Wind", "Current"]);
  assert.match(ui.view.querySelectorAll(".wz-chart-block")[1].textContent!, /Head seas|Beam seas|Quartering seas|Following seas/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-total")[1].textContent!, /0\.9 m/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-sub")[0].textContent!, /min 6 s/);
  assert.match(ui.view.querySelectorAll(".wz-chart-block")[2].textContent!, /0–0\.5 m|0\.5–1 m|1–1\.5 m|1\.5–2 m|2\+ m/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-total")[2].textContent!, /\d+\.\d%/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-sub")[1].textContent!, /steep/);
  assert.match(ui.view.querySelectorAll(".wz-chart-block")[3].textContent!, /Light 0–10 kn|Moderate 10–20 kn|Strong 20–30 kn|Gale 30\+ kn/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-total")[3].textContent!, /16 kn/);
  assert.match(ui.view.querySelectorAll(".wz-chart-block")[4].textContent!, /Head current|Tail current|Cross current/);
  assert.match(ui.view.querySelectorAll(".wz-chart-block")[4].textContent!, /\d+%/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-total")[4].textContent!, /0\.7 kn/);
  assert.match(ui.view.querySelectorAll(".wz-mix-donut-sub")[2].textContent!, /0\.5 kn vs wind/);
  assert.match(ui.view.querySelectorAll(".wz-chart-block")[0].textContent!, /\d+%/);
  assert.ok(ui.view.results?.cards[0].mapPaint?.current.some(s => s.emphasis));
  assert.ok(ui.view.results?.cards[0].mapPaint?.waveHeight.length);
  // Colour-mode toggles only (exclude wind/wave overlay toggles which share wz-map-toggle).
  const colorToggle = (label: string) =>
    ui.view.querySelector<HTMLButtonElement>(`.wz-map-toggle[aria-label*="${label}"]` +
      `:not(.wz-wind-barb-toggle):not(.wz-wave-mark-toggle)`)!;
  const toggles = ui.view.querySelectorAll<HTMLButtonElement>(
    ".wz-map-toggle:not(.wz-wind-barb-toggle):not(.wz-wave-mark-toggle)",
  );
  assert.equal(toggles.length, 5, "five colour modes");
  assert.equal(
    ui.view.querySelectorAll(".wz-map-toggle").length, 7,
    "five colour modes + wind arrows + wave marks",
  );
  assert.equal(toggles[0].getAttribute("aria-pressed"), "false");
  assert.ok(ui.view.results?.cards[0].mapPaint?.sail.length);
  assert.ok(ui.view.results?.cards[0].mapPaint?.windBarbs.length);
  assert.ok(ui.view.results?.cards[0].mapPaint?.waveMarks.length);
  assert.ok(ui.view.querySelector(".wz-wind-barb-toggle"));
  assert.ok(ui.view.querySelector(".wz-wave-mark-toggle"));
  const overlayBar = ui.$(".wz-map-overlays");
  assert.ok(overlayBar);
  assert.equal(overlayBar.querySelectorAll(".wz-overlay-toggle").length, 7);
  assert.match(overlayBar.textContent!, /Point of sail/);
  assert.match(overlayBar.textContent!, /Wind arrows/);
  assert.match(overlayBar.textContent!, /Wave arrows/);
  // Weather results default wind + wave arrows on for the SVG options map.
  assert.equal(ui.$(".wz-overlay-barbs").getAttribute("aria-pressed"), "true");
  assert.equal(ui.$(".wz-overlay-waves").getAttribute("aria-pressed"), "true");
  assert.ok(ui.view.querySelectorAll(".wz-wind-arrow").length >= 1);
  assert.ok(ui.view.querySelectorAll(".wz-wave-mark-wrap").length >= 1);
  assert.match(ui.$(".wz-options-map .wz-hint").textContent!, /wind arrows/);
  assert.match(ui.$(".wz-options-map .wz-hint").textContent!, /wave arrows/);
  toggles[0].click();
  assert.match(colorToggle("Point of sail").getAttribute("aria-label")!, /Hide Point of sail on map/);
  assert.equal(colorToggle("Point of sail").getAttribute("aria-pressed"), "true");
  assert.ok(ui.view.querySelectorAll(".wz-opt-seg").length >= 1);
  assert.match(ui.$(".wz-options-map .wz-hint").textContent!, /Point of sail on map/);
  assert.ok(ui.view.querySelectorAll(".wz-wind-arrow").length >= 1, "colour mode keeps default wind arrows");
  toggles[0].click();
  assert.equal(colorToggle("Point of sail").getAttribute("aria-pressed"), "false");
  assert.equal(ui.view.querySelectorAll(".wz-opt-seg").length, 0);
  toggles[2].click();
  assert.match(colorToggle("Wave height").getAttribute("aria-label")!, /Hide Wave height on map/);
  assert.ok(ui.view.querySelectorAll(".wz-opt-seg").length >= 1);
  assert.match(ui.$(".wz-options-map .wz-hint").textContent!, /Wave height on map/);
  toggles[2].click();
  assert.equal(colorToggle("Wave height").getAttribute("aria-pressed"), "false");
  ui.$<HTMLButtonElement>(".wz-wave-mark-toggle").click();
  assert.match(ui.$(".wz-wave-mark-toggle").getAttribute("aria-label")!, /Show wave height marks/);
  assert.equal(ui.view.querySelectorAll(".wz-wave-mark-wrap").length, 0);
  ui.$<HTMLButtonElement>(".wz-wave-mark-toggle").click();
  assert.match(ui.$(".wz-wave-mark-toggle").getAttribute("aria-label")!, /Hide wave height marks/);
  assert.ok(ui.view.querySelectorAll(".wz-wave-mark-wrap").length >= 1);
  assert.equal(ui.view.querySelectorAll(".wz-opt-seg").length, 0, "wave marks alone do not colour the track");
  ui.$<HTMLButtonElement>(".wz-wind-barb-toggle").click();
  assert.match(ui.$(".wz-wind-barb-toggle").getAttribute("aria-label")!, /Show wind arrows/);
  assert.equal(ui.view.querySelectorAll(".wz-wind-arrow").length, 0);
  ui.$<HTMLButtonElement>(".wz-wind-barb-toggle").click();
  assert.match(ui.$(".wz-wind-barb-toggle").getAttribute("aria-label")!, /Hide wind arrows/);
  assert.ok(ui.view.querySelectorAll(".wz-wind-arrow").length >= 1);
  assert.equal(ui.view.querySelectorAll(".wz-opt-seg").length, 0, "arrows alone do not colour the track");
  toggles[4].click();
  assert.match(colorToggle("Current").getAttribute("aria-label")!, /Hide Current on map/);
  assert.ok(ui.view.querySelector(".wz-opt-seg-emphasis"));
  assert.match(ui.$(".wz-options-map .wz-hint").textContent!, /Current on map/);
  assert.match(ui.$(".wz-options-map .wz-hint").textContent!, /wind against current/);
  toggles[4].click();
  assert.equal(colorToggle("Current").getAttribute("aria-pressed"), "false");
  assert.equal(ui.$(".wz-s3-map-host").hidden, false);
  assert.equal(ui.view.querySelectorAll(".wz-options-map .wz-opt-track").length, 2);
  assert.equal(ui.view.querySelectorAll(".wz-options-map .wz-opt-label").length, 2);
  assert.doesNotMatch(ui.$(".wz-options-map .wz-hint").textContent!, /selected|solid track/i);
  assert.deepEqual(ui.view.results?.cards[0].positions, trackA);
  assert.equal(ui.$(".wz-option").getAttribute("data-option"), "opt-0");
  const compareBtn = ui.$<HTMLButtonElement>(".wz-compare-open");
  assert.equal(compareBtn.disabled, false);
  compareBtn.click();
  assert.equal(ui.$(".wz-compare").hidden, false);
  assert.equal(ui.$(".wz-s3-main").hidden, true);
  assert.ok(ui.$(".wz-cmp-table"));
  assert.match(ui.$(".wz-cmp-table").textContent!, /Point of sail/);
  assert.match(ui.$(".wz-cmp-table").textContent!, /Peak wave/);
  assert.ok(ui.view.querySelector(".wz-cmp-bar-fill"));
  ui.$<HTMLButtonElement>(".wz-cmp-option[data-option='opt-1']").click();
  assert.equal(ui.$(".wz-option").getAttribute("data-option"), "opt-1");
  assert.match(ui.$(".wz-cmp-option-on").textContent!, /Lower wave exposure/);
  ui.$<HTMLButtonElement>(".wz-cmp-close").click();
  assert.equal(ui.$(".wz-compare").hidden, true);
  assert.equal(ui.$(".wz-s3-main").hidden, false);
  assert.equal(ui.$(".wz-option").getAttribute("data-option"), "opt-1");
  assert.match(ui.$(".wz-option").textContent!, /Lower wave exposure/);
  assert.equal(ui.view.querySelector(".wz-opt-track.wz-opt-selected")?.getAttribute("data-option"), "opt-1");
});

test("leave anytime downloads weather, compares the window, and does not call exact plan", async () => {
  const grid = await corridor(start, sea);
  const batch = fakeBatch(grid);
  let downloads = 0, planned = 0, compared = 0;
  const preferred = {
    departureUtc: "2026-12-15T09:00:00.000Z", arrivalUtc: "2026-12-15T15:00:00.000Z",
    durationMinutes: 360, polarSource: "example" as const,
    route: {
      miles: grid.routeNm, peakWind: 14, peakWave: 0.8, motorHours: 0, departure: 9, arrival: 15,
      legs: [{ endPoint: { row: grid.levels, lane: 4 }, wind: 14, wave: 0.8 }],
    } as never,
  };
  const ui = setup({
    download: async () => { downloads++; return { forecasts: batch, serialized: "[]" }; },
    plan: async () => { planned++; throw new Error("exact planPassage should not run for leave-anytime"); },
    compare: async (_grid, request) => {
      compared++;
      assert.equal(request.weather, "forecast");
      assert.deepEqual(request.window, {
        earliest: { utc: "2026-12-15T08:00:00Z" },
        latest: { utc: "2026-12-16T08:00:00Z" },
      });
      assert.equal(request.stepMinutes, 60);
      assert.equal(request.batch, batch);
      return {
        status: "compared" as const, stepMinutes: 60, horizonUtc: "2026-12-19T12:00:00.000Z",
        preferred, earliest: preferred, fastest: preferred, gentlest: preferred,
        slots: [
          { departureUtc: "2026-12-15T08:00:00.000Z", status: "no-passage" as const },
          { departureUtc: "2026-12-15T09:00:00.000Z", status: "available" as const },
        ],
      };
    },
  });
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  ui.view.goNext();
  const radio = (name: string, value: string) => {
    const el = ui.$<HTMLInputElement>('[name="' + name + '"][value="' + value + '"]');
    el.checked = true;
    el.dispatchEvent(new ui.Event("change", { bubbles: true }));
  };
  radio("wz-timing", "window");
  ui.type("wz-earliest", "2026-12-15T08:00");
  ui.type("wz-latest", "2026-12-16T08:00");
  assert.equal(ui.view.settings.timingMode, "window");
  assert.equal(ui.view.settings.weather, true);
  ui.$<HTMLButtonElement>(".wz-next2").click();
  await tick();
  await tick();
  assert.equal(ui.view.step, 3);
  assert.equal(downloads, 1);
  assert.equal(planned, 0);
  assert.equal(compared, 1);
  assert.equal(ui.view.querySelectorAll(".wz-option").length, 1);
  assert.match(ui.$(".wz-option").textContent!, /Preferred/);
  assert.match(ui.$(".wz-source").textContent!, /Leave-anytime comparison/);
  assert.match(ui.$(".wz-s3-status").textContent!, /Compared leave window/);
});

test("leave-anytime with no feasible slots shows why samples failed", async () => {
  const grid = await corridor(start, sea);
  const batch = fakeBatch(grid);
  const ui = setup({
    download: async () => ({ forecasts: batch, serialized: "[]" }),
    plan: async () => { throw new Error("exact plan should not run"); },
    compare: async () => ({
      status: "unavailable" as const, stepMinutes: 60, horizonUtc: "2026-12-19T12:00:00.000Z",
      slots: [
        { departureUtc: "2026-12-15T08:00:00.000Z", status: "no-passage" as const, reasons: ["waves"] as const },
        { departureUtc: "2026-12-15T09:00:00.000Z", status: "no-passage" as const, reasons: ["wind"] as const },
        { departureUtc: "2026-12-15T10:00:00.000Z", status: "beyond-forecast" as const },
      ],
    }),
  });
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  ui.view.goNext();
  const radio = (name: string, value: string) => {
    const el = ui.$<HTMLInputElement>('[name="' + name + '"][value="' + value + '"]');
    el.checked = true;
    el.dispatchEvent(new ui.Event("change", { bubbles: true }));
  };
  radio("wz-timing", "window");
  ui.type("wz-earliest", "2026-12-15T08:00");
  ui.type("wz-latest", "2026-12-15T10:00");
  ui.$<HTMLButtonElement>(".wz-next2").click();
  await tick();
  await tick();
  assert.equal(ui.view.querySelectorAll(".wz-option").length, 0);
  assert.match(ui.$(".wz-empty").textContent!, /No sampled leave time met the limits/);
  assert.match(ui.$(".wz-diag").textContent!, /0 of 3/);
  assert.match(ui.$(".wz-diag").textContent!, /wave limit/);
  assert.match(ui.$(".wz-diag").textContent!, /wind limit/);
  assert.match(ui.$(".wz-diag").textContent!, /beyond downloaded forecast/);
  assert.match(ui.$(".wz-diag").textContent!, /Examples:/);
});

test("a schedule failure is shown and does not fall back to simulation", async () => {
  const grid = await corridor(start, sea);
  const ui = setup({
    download: async () => ({ forecasts: fakeBatch(grid), serialized: "[]" }),
    plan: async () => { throw new ScheduleError("no-passage", "No evaluated departure met the passage limits and time window."); },
  });
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  ui.view.goNext();
  ui.type("wz-time", "2026-12-15T08:00");
  ui.check("wz-weather", true);
  ui.$<HTMLButtonElement>(".wz-next2").click();
  await tick();
  await tick();
  assert.equal(ui.view.querySelectorAll(".wz-option").length, 0);
  assert.match(ui.$(".wz-s3-status").textContent!, /No evaluated departure/);
  assert.equal(ui.view.results, undefined);
});

test("step 3 shows a progress indicator while weather downloads and routes calculate", async () => {
  const grid = await corridor(start, sea);
  const batch = fakeBatch(grid);
  let releaseDownload!: () => void;
  const downloadGate = new Promise<void>(resolve => { releaseDownload = resolve; });
  let releasePlan!: () => void;
  const planGate = new Promise<void>(resolve => { releasePlan = resolve; });
  const preferred = {
    departure: 8, arrival: 14, miles: grid.routeNm, peakWind: 14, peakWave: 0.8, motorHours: 0,
    legs: [{
      start: 8, end: 14, course: 320, endPoint: { row: grid.levels, lane: 4 },
      wind: 14, wave: 0.8, motorHours: 0,
      midpoint: { wind: 14, wave: 0.8, windFrom: 220, waveFrom: 240, period: 6 },
    }],
  } as never;
  const ui = setup({
    download: async () => {
      await downloadGate;
      return { forecasts: batch, serialized: "[]" };
    },
    plan: async () => {
      await planGate;
      return {
        weatherUsed: true as const,
        departureUtc: "2026-12-15T08:00:00.000Z",
        arrivalUtc: "2026-12-15T14:00:00.000Z",
        miles: grid.routeNm,
        route: preferred,
        plan: { preferred, options: [{ label: "Earliest arrival", route: preferred }] },
        midnightUtc: "2026-12-15T00:00:00.000Z",
        horizonUtc: "2026-12-19T12:00:00.000Z",
        assess: () => [],
        highlights: () => [{
          option: {
            route: preferred,
            departureUtc: "2026-12-15T08:00:00.000Z",
            arrivalUtc: "2026-12-15T14:00:00.000Z",
            positions: [start, sea],
          },
          labels: ["Earliest arrival"],
          withinAllowance: true,
        }],
      };
    },
  });
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  ui.view.goNext();
  ui.type("wz-time", "2026-12-15T08:00");
  ui.check("wz-weather", true);
  ui.$<HTMLButtonElement>(".wz-next2").click();
  await tick();
  assert.equal(ui.view.step, 3);
  assert.equal(ui.$(".wz-progress").hidden, false);
  assert.equal(ui.$(".wz-step3").getAttribute("aria-busy"), "true");
  assert.equal(ui.$('[data-phase="weather"]').dataset.state, "current");
  assert.match(ui.$(".wz-s3-status").textContent!, /Downloading/);
  releaseDownload();
  await tick();
  await tick();
  assert.equal(ui.$('[data-phase="weather"]').dataset.state, "done");
  assert.equal(ui.$('[data-phase="route"]').dataset.state, "current");
  assert.match(ui.$(".wz-s3-status").textContent!, /Calculating/);
  releasePlan();
  await tick();
  await tick();
  assert.equal(ui.$(".wz-progress").hidden, true);
  assert.equal(ui.$(".wz-step3").getAttribute("aria-busy"), "false");
  assert.match(ui.$(".wz-s3-status").textContent!, /route option/);
});

test("Back from step 3 keeps settings and cancels an in-flight calculation", async () => {
  let aborted = false;
  const ui = setup({
    plan: async (_grid, request) => {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 50);
        request.signal?.addEventListener("abort", () => {
          aborted = true;
          clearTimeout(timer);
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
      return {
        weatherUsed: false as const,
        departureUtc: "2026-12-15T08:00:00.000Z",
        arrivalUtc: "2026-12-15T12:00:00.000Z",
        miles: 20,
        legs: [{ nm: 20, hours: 4 }],
      };
    },
  });
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  ui.view.goNext();
  ui.type("wz-time", "2026-12-15T08:00");
  ui.check("wz-weather", false);
  ui.$<HTMLButtonElement>(".wz-next2").click();
  assert.equal(ui.view.step, 3);
  ui.$<HTMLButtonElement>(".wz-back3").click();
  await tick();
  assert.equal(ui.view.step, 2);
  assert.equal(ui.view.settings.local, "2026-12-15T08:00");
  assert.equal(aborted, true);
});
