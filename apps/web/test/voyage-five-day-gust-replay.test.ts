import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { bench, start } from "./maplibre-bench.ts";
import { cacheAge, hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { fiveDayLimits, runFiveDayGustReplay, type FiveDayReport } from "../src/voyage-five-day-gust-replay.ts";
import { fiveDayGustPanel } from "../src/voyage-five-day-gust-replay-view.ts";
import { scenarios } from "../src/voyage-gust-replay.ts";
import { desktopReassessment, type Passage } from "../src/voyage-reassessment.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";

const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
// Rises every hour, so the expected peak is the value at the last interval touched.
const gustAt = (utc: number) => 12 + (utc - start) / hour / 10;

async function setup({ local = "2026-12-22T02:00", localEnd = "", from = 150, wind = 10, maxWindKn = "25", maxWaveM = "5", currents = false } = {}) {
  const b = bench(), saved = new Map<string, string>();
  const { document } = parseHTML("<html></html>");
  const binding = desktopReassessment(desktopWeather({
    experimentalGusts: true, now: b.now, consent: () => true, note() {}, budget: async () => "",
    storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } },
    request: async (url, init) => {
      const cells = await (await b.request(url, init)).json();
      for (const { hourly, hourly_units } of cells) {
        hourly.wind_speed_10m.fill(wind);
        hourly.wind_direction_10m.fill(from);
        if (hourly.wind_gusts_10m) hourly.wind_gusts_10m = hourly.time.map((t: number) => gustAt(t * 1000));
        if (String(url).includes("ocean_current")) {
          hourly_units.ocean_current_velocity = "kn";
          hourly_units.ocean_current_direction = "°";
          hourly.ocean_current_velocity = hourly.time.map(() => .1);
          hourly.ocean_current_direction = hourly.time.map(() => 90);
        }
      }
      return Response.json(cells);
    },
  }));
  const view = renderResultsStep(document as unknown as Document, { ...defaultResultsDeps(), ...binding.deps, loadLand: async () => [], now: b.now },
    { weather: binding.deps.desktopWeather });
  const settings = { ...defaultSettings(b.now(), "UTC"), mode: "sail" as const, currents, ensemble: false, maxWindKn, maxWaveM,
    local, timingMode: localEnd ? "window" as const : "exact" as const, ...(localEnd ? { localEnd } : {}) };
  const settle = async () => { for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10)); };
  view.enter({ settings, grid });
  await settle();
  let override: Passage | undefined;
  const selected = () => override ?? binding.selected(view.summary?.cards.find(c => c.selected));
  const clock = { run: undefined as undefined | (() => void), delay: 0 };
  const panel = fiveDayGustPanel(document as unknown as Document, selected, b.now, (delay, run) => {
    Object.assign(clock, { delay, run });
    return () => { clock.run = undefined; };
  });
  view.onChange(panel.sync);
  panel.sync();
  const toggle = (open: boolean) => { panel.element.open = open; panel.element.dispatchEvent(new document.defaultView!.Event("toggle")); };
  const passage = selected();
  assert.ok(passage?.route && passage.context, view.status);
  return { b, view, panel, passage, clock, toggle, document, settings, settle, text: () => panel.element.querySelector("div")!.textContent!,
    use(next: Passage | undefined) { override = next; panel.sync(); } };
}
function ready(report: FiveDayReport) {
  assert.equal(report.status, "ready", JSON.stringify(report));
  return report as Extract<FiveDayReport, { status: "ready" }>;
}
const intervalEnd = (utc: number) => Math.ceil(utc / hour) * hour;

