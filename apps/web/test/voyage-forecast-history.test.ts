import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { bench, start } from "./maplibre-bench.ts";
import { cacheAge, hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { forecastHistory, historyLimits, type HistoryReport } from "../src/voyage-forecast-history.ts";
import { forecastHistoryPanel } from "../src/voyage-forecast-history-view.ts";
import type { PlannerWeather } from "../src/voyage-planner-weather.ts";
import { desktopReassessment, reassessPassage, type Passage } from "../src/voyage-reassessment.ts";
import { reviewPanel } from "../src/voyage-reassessment-view.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";

const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
const minute = 60000;

async function setup({ local = "2026-12-22T02:00", localEnd = "", rough = false } = {}, archive?: import("../src/voyage-weather-cache.ts").Archive) {
  const b = bench(), saved = new Map<string, string>();
  const { document } = parseHTML("<html></html>");
  const sky = { wind: 10, gust: 18, wave: 1, missingGust: false };
  const history = forecastHistory(() => override ? [override] : (view.summary?.cards ?? []).map(card => binding.selected(card)), b.now);
  // What the wrapped loader hands back, to compare with what callers of the wrapper receive.
  const originals: Promise<PlannerWeather>[] = [];
  const load = desktopWeather({
    archive, experimentalGusts: true, now: b.now, consent: () => true, note() {}, budget: async () => quota,
    storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } },
    request: async (url, init) => {
      const cells = await (await b.request(url, init)).json();
      for (const { hourly } of cells) {
        hourly.wind_speed_10m.fill(sky.wind);
        // Otherwise keep the bench waves, highest on the direct lane, so the planner offers a calmer route too.
        if (!rough) hourly.wave_height.fill(sky.wave);
        if (hourly.wind_gusts_10m) hourly.wind_gusts_10m = hourly.time.map((t: number) =>
          sky.missingGust && t * 1000 === Date.parse(local + "Z") + hour ? null : sky.gust);
      }
      return Response.json(cells);
    },
  });
  const binding = desktopReassessment(history.wrap(async (...args) => {
    const weather = await load(...args);
    const refresh = weather.refreshForReview!;
    return { ...weather, refreshForReview: signal => { const result = refresh(signal); originals.push(result); return result; } };
  }));
  let quota = "", override: Passage | undefined;
  const view = renderResultsStep(document as unknown as Document, { ...defaultResultsDeps(), ...binding.deps, loadLand: async () => [], now: b.now },
    { weather: binding.deps.desktopWeather });
  const settings = { ...defaultSettings(b.now(), "UTC"), mode: "motor" as const, currents: false, ensemble: false, maxWindKn: "25", maxWaveM: "5",
    local, timingMode: localEnd ? "window" as const : "exact" as const, ...(localEnd ? { localEnd } : {}) };
  const settle = async () => { for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10)); };
  view.enter({ settings, grid });
  await settle();
  const selected = () => override ?? binding.selected(view.summary?.cards.find(c => c.selected));
  const clock = { run: undefined as undefined | (() => void), delay: 0 };
  const panel = forecastHistoryPanel(document as unknown as Document, history, selected, b.now, (delay, run) => {
    Object.assign(clock, { delay, run });
    return () => { clock.run = undefined; };
  });
  view.onChange(panel.sync);
  panel.sync();
  const toggle = (open: boolean) => { panel.element.open = open; panel.element.dispatchEvent(new document.defaultView!.Event("toggle")); };
  const passage = selected()!;
  assert.ok(passage?.route && passage.context, view.status);
  const refresh = async (change: Partial<typeof sky> = {}, advance = minute) => {
    Object.assign(sky, change);
    b.advance(advance);
    return passage.weather.refreshForReview!(new AbortController().signal);
  };
  const ready = () => {
    const report = history.report(selected()!);
    assert.equal(report.status, "ready", JSON.stringify(report));
    return report as Extract<HistoryReport, { status: "ready" }>;
  };
  return { b, view, panel, passage, clock, toggle, document, settings, settle, history, originals, refresh, ready, selected, saved,
    text: () => panel.element.querySelector("div")!.textContent!,
    rows: () => [...panel.element.querySelectorAll("tr")].slice(1).map(tr => [...tr.children].map(cell => cell.textContent!)),
    block(message: string) { quota = message; }, use(next: Passage | undefined) { override = next; panel.sync(); } };
}

