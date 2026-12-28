import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { parseHTML } from "linkedom";
import { cacheAge, hour } from "../src/ionian-forecast.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { capturePassage, libraryKey, passageStore, validity, type Capture } from "../src/voyage-saved-passages.ts";
import { savedPassagesView } from "../src/voyage-saved-passages-view.ts";
import type { ResultsSummary } from "../src/voyage-wizard-results.ts";

const at = Date.parse("2026-12-29T00:00:00.000Z");
const iso = (h: number) => new Date(at + h * hour).toISOString();
const a = { latitude: 39, longitude: 20 };
const b = { latitude: 39.05, longitude: 20.02 };
const c = { latitude: 39.1, longitude: 20.1 };
const middle = { latitude: 39.042325, longitude: 20.03795 };
const settings = defaultSettings(at, "UTC");
const card = { id: "opt-1", label: "Alternative", selected: true, weatherUsed: true, miles: 10, hours: 2,
  leaveUtc: iso(1), arriveUtc: iso(3), positions: [a, middle, c],
  exposureLegs: [{ start: 1, end: 2, wind: 31, wave: 1 }, { start: 2.25, end: 3, wind: 13, wave: 1.2 }] };
const summary: ResultsSummary = { sourceNote: "Weather routing", defaultsNote: "Trip limits", weatherUsed: true,
  horizonUtc: iso(24), polarNote: "Example polar", cards: [
    { ...card, id: "opt-0", positions: [a, b, c], selected: false }, card,
  ] };
const calculation = { settings, points: [a, b, c], calculated: at, result: { weatherUsed: true },
  weather: { source: "cached", forecasts: [{ retrieved: at }] } } as unknown as Capture;
function memory() {
  const values = new Map<string, string>();
  let quota = false;
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (quota) throw Error("QuotaExceededError");
      values.set(key, value);
    },
  };
  return { values, storage, deny: () => { quota = true; },
    tab: () => passageStore(() => storage, async run => run(), () => at + 1000) };
}
const passage = capturePassage(calculation, summary);
const second = capturePassage({ ...calculation, result: { status: "compared" } as Capture["result"],
  settings: { ...settings, timingMode: "window" } },
  { ...summary, cards: [{ ...summary.cards[0], selected: true }] });

test("two offline passages retain exact selected geometry, timing gaps, trip breaches and immutable revisions", async () => {
  const disk = memory();
  const first = disk.tab();
  assert.deepEqual(first.browse(), []);
  const [original] = await first.change({ name: "One", passage });
  await first.change({ name: "Two", passage: second });
  await first.change({ planId: original.planId, passage: second });
  const offline = disk.tab();
  const [one, two] = offline.browse();
  assert.deepEqual(one.revisions[0], original.revisions[0]);
  assert.notEqual(one.planId, two.planId);
  assert.notEqual(one.revisions[0].revisionId, one.revisions[1].revisionId);
  assert.deepEqual(one.revisions[0].track, [a, middle, c]);
  assert.deepEqual(two.revisions[0].track, [a, b, c]);
  assert.deepEqual(one.revisions[0].waypoints, [a, b, c]);
  assert.equal(one.revisions[0].legs[1].start, at + 2.25 * hour);
  assert.match(one.revisions[0].evidence.join(" "), /Wind exceeded trip limit/);
  assert.match(validity(one.revisions[0], at + cacheAge), /Expired/);
  assert.match(validity(one.revisions[0], at - 1), /Unknown/);
  await offline.change({ planId: one.planId });
  assert.equal(disk.tab().browse()[0].archived, true);
  await assert.rejects(offline.change({ planId: one.planId, passage }), /archived/);
  assert.deepEqual(disk.tab().browse()[0].revisions, one.revisions);
  assert.deepEqual([...disk.values.keys()], [libraryKey]);
});

