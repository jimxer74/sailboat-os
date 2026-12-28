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

async function setup(window = false, currents = false, mode: "motor" | "sail" = "motor", midnight = false) {
  const b = bench();
  if (midnight) b.advance(23 * hour);
  const saved = new Map<string, string>();
  let quota = "";
  const { document } = parseHTML("<html></html>");
  let allowed = true, wind = 10, plans = 0;
  const loader = desktopWeather({
    experimentalGusts: true, now: b.now, consent: () => allowed, note() {}, budget: async () => quota,
    storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
    request: async (url, init) => {
      const cells = await (await b.request(url, init)).json();
      for (const cell of cells) {
        cell.hourly.wind_speed_10m.fill(wind);
        if (mode === "sail") cell.hourly.wind_direction_10m.fill(44);
        if (b.now() >= start + 24 * hour) cell.hourly.time = cell.hourly.time.map((t: number) => t + 86400);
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
  view.enter({ settings: { ...defaultSettings(b.now(), "UTC"), mode, currents, ensemble: false,
    maxWindKn: "25", maxWaveM: "5", local: midnight ? "2026-12-20T03:00" : "2026-12-19T02:00", timingMode: window ? "window" : "exact",
    localEnd: "2026-12-19T02:15" }, grid });
  for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  let override: ReturnType<typeof binding.selected>;
  const selected = () => override ?? binding.selected(view.summary?.cards.find(c => c.selected));
  const passage = selected();
  assert.ok(passage?.route && passage.context, view.status);
  const clock = { timer: undefined as undefined | (() => void), delay: 0 };
  const panel = reviewPanel(document, selected, b.now, (delay, run) => {
    clock.timer = run;
    clock.delay = delay;
    return () => { clock.timer = undefined; };
  });
  view.onChange(panel.sync);
  const original = view.summary;
  return { b, saved, document, clock, select(next: typeof override) { override = next; panel.sync(); }, block: (message: string) => { quota = message; }, view, passage, panel, original, binding, plans: () => plans,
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
  assert.equal(b.calls(), calls + 2);
  assert.equal(view.summary, original);
  assert.equal(plans(), 1);
  assert.equal(panel.element.dataset.status, "review", panel.element.textContent);
  assert.match(panel.element.textContent!, /Prior plan/);
  assert.match(panel.element.textContent!, /Peak wind \(kn\)10\.013\.0\+3\.0/);
  assert.match(panel.element.textContent!, /Material deterioration/);
  assert.equal(originalWeather.forecasts[0].wind.values.get(start), 10);
  deny();
  await panel.refresh();
  assert.equal(b.calls(), calls + 2);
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
    cell.gust!.values.set(start + 3 * hour, null);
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

for (const event of ["timer", "sync", "visibilitychange", "pageshow"]) test("departure invalidates the displayed comparison via " + event, async () => {
  const { panel, b, clock, document, view, original } = await setup();
  b.advance(60000);
  await panel.refresh();
  assert.equal(panel.element.dataset.status, "no-change");
  assert.equal(clock.delay, 2 * hour - 60000 + 1);
  const calls = b.calls();
  b.advance(clock.delay);
  assert.ok(b.now() < start + cacheAge);
  if (event === "timer") clock.timer!();
  else if (event === "sync") panel.sync();
  else (event === "pageshow" ? document.defaultView : document).dispatchEvent(new document.defaultView.Event(event));
  assert.equal(clock.timer, undefined);
  assert.equal(panel.element.dataset.status, "not-assessed");
  assert.match(panel.element.textContent!, /Prior plan.*Departure has passed/);
  assert.doesNotMatch(panel.element.textContent!, /No material change|10\.0/);
  assert.equal(view.summary, original);
  await panel.refresh();
  assert.equal(b.calls(), calls);
});

test("comparison leaves the saved plan intact, even on duplicate and quota rejection", async () => {
  const { b, panel, saved, setWind, block } = await setup();
  const original = [...saved];
  assert.ok(original.length);
  setWind(22);
  await panel.refresh();
  assert.equal(panel.element.dataset.status, "not-assessed");
  assert.deepEqual([...saved], original);
  b.advance(5000);
  await panel.refresh();
  assert.equal(panel.element.dataset.status, "review");
  assert.deepEqual([...saved], original);
  block("Weather limit reached. Try again after 2026-12-19T00:01:00Z.");
  const calls = b.calls();
  await panel.refresh();
  assert.match(panel.element.textContent!, /Try again after 2026-12-19T00:01:00Z/);
  assert.equal(b.calls(), calls);
  assert.deepEqual([...saved], original);
});

test("sailing manoeuvre explains unknown exposure on the baseline table", async () => {
  const { b, panel, passage } = await setup(false, false, "sail");
  assert.ok(passage.route!.manoeuvres > 0);
  b.advance(5000);
  await panel.refresh();
  assert.match(panel.element.textContent!, /Tack or gybe delay.*Baseline scenario/);
  assert.notEqual(panel.element.dataset.status, "no-change");
});

test("new UTC retrieval day keeps the selected departure clock", async () => {
  const { b, panel } = await setup(false, false, "motor", true);
  b.advance(2 * hour);
  await panel.refresh();
  assert.equal(panel.element.dataset.status, "no-change", panel.element.textContent);
  assert.match(panel.element.textContent!, /2026-12-19 23:00:00 UTC2026-12-20 01:00:00 UTC/);
});

test("switching during refresh follows the selected card and replaces the departure timer", async () => {
  const { b, panel, passage, select, clock } = await setup();
  b.advance(60000);
  const pending = panel.refresh();
  select({ ...passage, card: { ...passage.card, label: "Second option", id: "second" } });
  await pending;
  assert.match(panel.element.textContent!, /Prior plan · Second option/);
  const timer = clock.timer;
  const calls = b.calls();
  select(passage);
  assert.notEqual(clock.timer, timer);
  assert.doesNotMatch(panel.element.textContent!, /Second option/);
  select({ ...passage, route: undefined, card: { ...passage.card, id: "advisory" } });
  await panel.refresh();
  assert.match(panel.element.textContent!, /cannot be compared/);
  assert.equal(b.calls(), calls);
  panel.reset();
  assert.equal(clock.timer, undefined);
});

test("wind and wave breaches survive two replay gaps, departure and expiry with scenario names", async () => {
  const { b, passage, panel, clock, setWind } = await setup();
  const refresh = passage.weather.refreshForReview!;
  let wave = 1;
  passage.weather.refreshForReview = async signal => {
    const next = await refresh(signal);
    for (const cell of next.forecasts) {
      for (const key of cell.waves.values.keys()) cell.waves.values.set(key, wave || null);
    }
    return next;
  };
  setWind(28);
  b.advance(60000);
  await panel.refresh();
  assert.match(panel.element.textContent!, /Baseline · Wind limit/);
  setWind(10);
  wave = 6;
  b.advance(60000);
  await panel.refresh();
  const expected = /Unresolved · Baseline · Wind limit, Wave limit/;
  assert.match(panel.element.textContent!, expected);
  wave = 0;
  for (let i = 0; i < 2; i++) {
    b.advance(60000);
    await panel.refresh();
    assert.equal(panel.element.dataset.status, "not-assessed");
    assert.match(panel.element.textContent!, expected);
  }
  b.advance(clock.delay);
  clock.timer!();
  assert.match(panel.element.textContent!, expected);
  panel.expire();
  assert.match(panel.element.textContent!, expected);
  assert.equal(clock.timer, undefined);
});

test("partial gust is labelled and never produces a delta", async () => {
  const { b, passage, panel } = await setup();
  const refresh = passage.weather.refreshForReview!;
  passage.weather.refreshForReview = async signal => {
    const next = await refresh(signal);
    for (const cell of next.forecasts) {
      cell.gust!.values.set(start + 3 * hour, null);
      cell.gust!.quality = "partial";
    }
    return next;
  };
  b.advance(60000);
  await panel.refresh();
  assert.match(panel.element.textContent!, /Sampled gust \(kn\)18\.018\.0 \(partial\)—/);
  assert.equal(panel.element.dataset.status, "not-assessed");
});

test("a slower replay distinguishes the forecast horizon from an explicit arrival deadline", async () => {
  const { b, passage } = await setup(false, true);
  b.advance(60000);
  const next = await passage.weather.refreshForReview!(new AbortController().signal);
  for (const cell of next.forecasts) {
    for (const key of cell.current!.values.keys()) {
      cell.current!.values.set(key, 1.5);
      cell.current!.direction!.set(key, 225);
    }
  }
  const context = { ...passage.context!, trip: { ...passage.context!.trip, arriveBy: passage.route!.arrival + .01 } };
  const horizon = reassessPassage({ ...passage, context }, next, b.now());
  assert.equal(horizon.status, "not-assessed");
  assert.match(horizon.reason, /forecast horizon/);
  assert.deepEqual(horizon.outstanding, []);
  const deadline = reassessPassage({ ...passage, context, hasDeadline: true }, next, b.now());
  assert.equal(deadline.status, "review");
  assert.match(deadline.reason, /Arrival deadline/);
});