for (const window of [false, true]) test("three refreshes stay in order with changes against plan and previous: " + (window ? "departure window" : "single departure"), async () => {
  const { b, passage, refresh, ready, toggle, text, rows, panel } = await setup(window ? { localEnd: "2026-12-22T02:15" } : {});
  toggle(true);
  assert.match(text(), /No later forecast kept yet/);
  for (const change of [{ wind: 12, gust: 20 }, { wind: 15, gust: 26, wave: 1.5 }, { wind: 11, gust: 19, wave: 1 }]) await refresh(change);
  const calls = b.calls();
  const { plan, later, dropped, notRetained } = ready();
  assert.deepEqual(later.map(entry => entry.retrieved), [1, 2, 3].map(i => start + i * minute));
  assert.deepEqual([plan, ...later].map(entry => [entry.row!.peakSustainedKn, entry.row!.retimedPeakKn, entry.row!.peakHsM]),
    [[10, 18, 1], [12, 20, 1], [15, 26, 1.5], [11, 19, 1]]);
  assert.deepEqual([dropped, notRetained], [0, []]);
  const table = rows();
  assert.equal(table.length, 4);
  assert.match(table[0][0], /^Plan forecastRetrieved 2026-12-19 00:00:00 UTC · 3 min old · new download/);
  assert.match(table[3][0], /^Revision 3Retrieved 2026-12-19 00:03:00 UTC · 0 min old/);
  assert.equal(table[2][1], "15.0 knvs plan +5.0 kn · vs previous +3.0 kn");
  assert.equal(table[3][1], "11.0 knvs plan +1.0 kn · vs previous -4.0 kn");
  assert.equal(table[3][2], "19.0 knvs plan +1.0 kn · vs previous -7.0 kn");
  assert.equal(table[2][3], "1.5 mvs plan +0.5 m · vs previous +0.5 m");
  assert.match(table[3][4], /UTCvs plan 0 min · vs previous 0 min$/);
  assert.match(table[3][5], /^(\d+)\/\1$/);
  assert.match(table[2][6], /^Review required/);
  assert.equal(panel.element.querySelector("summary")!.textContent, "Forecast history · selected passage");
  assert.match(text(), /Open-Meteo \/ DWD ICON Global.*GWAM.*CC BY 4\.0.*Model issue time unknown.*this session only.*not saved across restarts.*not continuous.*Nothing here is a passage clearance/);
  assert.equal(b.calls(), calls, "showing history never downloads");
  // Verdicts are the forecast review's own.
  const revision = { source: "primary" as const, forecasts: await refresh({ wind: 11 }).then(next => next.forecasts) };
  const direct = reassessPassage(passage, revision, b.now()), entry = ready().later.at(-1)!;
  assert.deepEqual([entry.status, entry.reason], [direct.status, direct.reason]);
});

test("an unchanged forecast is not a change, however much time passed", async () => {
  const { refresh, ready, toggle, rows } = await setup();
  await refresh({}, 3 * hour);
  assert.equal(ready().later[0].status, "no-change");
  toggle(true);
  assert.match(rows()[1][6], /^No material change detected/);
  assert.match(rows()[1][1], /vs plan 0\.0 kn · vs previous 0\.0 kn/);
  assert.match(rows()[0][0], /3 h 0 min old/);
});

test("only five later revisions are kept, the plan never drops, and layers are deterministic only", async () => {
  const { passage, refresh, ready, toggle, text, rows } = await setup();
  for (let i = 1; i <= 7; i++) await refresh({ wind: 10 + i });
  const { plan, later, dropped } = ready();
  assert.equal(later.length, historyLimits.revisions);
  assert.equal(dropped, 2);
  assert.equal(plan.retrieved, start);
  assert.deepEqual(later.map(entry => entry.row!.peakSustainedKn), [13, 14, 15, 16, 17]);
  toggle(true);
  assert.match(text(), /2 older revisions dropped to keep the latest 5/);
  assert.match(rows()[1][0], /^Revision 3/);
  assert.match(rows()[1][1], /vs plan \+3\.0 kn · vs previous —/, "the dropped revision is not silently replaced by the plan");
  assert.match(rows()[2][1], /vs previous \+1\.0 kn/);
  assert.ok(passage.weather.forecasts.length);
});

