import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { bench, start } from "./maplibre-bench.ts";
import { cacheAge, hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { runFiveDayGustReplay } from "../src/voyage-five-day-gust-replay.ts";
import { forecastHistory, type HistoryReport } from "../src/voyage-forecast-history.ts";
import { scenarios } from "../src/voyage-gust-replay.ts";
import { desktopReassessment, type Passage, type Revision } from "../src/voyage-reassessment.ts";
import { replayRevision, type RevisionReport } from "../src/voyage-revision-gust-replay.ts";
import { revisionGustPanel } from "../src/voyage-revision-gust-replay-view.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";

const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
const minute = 60000;

async function setup({ local = "2026-12-22T02:00", localEnd = "", rough = false, maxWindKn = "25" } = {}) {
  const b = bench(), saved = new Map<string, string>();
  const { document } = parseHTML("<html></html>");
  const sky = { wind: 10, gust: 18, missingGust: false };
  let quota = "", override: Passage | undefined;
  const history = forecastHistory(() => override ? [override] : (view.summary?.cards ?? []).map(card => binding.selected(card)), b.now);
  const binding = desktopReassessment(history.wrap(desktopWeather({
    experimentalGusts: true, now: b.now, consent: () => true, note() {}, budget: async () => quota,
    storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } },
    request: async (url, init) => {
      const cells = await (await b.request(url, init)).json();
      for (const { hourly } of cells) {
        hourly.wind_speed_10m.fill(sky.wind);
        // Across the track, so sailing speed follows the wind without tacks.
        hourly.wind_direction_10m.fill(150);
        // Otherwise keep the bench waves, highest on the direct lane, so the planner offers a calmer route too.
        if (!rough) hourly.wave_height.fill(1);
        if (hourly.wind_gusts_10m) hourly.wind_gusts_10m = hourly.time.map((t: number) =>
          sky.missingGust && t * 1000 === Date.parse(local + "Z") + hour ? null : sky.gust);
      }
      return Response.json(cells);
    },
  })));
  const view = renderResultsStep(document as unknown as Document, { ...defaultResultsDeps(), ...binding.deps, loadLand: async () => [], now: b.now },
    { weather: binding.deps.desktopWeather });
  const settings = { ...defaultSettings(b.now(), "UTC"), mode: "sail" as const, currents: false, ensemble: false, maxWindKn, maxWaveM: "5",
    local, timingMode: localEnd ? "window" as const : "exact" as const, ...(localEnd ? { localEnd } : {}) };
  const settle = async () => { for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10)); };
  view.enter({ settings, grid });
  await settle();
  const selected = () => override ?? binding.selected(view.summary?.cards.find(c => c.selected));
  const clock = { run: undefined as undefined | (() => void), delay: 0 };
  const panel = revisionGustPanel(document as unknown as Document, history, selected, b.now, (delay, run) => {
    Object.assign(clock, { delay, run });
    return () => { clock.run = undefined; };
  });
  view.onChange(panel.sync);
  panel.sync();
  const Event = document.defaultView!.Event;
  const toggle = (open: boolean) => { panel.element.open = open; panel.element.dispatchEvent(new Event("toggle")); };
  const passage = selected()!;
  assert.ok(passage?.route && passage.context, view.status);
  const refresh = async (change: Partial<typeof sky> = {}, advance = minute) => {
    Object.assign(sky, change);
    b.advance(advance);
    return passage.weather.refreshForReview!(new AbortController().signal);
  };
  const buttons = () => [...panel.element.querySelectorAll("button")];
  return { b, view, panel, passage, clock, toggle, document, settings, settle, history, refresh, selected, buttons,
    text: () => panel.element.querySelector("div")!.textContent!,
    pressed: () => buttons().filter(button => button.getAttribute("aria-pressed") === "true").map(button => button.textContent!),
    choose: (name: string) => buttons().find(button => button.textContent!.startsWith(name))!.dispatchEvent(new Event("click")),
    click: (element: Element) => element.dispatchEvent(new Event("click", { bubbles: true })),
    row: (id: string) => [...panel.element.querySelectorAll(`[data-scenario='${id}'] td`)].map(cell => cell.textContent!),
    block(message: string) { quota = message; }, use(next: Passage | undefined) { override = next; panel.sync(); } };
}
function ready(report: RevisionReport) {
  assert.equal(report.status, "ready", JSON.stringify(report));
  return report as Extract<RevisionReport, { status: "ready" }>;
}