for (const window of [false, true]) test("day-four passage shows all six scenarios without a download: " + (window ? "departure window" : "single departure"), async () => {
  const { b, passage, panel, toggle, text } = await setup(window ? { localEnd: "2026-12-22T02:15" } : {});
  const calls = b.calls();
  assert.equal(panel.element.hidden, false);
  assert.ok(!panel.element.open);
  assert.equal(text(), "", "nothing is calculated while collapsed");
  toggle(true);
  assert.equal(b.calls(), calls);
  assert.deepEqual([...panel.element.querySelectorAll("[data-scenario]")].map(row => row.getAttribute("data-scenario")), scenarios.map(s => s.id));
  const { rows, horizon } = ready(runFiveDayGustReplay(passage, b.now()));
  assert.equal(horizon, start + 119 * hour);
  const arrive = Date.parse(passage.card.arriveUtc);
  for (const row of rows) {
    assert.equal(row.status, "completed", row.id + " " + row.reason);
    const shift = row.id === "earlier" ? 3 * hour : 0, added = row.id === "gust" || row.id === "combined" ? 10 : 0;
    assert.ok(Math.abs(row.original.peakKn! - gustAt(intervalEnd(arrive) + shift) - added) < 1e-9, row.id);
    assert.ok(Math.abs(row.retimed.peakKn! - gustAt(intervalEnd(row.arrivalUtc!) + shift) - added) < 1e-9, row.id);
    for (const gust of [row.original, row.retimed]) assert.ok(gust.required > 0 && gust.covered === gust.required);
  }
  const [base, sustained, gust, combined] = rows;
  assert.ok(Math.abs(base.arrivalUtc! - arrive) <= 1);
  assert.ok(sustained.arrivalUtc! < base.arrivalUtc! - hour / 2, "more wind retimes the passage");
  assert.ok(sustained.retimed.peakKn! < sustained.original.peakKn!, "earlier arrival misses the last gusts");
  assert.equal(gust.arrivalUtc, base.arrivalUtc);
  assert.equal(combined.arrivalUtc, sustained.arrivalUtc);
  assert.match(text(), /not predictions.*Open-Meteo.*Retrieved 2026-12-19 00:00 UTC, 0 min old.*Hourly values end 2026-12-23 23:00 UTC.*may be interpolated/);
  assert.match(panel.element.querySelector("summary")!.textContent!, /experimental five-day/);
});

test("trip limits fail with the leg named, and original-time gusts stay visible", async () => {
  const { b, passage, toggle, text } = await setup({ maxWindKn: "15" });
  const { rows } = ready(runFiveDayGustReplay(passage, b.now()));
  assert.deepEqual(rows.map(row => row.status), ["completed", "failed", "completed", "failed", "completed", "completed"]);
  const failed = rows[1];
  assert.deepEqual([failed.reason, failed.leg, failed.tripRule, failed.arrivalUtc], ["Wind limit", 1, true, undefined]);
  assert.ok(failed.original.peakKn! > 0);
  assert.deepEqual(failed.retimed, { covered: 0, required: 0, seenKn: undefined, reason: "no leg completed" });
  toggle(true);
  assert.match(text(), /Failed · Wind limit \(your trip setting\) · leg 1 · arrival Unknown/);
  assert.match(text(), /not vessel limits/);
});

test("anything past the last hourly value is unknown, but a breach before it still fails", async () => {
  const { b, passage } = await setup({ local: "2026-12-23T16:00" });
  const { rows } = ready(runFiveDayGustReplay(passage, b.now()));
  const earlier = rows[5];
  assert.ok(Date.parse(passage.card.arriveUtc) + 3 * hour > start + 119 * hour);
  assert.equal(rows[0].status, "completed");
  assert.deepEqual([earlier.status, earlier.reason, earlier.arrivalUtc], ["unknown", "beyond the forecast horizon", undefined]);
  assert.deepEqual(earlier.original, { covered: 0, required: 0, reason: "beyond the forecast horizon" });
  assert.equal(earlier.retimed.peakKn, undefined);
  assert.match(earlier.retimed.reason!, /completed legs only/);
  // Wind rises above the limit only at the end of the data, which just the shifted scenario reaches.
  for (const cell of passage.weather.forecasts) cell.wind.values.set(start + 118 * hour, 40);
  const breached = ready(runFiveDayGustReplay(passage, b.now())).rows;
  assert.equal(breached[5].status, "failed");
  assert.equal(breached[5].reason, "Wind limit");
});

test("missing gusts read unknown with a count, never zero or a full peak", async () => {
  const { b, passage, toggle, text } = await setup();
  const gap = intervalEnd(Date.parse(passage.card.leaveUtc) + 1);
  for (const cell of passage.weather.forecasts) { cell.gust!.values.set(gap, null); cell.gust!.quality = "partial"; }
  const [base] = ready(runFiveDayGustReplay(passage, b.now())).rows;
  assert.equal(base.status, "completed");
  assert.equal(base.original.peakKn, undefined);
  assert.ok(base.original.covered < base.original.required && base.original.seenKn! > 0);
  toggle(true);
  assert.match(text(), /Unknown · gust data missing · \d+\/\d+ cell-hours · highest sampled/);
  for (const cell of passage.weather.forecasts) {
    for (const key of cell.gust!.values.keys()) cell.gust!.values.set(key, null);
    cell.gust!.quality = "unknown";
  }
  for (const row of ready(runFiveDayGustReplay(passage, b.now())).rows) for (const gust of [row.original, row.retimed]) {
    assert.deepEqual([gust.peakKn, gust.seenKn, gust.covered], [undefined, undefined, 0]);
    assert.equal(gust.reason, "gust data missing");
  }
});