test("failed, empty, duplicate, older and saved refreshes are listed but never shown as values", async () => {
  const { b, passage, refresh, ready, toggle, text, rows, block, history } = await setup();
  const good = await refresh({ wind: 13 });
  // Same clock time, so the same retrieval time.
  await refresh({ wind: 30 }, 0);
  block("Weather limit reached.");
  await refresh({ wind: 31 });
  block("");
  b.disconnect();
  await refresh({ wind: 32 });
  assert.equal(ready().later.length, 1);
  assert.deepEqual(ready().notRetained.map(item => item.reason).slice(0, 2), ["Same retrieval time as a forecast already kept.", "Weather limit reached."]);
  // Results the desktop loader does not normally return, through the same wrapper.
  let next: () => Promise<PlannerWeather>;
  const bound = { ...passage };
  const watched = forecastHistory(() => [bound], b.now);
  bound.weather = await watched.wrap(async () => ({ ...passage.weather, refreshForReview: () => next() }))([], false, false, new AbortController().signal);
  const attempt = (make: typeof next) => { next = make; return bound.weather.refreshForReview!(new AbortController().signal); };
  await attempt(async () => good);
  await attempt(async () => ({ ...good, source: "cached" }));
  await attempt(async () => ({ ...good, source: "retained" }));
  await attempt(async () => ({ ...good, forecasts: good.forecasts.map(cell => ({ ...cell, retrieved: start + 30000 })) }));
  await attempt(async () => ({ ...good, forecasts: good.forecasts.map(cell => ({ ...cell, retrieved: b.now(),
    gust: { ...cell.gust!, retrieved: b.now() }, waves: { ...cell.waves, longitude: cell.waves.longitude + .001 } })) }));
  const failure = Error("network down");
  await assert.rejects(attempt(async () => { throw failure; }), error => error === failure);
  const report = watched.report(bound) as Extract<HistoryReport, { status: "ready" }>;
  assert.equal(report.later.length, 1);
  assert.equal(report.omitted, 0);
  assert.deepEqual(report.notRetained.map(item => item.reason), ["A saved forecast was returned, not a new download.",
    "A saved forecast was returned, not a new download.", "Older than the newest forecast received.",
    "Forecast cells changed. Recalculate before comparing.", "Refresh failed."]);
  await attempt(async () => ({ ...good, forecasts: [] }));
  assert.equal((watched.report(bound) as typeof report).omitted, 1);
  toggle(true);
  assert.equal(rows().length, 2);
  assert.match(rows()[1][1], /^13\.0 kn/);
  assert.match(text(), /not retained · Same retrieval time/);
  assert.doesNotMatch(text(), /3[012]\.0/);
  assert.equal(history.report(passage).status, "ready");
});

test("partial gusts are labelled, never compared, and read not assessed", async () => {
  const { refresh, toggle, rows } = await setup();
  await refresh({ missingGust: true, gust: 25 });
  await refresh({ missingGust: false, gust: 21 });
  toggle(true);
  const [, partial, complete] = rows();
  assert.equal(partial[2], "25.0 kn (partial)vs plan — · vs previous —");
  assert.match(partial[6], /^Not assessed · review required/);
  assert.equal(complete[2], "21.0 knvs plan +3.0 kn · vs previous —");
  const [covered, required] = partial[5].split("/").map(Number);
  assert.ok(covered < required);
});

test("breaches stay visible through gaps and after their revision is dropped, until a complete forecast clears them", async () => {
  const { refresh, ready, toggle, text } = await setup();
  await refresh({ wind: 28 });
  assert.ok(ready().outstanding.some(issue => /Baseline · Wind limit/.test(issue)));
  for (let i = 0; i < 6; i++) await refresh({ wind: 10, missingGust: true });
  assert.equal(ready().dropped, 2);
  assert.ok(ready().later.every(entry => entry.row!.peakSustainedKn === 10));
  toggle(true);
  assert.match(text(), /Unresolved · Baseline · Wind limit/);
  await refresh({ missingGust: false });
  assert.doesNotMatch(text(), /Unresolved/);
});

