import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { cacheAge, hour, type Forecast } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import {
  conditionsAt, crestSpacing, heading, particleSpeed, plannedAt, sectionConditions, toward, weatherPassage, type WeatherPassage,
} from "../src/voyage-weather-animation.ts";
import { crestLines, ribbon, waveText, windText } from "../src/voyage-weather-animation-view.ts";
import { renderVoyageWizard } from "../src/voyage-wizard-view.ts";

const T0 = Date.UTC(2026, 11, 14, 10);
type Hourly = (i: number) => number | null;
const series = (f: Hourly) => new Map(Array.from({ length: 48 }, (_, i) => [T0 + i * hour, f(i)]));
function cell(latitude: number, longitude: number, v: { wind?: Hourly; from?: Hourly; wave?: Hourly; waveFrom?: Hourly; period?: Hourly } = {}): Forecast {
  const at = { latitude, longitude };
  return { retrieved: T0,
    wind: { ...at, values: series(v.wind ?? (() => 12)), direction: series(v.from ?? (() => 270)) },
    waves: { ...at, values: series(v.wave ?? (() => 1)), direction: series(v.waveFrom ?? (() => 300)), period: series(v.period ?? (() => 6)) } };
}
const A = { latitude: 39, longitude: 20 }, B = { latitude: 39.1, longitude: 20 }, C = { latitude: 39.1, longitude: 20.1 };
const leg = (start: number, end: number, motorHours = 0) => ({ start, end, course: 0, motorHours });
/** Leaves 12:00, turns for six minutes at B, arrives 15:00. */
const card = { positions: [A, B, C], sailplanLegs: [leg(12, 13.5), leg(13.6, 15, 1.4)], leaveUtc: "2026-12-14T12:00:00Z" };
function bind(forecasts: Forecast[], c: typeof card = card): WeatherPassage {
  const result = weatherPassage(c, forecasts);
  assert.ok(result.ok, result.ok ? "" : result.reason);
  return result.passage;
}

test("field: missing values stay unknown and separate, and a known calm is not missing", () => {
  const p = bind([cell(39, 20, { wind: () => 0, period: () => null, waveFrom: () => null })]);
  const c = conditionsAt(p, A, T0 + 2 * hour);
  assert.deepEqual(c, { windKn: 0, windFromDeg: 270, waveM: 1, waveFromDeg: null, periodS: null, gust: null });
  assert.match(windText(c), /^Wind 0 kn from 270°T · gusts unknown$/);
  assert.equal(waveText(c), "Waves 1.0 m (direction unknown) · period unknown");
  const none = conditionsAt(bind([cell(39, 20, { wind: i => (i === 3 ? null : 9) })]), A, T0 + 2.5 * hour);
  assert.equal(none.windKn, null, "nothing is filled in beside a missing hour");
  assert.equal(windText(none), "Wind unknown");
});

test("field: directions cross north the short way, and opposite directions are unknown", () => {
  const north = bind([cell(39, 20, { from: i => (i % 2 ? 1 : 359) })]);
  const d = conditionsAt(north, A, T0 + 2.5 * hour).windFromDeg!;
  assert.ok(d < .01 || d > 359.99, String(d));
  assert.equal(conditionsAt(bind([cell(39, 20, { from: i => (i % 2 ? 180 : 0) })]), A, T0 + 2.5 * hour).windFromDeg, null);
});

test("field: a place too far from any forecast cell, or a time past the forecast, is unknown", () => {
  const p = bind([cell(39, 20)]);
  assert.equal(conditionsAt(p, { latitude: 39.5, longitude: 20 }, T0 + 2 * hour).windKn, null);
  assert.equal(conditionsAt(p, A, T0 + 60 * hour).waveM, null);
});

test("field: a gust belongs to the hour that contains the time", () => {
  const f = cell(39, 20);
  f.gust = { latitude: 39, longitude: 20, values: series(i => 20 + i), quality: "known", interval: "preceding-hour-maximum", unit: "kn",
    retrieved: T0, source: "x", modelIssueTime: "unknown", nativeResolution: "unknown" };
  assert.deepEqual(conditionsAt(bind([f]), A, T0 + 2.25 * hour).gust, { kn: 23, endMs: T0 + 3 * hour });
});

test("time: encounter gives each part its own hour, one-time mode gives every part the same hour", () => {
  const p = bind([cell(39.05, 20.03, { wind: i => i })]);
  const encounter = sectionConditions(p, "encounter", 0).map(c => c.windKn!);
  assert.ok(encounter.every((v, i) => i === 0 || v > encounter[i - 1]));
  assert.ok(encounter[0] >= 2 && encounter.at(-1)! <= 5);
  assert.deepEqual([...new Set(sectionConditions(p, "forecast", T0 + 7 * hour).map(c => c.windKn))], [7]);
});

