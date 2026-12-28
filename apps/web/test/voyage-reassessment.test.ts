import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { bench, start } from "./maplibre-bench.ts";
import { cacheAge, hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { renderResultsStep, defaultResultsDeps } from "../src/voyage-wizard-results-view.ts";
import { desktopReassessment, reassessPassage } from "../src/voyage-reassessment.ts";
import { reviewPanel } from "../src/voyage-reassessment-view.ts";

const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });

async function setup(window = false, currents = false) {
  const b = bench();
  const { document } = parseHTML("<html></html>");
  let allowed = true, wind = 10, plans = 0;
  const loader = desktopWeather({
    experimentalGusts: true, now: b.now, consent: () => allowed, note() {}, budget: async () => "",
    storage: { getItem: () => null, setItem() {} } as unknown as Storage,
    request: async (url, init) => {
      const cells = await (await b.request(url, init)).json();
      for (const cell of cells) {
        cell.hourly.wind_speed_10m.fill(wind);
        if (String(url).includes("ocean_current")) {
          cell.hourly_units.ocean_current_velocity = "kn";
          cell.hourly_units.ocean_current_direction = "°";
          cell.hourly.ocean_current_velocity = cell.hourly.time.map(() => .1);
          cell.hourly.ocean_current_direction = cell.hourly.time.map(() => 90);
        }
      }
      return Response.json(cells);
    },
  });
  const binding = desktopReassessment(loader);
  const deps = { ...defaultResultsDeps(), ...binding.deps };
  const view = renderResultsStep(document, { ...deps, loadLand: async () => [], now: b.now,
    plan(...args) { plans++; return deps.plan(...args); },
    compare(...args) { plans++; return deps.compare(...args); },
  }, { weather: binding.deps.desktopWeather });
  view.enter({ settings: { ...defaultSettings(b.now(), "UTC"), mode: "motor", currents, ensemble: false,
    maxWindKn: "25", maxWaveM: "5", local: "2026-12-19T08:00", timingMode: window ? "window" : "exact",
    localEnd: "2026-12-19T08:15" }, grid });
  for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  const selected = () => binding.selected(view.summary?.cards.find(c => c.selected));
  const passage = selected();
  assert.ok(passage?.route && passage.context, view.status);
  const panel = reviewPanel(document, selected, b.now);
  view.onChange(panel.sync);
  const original = view.summary;
  return { b, view, passage, panel, original, binding, plans: () => plans,
    setWind(value: number) { wind = value; }, deny() { allowed = false; } };
}

for (const window of [false, true]) test("desktop refresh keeps plan and compares " + (window ? "window" : "exact") + " selection", async () => {
  const { b, view, panel, original, plans, setWind, deny, passage: { weather: originalWeather } } = await setup(window);
  const calls = b.calls();
  assert.ok(panel.element.hidden);
  panel.sync();
  assert.equal(b.calls(), calls);
  b.advance(60000);
  setWind(13);
  await panel.refresh();
  assert.equal(b.calls(), calls * 2);
  assert.equal(view.summary, original);
  assert.equal(plans(), 1);
  assert.equal(panel.element.dataset.status, "review", panel.element.textContent);
  assert.match(panel.element.textContent!, /Prior plan/);
  assert.match(panel.element.textContent!, /Peak wind \(kn\)10\.013\.0\+3\.0/);
  assert.match(panel.element.textContent!, /Material deterioration/);
  assert.equal(originalWeather.forecasts[0].wind.values.get(start), 10);
  deny();
  await panel.refresh();
  assert.equal(b.calls(), calls * 2);
  assert.equal(panel.element.dataset.status, "not-assessed");
  assert.doesNotMatch(panel.element.textContent!, /\+3\.0/);
  assert.equal(view.summary, original);
  panel.expire();
  assert.match(panel.element.textContent!, /Prior plan.*expired/);
});