test("with no later forecast the plan is replayed, without changes or a download", async () => {
  const { b, passage, panel, toggle, text, buttons, row } = await setup();
  const calls = b.calls();
  assert.equal(panel.element.querySelector("summary")!.textContent, "Weather what-ifs · later forecasts");
  assert.ok(!panel.element.open);
  assert.equal(text(), "", "nothing is calculated while collapsed");
  toggle(true);
  assert.equal(buttons().length, 1);
  assert.match(buttons()[0].textContent!, /^Plan forecast · retrieved 2026-12-19 00:00:00 UTC · 0 min old$/);
  assert.match(text(), /No later forecast kept yet/);
  assert.doesNotMatch(text(), /vs plan/);
  assert.match(row("gust")[1], /^28\.0 kn · /);
  const plan = runFiveDayGustReplay(passage, b.now());
  assert.deepEqual(ready(replayRevision(passage, undefined, b.now())).rows.map(({ change, ...rest }) => { assert.deepEqual(change, {}); return rest; }),
    plan.status === "ready" && plan.rows);
  assert.match(text(), /Open-Meteo \/ DWD ICON Global.*GWAM.*CC BY 4\.0.*may be interpolated.*Model issue time unknown.*Experimental.*this session only.*not continuous.*no gust limit is checked.*Nothing here is a passage clearance/);
  assert.equal(b.calls(), calls);
});

for (const window of [false, true]) test("later forecasts are offered newest first and compared with the plan: " + (window ? "departure window" : "single departure"), async () => {
  const { b, passage, refresh, history, toggle, buttons, pressed, choose, row, panel, text } = await setup(window ? { localEnd: "2026-12-22T02:15" } : {});
  toggle(true);
  await refresh({ wind: 12, gust: 21 });
  assert.match(pressed()[0], /^Revision 1/, "a new kept forecast appears while open");
  await refresh({ wind: 14, gust: 25.5 });
  const calls = b.calls();
  assert.deepEqual(buttons().map(button => button.textContent!.split(" · ").slice(0, 2).join(" · ")), ["Revision 2 · retrieved 2026-12-19 00:02:00 UTC",
    "Revision 1 · retrieved 2026-12-19 00:01:00 UTC", "Plan forecast · retrieved 2026-12-19 00:00:00 UTC"]);
  assert.match(pressed()[0], /^Revision 2/);
  assert.deepEqual([...panel.element.querySelectorAll("[data-scenario]")].map(tr => tr.getAttribute("data-scenario")), scenarios.map(s => s.id));
  const [result, original, retimed] = row("baseline");
  assert.match(original, /^25\.5 kn · (\d+)\/\1 cell-hoursvs plan \+7\.5 kn$/);
  assert.match(retimed, /^25\.5 kn · .*vs plan \+7\.5 kn$/);
  assert.match(row("combined")[1], /^35\.5 kn · .*vs plan \+7\.5 kn$/);
  // The change equals two independent runs of the unchanged engine.
  const revision = history.revisions(passage).revisions[1];
  const plan = runFiveDayGustReplay(passage, b.now()), later = runFiveDayGustReplay({ ...passage, weather: { ...passage.weather, ...revision } }, b.now());
  assert.ok(plan.status === "ready" && later.status === "ready");
  const minutes = Math.round((later.rows[0].arrivalUtc! - plan.rows[0].arrivalUtc!) / minute);
  assert.ok(minutes < 0, "more wind arrives earlier");
  assert.ok(result.endsWith("vs plan " + minutes + " min"), result);
  choose("Revision 1");
  assert.match(row("baseline")[1], /^21\.0 kn · .*vs plan \+3\.0 kn$/);
  await refresh({ wind: 13 });
  assert.match(pressed()[0], /^Revision 1/, "a new forecast does not override the skipper's choice");
  assert.equal(buttons().length, 4);
  choose("Plan forecast");
  assert.match(row("baseline")[1], /^18\.0 kn/);
  assert.doesNotMatch(text(), /vs plan/);
  assert.equal(b.calls(), calls + 2, "only the skipper's own refresh downloaded");
});

test("a trip limit broken only on the later forecast shows the failure, no change, and stays unresolved", async () => {
  const { refresh, toggle, row, text } = await setup();
  await refresh({ wind: 18 });
  toggle(true);
  assert.match(row("sustained")[0], /^Failed · Wind limit \(your trip setting\) · leg 1 · arrival Unknownvs plan — · completed on the plan forecast$/);
  assert.match(row("sustained")[2], /^Unknown · .*vs plan —$/);
  assert.match(text(), /Unresolved · Sustained wind \+10 kn · Wind limit/);
  assert.match(row("baseline")[0], /^Completed/);
});