test("stale tabs, denial, quota, oversized and invalid data never replace saved records", async () => {
  const disk = memory();
  const first = disk.tab(), stale = disk.tab();
  first.browse();
  stale.browse();
  await first.change({ name: "Valid", passage });
  const raw = disk.values.get(libraryKey)!;
  await assert.rejects(stale.change({ name: "Stale", passage }), /another tab/);
  disk.deny();
  await assert.rejects(first.change({ name: "Quota", passage }), /space/);
  assert.equal(disk.values.get(libraryKey), raw);
  const denied = passageStore(() => { throw Error(); }, async run => run(), Date.now);
  assert.throws(denied.browse, /denied/);
  for (const bad of ["{", raw.replace('"version":1', '"version":3'), "x".repeat(1000001),
    raw.replace('"latitude":39', '"latitude":91'), raw.replace('"start":' + (at + hour), '"start":null')]) {
    disk.values.set(libraryKey, bad);
    assert.throws(first.browse, /Invalid or unsupported/);
    await assert.rejects(first.change({ name: "Unsafe", passage }), /Reload/);
    assert.equal(disk.values.get(libraryKey), bad);
  }
  assert.throws(() => capturePassage(calculation, { ...summary, cards: [{ ...card, positions: Array(2050) }] }));
});

test("inconsistent retrieval times and missing forecast evidence remain Unknown", () => {
  const mixed = { ...calculation.weather!, forecasts: [{ retrieved: at }, { retrieved: at - 1 }] };
  for (const weather of [undefined, mixed as Capture["weather"]]) {
    const p = capturePassage({ ...calculation, weather }, summary);
    assert.equal(p.forecast, null);
    assert.match(validity(p, at), /Unknown/);
    assert.match(p.evidence.join(" "), /Wind exceeded/);
  }
});

const tick = () => new Promise(resolve => setImmediate(resolve));
function click(root: HTMLElement, label: string) {
  const button = [...root.querySelectorAll("button")].find(b => b.textContent === label);
  assert.ok(button && !button.hidden, label);
  button.click();
}

test("read-only library works after expiry with no current result and reports storage errors", async () => {
  const { document } = parseHTML("<html></html>");
  const disk = memory(), store = disk.tab();
  store.browse();
  await store.change({ name: "Offline", passage });
  const view = savedPassagesView(document, disk.tab(), () => assert.fail("read attempted capture"), () => at + cacheAge);
  click(view.root, "Saved passages");
  click(view.root, "Open revision 1");
  const article = view.root.querySelector("article")!;
  assert.match(article.textContent!, /Expired forecast/);
  assert.match(article.textContent!, /39.042325/);
  assert.match(article.textContent!, /Wind exceeded trip limit/);
  disk.deny();
  click(view.root, "Archive");
  await tick();
  assert.match(view.root.querySelector("[role=status]")!.textContent!, /Save failed/);
  assert.equal(disk.tab().browse()[0].archived, false);
  view.destroy();
});