test("time: the boat waits out a turn, and is nowhere before departure or after arrival", () => {
  const p = bind([cell(39, 20)]);
  const at = (h: number) => plannedAt(p, Date.UTC(2026, 11, 14) + h * hour);
  assert.deepEqual([at(11.99), at(15.01)], [null, null]);
  assert.deepEqual(at(12)!.point, A);
  assert.ok(Math.abs(at(12.75)!.point.latitude - 39.05) < 1e-9);
  assert.deepEqual([at(13.55)!.stationary, at(13.55)!.point], [true, B]);
  assert.equal(at(14)!.propulsion, "engine");
  assert.deepEqual(at(15)!.point, C);
});

test("binding: incomplete timing, mixed downloads and no forecast are refused with a reason", () => {
  const reason = (c: typeof card | undefined, f: Forecast[] | undefined) => { const r = weatherPassage(c, f); return r.ok ? "" : r.reason; };
  assert.match(reason(card, undefined), /No forecast/);
  assert.match(reason({ ...card, positions: [A, B] }, [cell(39, 20)]), /complete timing/);
  assert.match(reason({ ...card, sailplanLegs: [leg(12, 13), leg(12.5, 14)] }, [cell(39, 20)]), /complete timing/);
  assert.match(reason(card, [cell(39, 20), { ...cell(39.1, 20), retrieved: T0 + 1 }]), /belong together/);
  assert.match(reason(card, [cell(39, 20, { wind: () => null, wave: () => null })]), /no usable hours/);
  assert.equal(bind([cell(39, 20)]).expiresAt, T0 + cacheAge);
});

test("drawing: weather moves away from where it comes from, longer periods are wider, calm does not move", () => {
  assert.equal(toward(270), 90);
  assert.ok(heading(toward(270)).x > .99 && heading(toward(0)).y > .99);
  const gaps = [1, 4, 8, 12, 30].map(crestSpacing);
  assert.ok(gaps.every((g, i) => i === 0 || g > gaps[i - 1] || g === 40));
  assert.ok(gaps[1] < gaps[2] && gaps[2] < gaps[3]);
  assert.deepEqual([particleSpeed(0), particleSpeed(10) < particleSpeed(20)], [0, true]);
});

test("drawing: crests lie across the travel direction, are evenly spaced and move with the waves", () => {
  const quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }] as Parameters<typeof crestLines>[0];
  const lines = crestLines(quad, { x: 0, y: 0 }, { x: 1, y: 0 }, 20, -.25);
  assert.deepEqual(lines.map(([a, b]) => [a.x, b.x].map(Math.round)), [[5, 5], [25, 25], [45, 45], [65, 65], [85, 85]]);
  const later = crestLines(quad, { x: 0, y: 0 }, { x: 1, y: 0 }, 20, -.35);
  assert.ok(later[0][0].x > lines[0][0].x, "time lowers the phase, so the crest advances");
});

test("drawing: neighbouring ribbon pieces share an edge, and a sharp turn gets a corner instead of a fold", () => {
  const sharp = ribbon([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 10, y: 30 }], 10);
  assert.deepEqual(sharp.corners, [1]);
  assert.deepEqual(sharp.quads[0], [{ x: 0, y: 10 }, { x: 50, y: 10 }, { x: 50, y: -10 }, { x: 0, y: -10 }]);
  const { quads, corners } = ribbon([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 20 }]);
  assert.deepEqual(corners, []);
  for (let i = 1; i < quads.length; i++) assert.deepEqual([quads[i][0], quads[i][3]], [quads[i - 1][1], quads[i - 1][2]]);
  assert.ok(quads.flat().every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 200 && Math.abs(p.y) < 200));
});

// ---- In the real planner page, with a stand-in forecast and no network ----

const NOW = T0 + 20 * 60_000;
const settle = async (done: () => boolean) => { for (let i = 0; i < 200 && !done(); i++) await new Promise(r => setTimeout(r, 10)); };
async function planned(weather = true) {
  const { document, Event } = parseHTML("<html></html>");
  let clock = NOW, downloads = 0;
  const view = renderVoyageWizard(document, {
    timers: { set: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number, clear: (id: unknown) => clearTimeout(id as never) },
    reducedMotion: () => false, loadLand: async () => [], now: () => clock, deviceZone: () => "UTC",
    download: async (points: { latitude: number; longitude: number }[]) => {
      downloads++;
      return { forecasts: points.map(p => cell(p.latitude, p.longitude, { wind: i => 10 + i / 10 })), serialized: "[]" };
    },
  } as Parameters<typeof renderVoyageWizard>[1]);
  document.body.append(view);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => view.querySelector<T>(s)!;
  const fire = (s: string, type: string, value?: string | boolean) => {
    const e = $<HTMLInputElement>(s);
    if (e.tagName === "SELECT") for (const o of e.querySelectorAll("option")) (o as HTMLOptionElement).selected = o.getAttribute("value") === value;
    else if (typeof value === "boolean") e.checked = value; else if (value !== undefined) e.value = value;
    e.dispatchEvent(new Event(type, { bubbles: true }));
  };
  view.addPoint({ latitude: 38.93, longitude: 20.68 });
  view.addPoint({ latitude: 39.13, longitude: 20.5 });
  await view.createRoute();
  view.goNext();
  fire('[name="wz-time"]', "input", "2026-12-14T14:00");
  fire('[name="wz-weather"]', "change", weather);
  fire('[name="wz-currents"]', "change", false);
  $(".wz-next2").click();
  await settle(() => !!view.results?.cards.length);
  return { view, $, fire, downloads: () => downloads, later: (ms: number) => { clock += ms; } };
}
const pick = (ui: Awaited<ReturnType<typeof planned>>, layer: string) => ui.$('[data-layer="' + layer + '"]').click();