test("missing wind or waves stop the replay as unknown", async () => {
  const { b, passage } = await setup();
  // The second gap is where the scenario with earlier weather reads.
  for (const cell of passage.weather.forecasts) for (const h of [2, 5]) cell.waves.values.set(Date.parse(passage.card.leaveUtc) + h * hour, null);
  for (const row of ready(runFiveDayGustReplay(passage, b.now())).rows) {
    assert.deepEqual([row.status, row.reason, row.arrivalUtc, row.retimed.peakKn], ["unknown", "Missing coverage", undefined, undefined]);
  }
});

test("tack and gybe delays leave gusts unknown while arrival stays visible", async () => {
  const { b, passage } = await setup({ from: 44 });
  assert.ok(passage.route!.manoeuvres > 0);
  const [base] = ready(runFiveDayGustReplay(passage, b.now())).rows;
  assert.equal(base.status, "completed");
  assert.ok(base.arrivalUtc);
  for (const gust of [base.original, base.retimed]) assert.deepEqual(gust, { covered: 0, required: 0, reason: "tack or gybe delay not supported" });
});

test("currents are replayed and disclosed as unshifted", async () => {
  const { b, passage, toggle, text } = await setup({ currents: true });
  assert.equal(ready(runFiveDayGustReplay(passage, b.now())).currents, true);
  toggle(true);
  assert.match(text(), /Currents are not changed or shifted/);
});

test("expired, departed, unbound, oversized or altered passages are unavailable", async () => {
  const { b, passage } = await setup();
  const reason = (next: Passage, now = b.now()) => {
    const report = runFiveDayGustReplay(next, now);
    assert.equal(report.status, "unavailable");
    return (report as { reason: string }).reason;
  };
  assert.match(reason(passage, start + cacheAge), /expired/);
  assert.match(reason(passage, Date.parse(passage.card.leaveUtc) + 1), /Departure has passed/);
  assert.match(reason({ ...passage, route: undefined }), /no matching weather route/);
  assert.match(reason({ ...passage, route: { ...passage.route!, legs: Array(fiveDayLimits.legs + 1).fill(passage.route!.legs[0]) } }), /supported replay size/);
  assert.match(reason({ ...passage, card: { ...passage.card, miles: 1 } }), /no longer matches/);
  passage.weather.forecasts[0].gust!.source = "another route";
  assert.match(reason(passage), /do not match/);
});

test("inputs stay unchanged and repeated runs agree", async () => {
  const { b, passage } = await setup();
  const before = structuredClone({ route: passage.route, forecasts: passage.weather.forecasts, card: passage.card });
  assert.deepEqual(runFiveDayGustReplay(passage, b.now()), runFiveDayGustReplay(passage, b.now()));
  assert.deepEqual({ route: passage.route, forecasts: passage.weather.forecasts, card: passage.card }, before);
});

test("switching, resetting and recalculating never leave another option's result", async () => {
  const { passage, panel, toggle, text, use, view, settings, settle, clock } = await setup();
  toggle(true);
  const table = panel.element.querySelector("table");
  panel.sync();
  assert.equal(panel.element.querySelector("table"), table, "an unchanged selection is not recalculated");
  use({ ...passage, card: { ...passage.card, id: "second", label: "Second option" } });
  assert.match(text(), /Second option/);
  use({ ...passage, route: undefined, card: { ...passage.card, id: "third", label: "Third option" } });
  assert.match(text(), /Third option.*Unknown · This option has no matching weather route/);
  assert.equal(panel.element.querySelector("table"), null);
  assert.equal(clock.run, undefined);
  use(undefined);
  assert.ok(text().includes(passage.card.label));
  toggle(false);
  assert.equal(text(), "");
  toggle(true);
  panel.reset();
  assert.ok(panel.element.hidden && !panel.element.open);
  assert.equal(text(), "");
  assert.equal(clock.run, undefined);
  panel.sync();
  toggle(true);
  assert.ok(text());
  view.enter({ settings, grid });
  assert.ok(view.busy);
  assert.equal(text(), "", "recalculating clears the old result at once");
  await settle();
  assert.equal(panel.element.hidden, false);
});

for (const event of ["timer", "visibilitychange", "pageshow"]) test("expiry and departure replace an open result via " + event, async () => {
  for (const [local, delay, message] of [["2026-12-22T02:00", cacheAge, /Unknown · Forecast expired/], ["2026-12-19T02:00", 2 * hour + 1, /Unknown · Departure has passed/]] as const) {
    const { b, clock, toggle, text, panel, document } = await setup({ local });
    toggle(true);
    assert.equal(clock.delay, delay);
    b.advance(delay);
    if (event === "timer") clock.run!();
    else (event === "pageshow" ? document.defaultView! : document).dispatchEvent(new document.defaultView!.Event(event));
    assert.match(text(), message);
    assert.equal(panel.element.querySelector("table"), null);
    assert.equal(clock.run, undefined);
  }
});