test("partial gusts show no change on either side", async () => {
  const { b, passage, refresh, toggle, row, history } = await setup();
  await refresh({ missingGust: true, gust: 25 });
  toggle(true);
  assert.match(row("baseline")[1], /^Unknown · gust data missing · \d+\/\d+ cell-hours · highest sampled 25\.0 kn \(partial\)vs plan —$/);
  const [revision] = history.revisions(passage).revisions;
  // The same gap on the plan side also removes the change.
  const gap = Date.parse(passage.card.leaveUtc) + hour;
  for (const cell of passage.weather.forecasts) { cell.gust!.values.set(gap, null); cell.gust!.quality = "partial"; }
  for (const cell of revision.forecasts) { cell.gust!.values.set(gap, 25); cell.gust!.quality = "known"; }
  const [base] = ready(replayRevision(passage, revision, b.now())).rows;
  assert.equal(base.original.peakKn, 25);
  assert.deepEqual([base.change.originalKn, base.change.retimedKn], [undefined, undefined]);
  assert.equal(base.change.arrivalMin, 0);
});

test("the same weather retrieved later is not a change", async () => {
  const { refresh, toggle, row } = await setup();
  await refresh({}, 3 * hour);
  toggle(true);
  assert.match(row("baseline")[0], /vs plan 0 min$/);
  assert.match(row("baseline")[1], /vs plan 0\.0 kn$/);
});

test("a revision that fails validation reads unknown with the reason", async () => {
  const { b, passage, refresh, history, document } = await setup();
  await refresh({ wind: 13 });
  const broken = (change: (revision: Revision) => void) => {
    const [revision] = history.revisions(passage).revisions;
    change(revision);
    return revision;
  };
  const reason = (revision: Revision) => {
    const report = replayRevision(passage, revision, b.now());
    assert.equal(report.status, "unavailable");
    return (report as { reason: string }).reason;
  };
  assert.match(reason(broken(r => { r.forecasts[0].waves.longitude += .001; })), /Forecast cells changed/);
  assert.match(reason(broken(r => { r.forecasts[0].gust!.source = "another route"; })), /do not match/);
  assert.match(reason(broken(r => { r.source = "cached"; })), /No new forecast received/);
  assert.match(reason({ source: "primary", forecasts: passage.weather.forecasts }), /No newer forecast/);
  const bad = broken(r => { r.forecasts[0].waves.longitude += .001; });
  const panel = revisionGustPanel(document as unknown as Document, { report: history.report, version: 0, onChange() {},
    revisions: () => ({ dropped: 0, revisions: [{ ...bad, retrieved: bad.forecasts[0].retrieved }] }) }, () => passage, b.now, () => () => {});
  panel.element.open = true;
  panel.sync();
  assert.match(panel.element.textContent!, /Unknown · Forecast cells changed/);
  assert.equal(panel.element.querySelector("table"), null);
  assert.doesNotMatch(panel.element.textContent!, /\d kn\b|vs plan/);
});

test("refreshes that were not retained are never offered", async () => {
  const { b, refresh, toggle, buttons, text, block, history, passage } = await setup();
  await refresh({ wind: 13, gust: 22 });
  await refresh({ gust: 41 }, 0);
  block("Weather limit reached.");
  await refresh({ gust: 42 });
  block("");
  b.disconnect();
  await refresh({ gust: 43 });
  assert.equal((history.report(passage) as Extract<HistoryReport, { status: "ready" }>).notRetained.length, 3);
  toggle(true);
  assert.deepEqual(buttons().map(button => button.textContent!.split(" · ")[0]), ["Revision 1", "Plan forecast"]);
  assert.doesNotMatch(text(), /4[123]\.0 kn/);
});

test("after five later forecasts the oldest is no longer offered, and a dropped choice falls back to the newest", async () => {
  const { refresh, toggle, buttons, choose, pressed, text } = await setup();
  await refresh({ wind: 11 });
  toggle(true);
  choose("Revision 1");
  for (let i = 0; i < 5; i++) await refresh({ wind: 11 + i / 10 });
  assert.deepEqual(buttons().map(button => button.textContent!.split(" · ")[0]), ["Revision 6", "Revision 5", "Revision 4", "Revision 3", "Revision 2", "Plan forecast"]);
  assert.match(pressed()[0], /^Revision 6/);
  assert.match(text(), /1 older revision is no longer kept/);
});