test("desktop MapLibre saves a timing result and reopens offline without planning or weather calls", async t => {
  // Node has no stylesheet loader or WebGL worker. Keep the actual three-step wizard and results view.
  const hooks = registerHooks({ load(url, context, next) {
    return url.endsWith(".css") || url.includes("maplibre-gl-worker")
      ? { format: "module", source: "export default {}", shortCircuit: true } : next(url, context);
  } });
  t.after(() => hooks.deregister());
  const { renderVoyageWizardMapLibre } = await import("../src/voyage-wizard-ml-view.ts");
  const { document, window } = parseHTML("<html><body></body></html>");
  const disk = memory();
  const original = Object.getOwnPropertyDescriptor(document, "defaultView");
  const desktop = new Proxy(window, { get(target, key) {
    if (key === "localStorage") return disk.storage;
    if (key === "navigator") return { locks: { request: async (_: string, run: () => unknown) => run() } };
    return Reflect.get(target, key);
  } });
  Object.defineProperty(document, "defaultView", { value: desktop, configurable: true });
  t.after(() => { if (original) Object.defineProperty(document, "defaultView", original); });
  let calls = 0;
  const grid = { route: [a, b, c].map(position => ({ position })), coverage: { covered: true }, routeNm: 10,
    legs: [{ from: a, to: b, nm: 4 }, { from: b, to: c, nm: 6 }] };
  const make = () => renderVoyageWizardMapLibre(document, {
    now: () => at, deviceZone: () => "UTC",
    route: async () => { calls++; return grid as Capture["grid"]; },
    desktopWeather: async () => { calls++; throw Error("offline"); },
    compare: async () => { calls++; throw Error("unexpected comparison"); },
    plan: async () => {
      calls++;
      return { weatherUsed: false, departureUtc: iso(1), arrivalUtc: iso(3), miles: 10,
        legs: grid.legs.map(l => ({ ...l, hours: l.nm / 5 })) };
    },
    createOptionsMap: () => ({ element: document.createElement("div"), setTracks() {}, onSelect() {},
      remeasure() {}, setColoring() {}, setWindBarbs() {}, setWaveMarks() {} }),
  });
  const wizard = make();
  wizard.addPoint(a);
  wizard.addPoint(c);
  await wizard.createRoute();
  wizard.goNext();
  assert.equal(wizard.step, 2);
  const weather = wizard.querySelector<HTMLInputElement>("[name=wz-weather]")!;
  weather.checked = false;
  weather.dispatchEvent(new window.Event("change"));
  wizard.goNext();
  await tick();
  assert.equal(wizard.step, 3);
  assert.equal(calls, 2, wizard.resultsStep.status);
  click(wizard, "Save passage");
  wizard.querySelector<HTMLInputElement>(".vl-library input")!.value = "Timing";
  click(wizard, "Save as new passage");
  await tick();
  assert.equal(wizard.querySelector(".vl-library [role=status]")!.textContent, "Passage saved.");
  const [stored] = disk.tab().browse();
  assert.deepEqual(stored.revisions[0].track, [a, b, c]);
  assert.equal(stored.revisions[0].legs[0].end, at + 1.8 * hour);
  assert.equal(stored.revisions[0].legs[0].windKn, null);
  click(wizard, "Save selected result as new revision");
  await tick();
  wizard.destroy();
  const restarted = make();
  click(restarted, "Saved passages");
  click(restarted, "Open revision 2");
  assert.match(restarted.querySelector(".vl-library article")!.textContent!, /Timing only/);
  click(restarted, "Archive");
  await tick();
  assert.equal(disk.tab().browse()[0].archived, true);
  assert.equal(restarted.step, 1);
  assert.equal(calls, 2);
  restarted.destroy();

  const { bench } = await import("./maplibre-bench.ts");
  const { desktopWeather } = await import("../src/voyage-desktop-weather.ts");
  const { desktopReassessment } = await import("../src/voyage-reassessment.ts");
  for (const timingMode of ["exact", "window"] as const) await t.test(timingMode + " preserves desktop bindings", async () => {
    const clock = bench();
    const binding = desktopReassessment(desktopWeather({
      experimentalGusts: true, now: clock.now, consent: () => true, note() {}, budget: async () => "",
      storage: memory().storage, request: clock.request,
    }));
    let calculations = 0;
    const planner = renderVoyageWizardMapLibre(document, {
      now: clock.now, deviceZone: () => "UTC", loadLand: async () => [],
      desktopWeather: binding.deps.desktopWeather,
      plan(...args) { calculations++; return binding.deps.plan(...args); },
      compare(...args) { calculations++; return binding.deps.compare(...args); },
    });
    try {
      planner.addPoint({ latitude: 38.4, longitude: 18.8 });
      planner.addPoint({ latitude: 38.72, longitude: 19.2 });
      await planner.createRoute();
      planner.goNext();
      planner.settingsStep.change({ timingMode, mode: "motor", currents: false, ensemble: false,
        local: "2026-12-19T02:00", localEnd: "2026-12-19T02:15", maxWaveM: "5" });
      planner.goNext();
      for (let i = 0; i < 800 && planner.resultsStep.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
      const selected = planner.results?.cards.find(c => c.selected);
      const bound = binding.selected(selected);
      assert.ok(bound?.route && bound.context && selected, planner.resultsStep.status);
      const downloads = clock.calls();
      clock.disconnect();
      click(planner, "Save passage");
      planner.querySelector<HTMLInputElement>(".vl-library input")!.value = timingMode;
      click(planner, "Save as new passage");
      await tick();
      assert.equal(planner.querySelector(".vl-library [role=status]")!.textContent, "Passage saved.");
      const record = disk.tab().browse().at(-1)!.revisions[0];
      assert.deepEqual(record.track, selected.positions);
      assert.equal(record.forecast?.retrieved, bound.weather.forecasts[0].retrieved);
      assert.equal(record.forecast?.expires, clock.now() + cacheAge);
      assert.equal(record.legs.length, bound.route.legs.length);
      assert.equal(binding.selected(selected)?.route, bound.route);
      assert.equal(binding.selected(selected)?.weather, bound.weather);
      planner.resultsStep.cancel();
      assert.equal(planner.querySelector<HTMLButtonElement>(".vl-save")!.hidden, true);
      assert.equal(clock.calls(), downloads);
      assert.equal(calculations, 1);
    } finally { planner.destroy(); }
  });
});