test("incomplete or incompatible revisions cannot clear the selected passage", async () => {
  const { b, passage } = await setup();
  b.advance(60000);
  const revision = await passage.weather.refreshForReview!(new AbortController().signal);
  const run = (now = b.now()) => reassessPassage(passage, revision, now);
  assert.equal(run().status, "no-change", run().reason);
  for (const source of ["retained", "cached"] as const)
    assert.equal(reassessPassage(passage, { ...revision, source }, b.now()).status, "not-assessed");
  assert.equal(run(start + cacheAge).status, "not-assessed");
  assert.equal(run(start).status, "not-assessed");
  assert.equal(reassessPassage(passage, passage.weather, b.now()).status, "not-assessed");
  for (const cell of revision.forecasts) {
    cell.gust!.values.set(start + 9 * hour, null);
    cell.gust!.quality = "partial";
  }
  assert.equal(run().status, "not-assessed");
  assert.equal(run().next?.complete, false);
  const first = revision.forecasts[0];
  const source = first.gust!.source;
  first.gust!.source = "different route";
  assert.equal(run().status, "not-assessed");
  first.gust!.source = source;
  const big = new Map(Array.from({ length: 121 }, (_, i) => [start + i * hour, 1] as const));
  Object.defineProperty(big, Symbol.iterator, { value() { assert.fail("iterated oversized map"); } });
  first.wind.values = big;
  assert.equal(run().status, "not-assessed");
  revision.forecasts = Array(50000);
  assert.equal(run().status, "not-assessed");
});

test("stress-only breach survives repeated failed refreshes without a fabricated peak", async () => {
  const { b, panel, setWind } = await setup();
  setWind(16);
  b.advance(60000);
  await panel.refresh();
  assert.match(panel.element.textContent!, /Sustained wind \+10 kn.*Wind limit/);
  b.disconnect();
  for (let i = 0; i < 2; i++) {
    await panel.refresh();
    assert.equal(panel.element.dataset.status, "not-assessed");
    assert.match(panel.element.textContent!, /Unresolved.*Wind limit/);
    assert.match(panel.element.textContent!, /Peak wind \(kn\)10\.0Unknown/);
  }
});

test("cancellation discards a late response and never changes the plan", async () => {
  const { b, panel, view, original } = await setup();
  b.advance(60000);
  const pending = panel.refresh();
  panel.reset();
  await pending;
  assert.ok(panel.element.hidden);
  assert.equal(view.summary, original);
});

test("currents are replayed from the new revision and cannot silently disappear", async () => {
  const { b, passage } = await setup(false, true);
  b.advance(60000);
  const revision = await passage.weather.refreshForReview!(new AbortController().signal);
  for (const cell of revision.forecasts) {
    for (const key of cell.current!.values.keys()) cell.current!.values.set(key, 1);
  }
  const review = reassessPassage(passage, revision, b.now());
  assert.ok(review.prior?.arrival && review.next?.arrival, review.reason);
  assert.notEqual(review.prior.arrival, review.next.arrival);
  revision.forecasts[0].current = undefined;
  assert.equal(reassessPassage(passage, revision, b.now()).status, "not-assessed");
});

test("a stale card, invalid leg budget or different grid cannot inherit another option's result", async () => {
  const { b, binding, passage } = await setup(true);
  b.advance(60000);
  const revision = await passage.weather.refreshForReview!(new AbortController().signal);
  const stale = binding.selected({ ...passage.card, windowGusts: { coverage: "unrelated" } });
  assert.equal(reassessPassage(stale!, revision, b.now()).status, "not-assessed");
  const huge = { ...passage.route!, legs: Array(65).fill(passage.route!.legs[0]) };
  assert.equal(reassessPassage({ ...passage, route: huge }, revision, b.now()).status, "not-assessed");
  revision.forecasts[0].waves.longitude += .001;
  assert.equal(reassessPassage(passage, revision, b.now()).status, "not-assessed");
});

test("a second retrieval at the same timestamp cannot replace a review with no change", async () => {
  const { b, panel, setWind } = await setup();
  b.advance(60000);
  setWind(28);
  await panel.refresh();
  assert.match(panel.element.textContent!, /Wind limit/);
  setWind(10);
  await panel.refresh();
  assert.equal(panel.element.dataset.status, "not-assessed");
  assert.match(panel.element.textContent!, /Unresolved.*Wind limit/);
});