test("switching options recalculates without a download, and an option without a route is unknown", async () => {
  const { b, view, refresh, toggle, text, buttons, passage, use, selected, click, panel } = await setup({ localEnd: "2026-12-22T06:00", rough: true });
  const other = view.summary!.cards.find(card => !card.selected)!;
  assert.ok(other, "needs two options");
  await refresh({ wind: 12, gust: 21 });
  toggle(true);
  const calls = b.calls();
  click([...view.querySelectorAll("button")].find(button => /Compare/.test(button.textContent!))!);
  click(view.querySelector(`.wz-cmp-option[data-option='${other.id}']`)!);
  assert.equal(selected()!.card.id, other.id);
  assert.ok(text().startsWith(other.label));
  assert.equal(buttons().length, 2);
  assert.equal(panel.element.querySelectorAll("[data-scenario]").length, 6);
  use({ ...passage, route: undefined });
  assert.match(text(), /Unknown · This option has no matching weather route/);
  assert.equal(panel.element.querySelector("table"), null);
  assert.equal(buttons().length, 0);
  assert.equal(b.calls(), calls);
});

test("back, closing and a new plan forecast leave no earlier result or choice", async () => {
  const { panel, history, refresh, toggle, text, buttons, choose, pressed, view, settings, settle, clock } = await setup();
  await refresh({ wind: 12 });
  toggle(true);
  choose("Plan forecast");
  toggle(false);
  assert.equal(text(), "");
  assert.equal(clock.run, undefined);
  toggle(true);
  assert.match(pressed()[0], /^Plan forecast/, "closing keeps the choice");
  history.reset();
  panel.reset();
  assert.ok(panel.element.hidden && !panel.element.open);
  assert.equal(text(), "");
  assert.equal(clock.run, undefined);
  panel.sync();
  toggle(true);
  assert.equal(buttons().length, 1);
  await refresh({ wind: 13 });
  assert.match(pressed()[0], /^Revision 1/);
  view.enter({ settings, grid });
  assert.equal(text(), "", "recalculating clears at once");
  await settle();
  toggle(true);
  assert.equal(buttons().length, 1);
});

for (const event of ["timer", "visibilitychange", "pageshow"]) test("expiry and departure clear the results but not known breaches via " + event, async () => {
  for (const [local, until, message] of [["2026-12-22T02:00", cacheAge, /Unknown · Plan forecast expired/],
      ["2026-12-19T02:00", 2 * hour + 1, /Unknown · Departure has passed/]] as const) {
    const { b, clock, refresh, toggle, text, buttons, document, panel } = await setup({ local });
    await refresh({ wind: 18 });
    toggle(true);
    assert.equal(clock.delay, until - minute);
    b.advance(clock.delay);
    if (event === "timer") clock.run!();
    else (event === "pageshow" ? document.defaultView! : document).dispatchEvent(new document.defaultView!.Event(event));
    assert.match(text(), message);
    assert.match(text(), /Unresolved · Sustained wind \+10 kn · Wind limit/);
    assert.equal(panel.element.querySelector("table"), null);
    assert.equal(buttons().length, 0);
    assert.equal(clock.run, undefined);
  }
});

test("the accessor returns copies and changes no history behaviour", async () => {
  const { b, passage, refresh, history } = await setup();
  assert.deepEqual(history.revisions(passage), { revisions: [], dropped: 0 });
  await refresh({ wind: 12 });
  await refresh({ wind: 14 });
  const calls = b.calls(), version = history.version, before = history.report(passage);
  const { revisions, dropped } = history.revisions(passage);
  assert.equal(dropped, 0);
  assert.deepEqual(revisions.map(revision => [revision.retrieved, revision.source]), [[start + minute, "primary"], [start + 2 * minute, "primary"]]);
  assert.deepEqual(Object.keys(revisions[0].forecasts[0]).sort(), ["current", "gust", "retrieved", "waves", "wind"]);
  revisions[0].forecasts[0].wind.values.clear();
  revisions[1].forecasts.length = 0;
  revisions.pop();
  assert.deepEqual(history.report(passage), before);
  assert.equal(history.revisions(passage).revisions[0].forecasts[0].wind.values.get(start), 12);
  assert.equal(history.version, version);
  assert.deepEqual(history.revisions({ ...passage, weather: { ...passage.weather } }), { revisions: [], dropped: 0 }, "another plan sees nothing");
  assert.equal(b.calls(), calls);
});