test("planner: a moving layer replaces the arrows and brings them back, without changing the results", async () => {
  const ui = await planned();
  const before = structuredClone(ui.view.results!.cards.map(c => [c.id, c.selected, c.leaveUtc, c.arriveUtc, c.miles]));
  assert.ok(ui.view.querySelectorAll(".wz-wind-arrow").length, "arrows are the starting point");
  assert.equal(ui.$(".wz-av-body").hidden, true);
  pick(ui, "combined");
  assert.equal(ui.view.querySelectorAll(".wz-wind-arrow, .wz-wave-mark").length, 0);
  assert.equal(ui.$(".wz-weather-canvas").hidden, false);
  assert.ok(ui.view.querySelectorAll(".wz-weather-label").length);
  assert.match(ui.$(".wz-av-values").textContent!, /^At the boat: Wind \d+ kn from 270°T · gusts unknown · Waves 1\.0 m from 300°T · period 6 s\.$/);
  assert.match(ui.$(".wz-av-note").textContent!, /colours are from different times/);
  assert.match(ui.$(".wz-av-legend").textContent!, /Wave height/);
  pick(ui, "wind");
  assert.match(ui.$(".wz-av-legend").textContent!, /Sustained wind/);
  pick(ui, "off");
  assert.ok(ui.view.querySelectorAll(".wz-wind-arrow").length && ui.view.querySelectorAll(".wz-wave-mark").length);
  assert.equal(ui.view.querySelector(".wz-yacht")!.innerHTML, "");
  assert.deepEqual(ui.view.results!.cards.map(c => [c.id, c.selected, c.leaveUtc, c.arriveUtc, c.miles]), before);
});

test("planner: the time slider moves the boat, names the time, and never downloads", async () => {
  const ui = await planned();
  pick(ui, "waves");
  assert.match(ui.$(".wz-av-when").textContent!, /^Mon 14 Dec 14:00 UTC .* planned position/);
  const start = ui.view.querySelector(".wz-yacht")!.getAttribute("transform");
  ui.$(".wz-av-next").click();
  assert.match(ui.$(".wz-av-when").textContent!, /^Mon 14 Dec 15:00 UTC/);
  assert.notEqual(ui.view.querySelector(".wz-yacht")!.getAttribute("transform"), start);
  ui.fire(".wz-av-mode", "change", "forecast");
  assert.match(ui.$(".wz-av-note").textContent!, /this one time/);
  ui.fire(".wz-av-time", "input", "0");
  assert.match(ui.$(".wz-av-when").textContent!, /before planned departure/);
  assert.match(ui.$(".wz-av-values").textContent!, /not on the route at this time/);
  assert.equal(ui.view.querySelector(".wz-yacht")!.innerHTML, "", "no boat outside the plan");
  assert.equal(ui.downloads(), 1);
});

test("planner: an expired forecast clears the moving weather and says why", async () => {
  const ui = await planned();
  pick(ui, "wind");
  ui.later(cacheAge);
  pick(ui, "waves");
  assert.equal(ui.$(".wz-weather-canvas").hidden, true);
  assert.equal(ui.view.querySelectorAll(".wz-weather-label").length, 0);
  assert.match(ui.$(".wz-av-why").textContent!, /forecast expired/);
  assert.ok(ui.$<HTMLButtonElement>('[data-layer="wind"]').disabled);
});

test("planner: a timing-only route offers no moving weather", async () => {
  const ui = await planned(false);
  assert.match(ui.$(".wz-av-why").textContent!, /No forecast was used/);
  assert.ok(ui.$<HTMLButtonElement>('[data-layer="combined"]').disabled);
  assert.equal(ui.downloads(), 0);
});

test("isolation: the layer cannot request, store or reach alarms", () => {
  for (const file of ["voyage-weather-animation.ts", "voyage-weather-animation-view.ts"]) {
    const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|signalk|alarm-|downloadBatch/i, file);
  }
});