test("switching options reuses stored revisions, and an option without a route is unknown", async () => {
  const { b, view, refresh, toggle, text, rows, passage, use, selected } = await setup({ localEnd: "2026-12-22T06:00", rough: true });
  const cards = view.summary!.cards;
  assert.ok(cards.length >= 2, "needs two options");
  toggle(true);
  await refresh({ wind: 28 });
  const calls = b.calls();
  assert.match(text(), /Unresolved · Baseline · Wind limit/);
  const other = cards.find(card => !card.selected)!;
  const click = (element: Element) => element.dispatchEvent(new (view.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("click", { bubbles: true }));
  click([...view.querySelectorAll("button")].find(button => /Compare/.test(button.textContent!))!);
  click(view.querySelector(`.wz-cmp-option[data-option='${other.id}']`)!);
  assert.equal(selected()!.card.id, other.id);
  assert.notEqual(selected()!.route, passage.route);
  assert.ok(text().startsWith(other.label));
  assert.equal(rows().length, 2);
  assert.match(text(), /Unresolved · Baseline · Wind limit/);
  use({ ...passage, route: undefined });
  assert.match(text(), /Unknown · This option has no matching weather route/);
  assert.equal(rows().length, 0);
  use(undefined);
  assert.equal(rows().length, 2);
  assert.equal(b.calls(), calls);
});

test("back, closing and a new plan forecast leave no earlier revision behind", async () => {
  const { panel, refresh, toggle, text, rows, ready, view, settings, settle, clock } = await setup();
  await refresh({ wind: 13 });
  toggle(true);
  assert.equal(rows().length, 2);
  toggle(false);
  assert.equal(text(), "");
  assert.equal(clock.run, undefined);
  toggle(true);
  assert.equal(rows().length, 2, "closing hides but does not forget");
  panel.reset();
  assert.ok(panel.element.hidden && !panel.element.open);
  assert.equal(text(), "");
  assert.equal(ready().later.length, 0);
  await refresh({ wind: 14 });
  panel.sync();
  toggle(true);
  assert.equal(rows().length, 2);
  view.enter({ settings, grid });
  assert.equal(text(), "", "recalculating clears at once");
  await settle();
  toggle(true);
  assert.equal(rows().length, 1);
});

test("a refresh cancelled by going back is not recorded", async () => {
  const { b, document, selected, panel, history, passage } = await setup();
  const review = reviewPanel(document as unknown as Document, selected, b.now, () => () => {});
  b.advance(minute);
  const pending = review.refresh();
  review.reset();
  panel.reset();
  await pending;
  const report = history.report(passage) as Extract<HistoryReport, { status: "ready" }>;
  assert.deepEqual([report.later, report.notRetained], [[], []]);
});

for (const event of ["timer", "visibilitychange", "pageshow"]) test("expiry and departure clear revisions but not known breaches via " + event, async () => {
  for (const [local, until, message] of [["2026-12-22T02:00", cacheAge, /Unknown · Plan forecast expired\. Forecast history cleared/],
      ["2026-12-19T02:00", 2 * hour + 1, /Unknown · Departure has passed\. Forecast history cleared/]] as const) {
    const { b, clock, refresh, toggle, text, rows, document, history, passage } = await setup({ local });
    await refresh({ wind: 28 });
    toggle(true);
    assert.equal(rows().length, 2);
    assert.equal(clock.delay, until - minute);
    b.advance(clock.delay);
    if (event === "timer") clock.run!();
    else (event === "pageshow" ? document.defaultView! : document).dispatchEvent(new document.defaultView!.Event(event));
    assert.match(text(), message);
    assert.match(text(), /Unresolved · Baseline · Wind limit/);
    assert.equal(rows().length, 0);
    assert.equal(clock.run, undefined);
    assert.equal(history.report(passage).status, "ended");
  }
});

test("the wrapper returns the original result, never refreshes by itself, and feeds the review panel unchanged", async () => {
  const { b, passage, refresh, originals, toggle, document, selected, rows, saved } = await setup();
  const calls = b.calls(), kept = [...saved];
  toggle(true);
  toggle(false);
  assert.equal(originals.length, 0);
  assert.equal(b.calls(), calls);
  const result = await refresh({ wind: 13 });
  assert.equal(originals.length, 1);
  assert.equal(result, await originals[0], "same object, not a copy");
  const review = reviewPanel(document as unknown as Document, selected, b.now, () => () => {});
  b.advance(minute);
  await review.refresh();
  assert.equal(originals.length, 2);
  assert.equal(review.element.dataset.status, "review");
  toggle(true);
  assert.equal(rows().length, 3);
  assert.equal(passage.weather.forecasts[0].wind.values.get(start), 10);
  assert.deepEqual([...saved], kept);
  // A loader without a review refresh passes straight through.
  const plain = { forecasts: [], source: "primary", report: () => ({ kind: "unavailable", reason: "missing" }) } as PlannerWeather;
  assert.equal(await forecastHistory(() => [], b.now).wrap(async () => plain)([], false, false, new AbortController().signal), plain);
});

test("accepted refresh shares an immutable offline acquisition with history, rejected refresh saves nothing", async () => {
  const rows: import("../src/voyage-weather-cache.ts").Snapshot[] = [];
  let denied = false;
  const { ready, refresh, passage, b } = await setup({}, {
    list: async () => rows, touch: async () => {},
    add: async row => { if (denied) throw Error("quota"); rows.push(row); },
  });
  assert.equal(rows.length, 1);
  const original = rows[0].raw;
  await refresh({}, 0);
  assert.equal(rows.length, 1);
  await refresh({ wind: 14 });
  const later = ready().later;
  assert.equal(rows.length, 2);
  assert.equal(later[0].acquisitionId, rows[1].id);
  assert.equal(ready().plan.acquisitionId, passage.weather.acquisitionId);
  assert.equal(JSON.parse(JSON.parse(rows[1].raw).primary).retrieved, b.now());
  denied = true;
  await refresh({ wind: 17 });
  assert.match(ready().later[1].persistence!, /Session only/);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].raw, original);
});
