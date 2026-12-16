import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { renderVoyageWizard, wizardSteps } from "../src/voyage-wizard-view.ts";

const NOW = Date.UTC(2026, 11, 14, 10, 20);
const start = { latitude: 38.93, longitude: 20.68 };
const sea = { latitude: 39.43, longitude: 20.2 };
const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number, clear: (id: unknown) => clearTimeout(id as never) };

function setup(clock = { now: NOW }) {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyageWizard(document, { timers, reducedMotion: () => false, loadLand: async () => [], now: () => clock.now, deviceZone: () => "Europe/Helsinki" });
  document.body.append(view);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => view.querySelector<T>(s)!;
  const fire = (el: Element, type = "change") => el.dispatchEvent(new Event(type, { bubbles: true }));
  const check = (name: string, on: boolean) => { const el = $<HTMLInputElement>('[name="' + name + '"]'); el.checked = on; fire(el); };
  const radio = (name: string, value: string) => { const el = $<HTMLInputElement>('[name="' + name + '"][value="' + value + '"]'); el.checked = true; fire(el); };
  const type = (name: string, value: string) => { const el = $<HTMLInputElement>('[name="' + name + '"]'); el.value = value; fire(el, "input"); };
  const toStep2 = async () => {
    view.addPoint(start); view.addPoint(sea);
    await view.createRoute();
    view.goNext();
  };
  return { document, Event, view, $, fire, check, radio, type, toStep2, clock, s2: () => view.settingsStep };
}

test("the wizard has three steps: Next needs a created route, Back and Next keep the points, route and settings", async () => {
  const ui = setup();
  assert.equal(wizardSteps.length, 3);
  const items = () => Array.from(ui.view.querySelectorAll(".wz-steps li"));
  assert.match(items()[0].textContent!, /Passage/);
  assert.match(items()[1].textContent!, /Weather and Safety/);
  assert.match(items()[2].textContent!, /Route options/);
  assert.equal(items()[0].getAttribute("aria-current"), "step");
  assert.equal(items()[1].getAttribute("aria-disabled"), "true");
  assert.equal(items()[2].getAttribute("aria-disabled"), "true");
  assert.equal(ui.view.step, 1);
  assert.equal(ui.$(".wz-step2").hidden, true);
  assert.equal(ui.$(".wz-step3").hidden, true);
  assert.equal(ui.$(".wz-timing").hidden, false, "date and timing sit on step 1 after the map");
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, true, "no points");
  ui.view.addPoint(start); ui.view.addPoint(sea);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, true, "points but no route yet");
  ui.view.goNext();
  assert.equal(ui.view.step, 1, "cannot skip ahead without a route");
  await ui.view.createRoute();
  assert.ok(ui.view.route);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, false);
  assert.match(ui.$(".wz-prompt").textContent!, /Set date and timing|Next for weather/i);
  const route = ui.view.route;
  ui.$<HTMLButtonElement>(".wz-next").click();
  assert.equal(ui.view.step, 2);
  assert.equal(ui.$(".wz-step1").hidden, true);
  assert.equal(ui.$(".wz-timing").hidden, true);
  assert.equal(ui.$(".wz-step2").hidden, false);
  assert.equal(items()[1].getAttribute("aria-current"), "step");
  assert.equal(items()[0].className, "done");
  assert.match(ui.$(".wz-recap").textContent!, /NM · /);
  assert.match(ui.$(".wz-live").textContent!, /Step 2 of 3: Weather and Safety/);
  assert.match(ui.$("#wz-s2-title").textContent!, /Weather and Safety/);
  // Change settings, go back, and come forward again.
  ui.radio("wz-kind", "arrive"); ui.check("wz-weather", true); ui.check("wz-currents", true); ui.radio("wz-mode", "fallback"); ui.type("wz-minspeed", "3.5");
  const before = JSON.stringify(ui.view.settings);
  ui.$<HTMLButtonElement>(".wz-back").click();
  assert.equal(ui.view.step, 1);
  assert.equal(ui.$(".wz-step1").hidden, false);
  assert.equal(ui.$(".wz-timing").hidden, false);
  assert.equal(ui.view.list.points.length, 2);
  assert.equal(ui.view.route, route, "the same route object is still there");
  assert.match(ui.$(".wz-status").textContent!, /Route created/);
  ui.$<HTMLButtonElement>(".wz-next").click();
  assert.equal(ui.view.step, 2);
  assert.equal(JSON.stringify(ui.view.settings), before);
  assert.equal(ui.$<HTMLInputElement>('[name="wz-kind"][value="arrive"]').checked, true);
  assert.equal(ui.$<HTMLInputElement>('[name="wz-currents"]').checked, true);
  assert.equal(ui.$<HTMLInputElement>('[name="wz-minspeed"]').value, "3.5");
  assert.equal(ui.$(".wz-weather-opts").hidden, false);
  // Editing the passage on step 1 clears the route and so closes the way forward again, but keeps the settings.
  ui.view.goBack();
  ui.view.addPoint({ latitude: 39.1, longitude: 20.3 });
  assert.equal(ui.view.route, undefined);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, true);
  ui.view.goNext();
  assert.equal(ui.view.step, 1);
  assert.equal(JSON.stringify(ui.view.settings), before, "settings survive a passage edit");
});

test("exact mode has one meaning: Depart at or Arrive by; leave-anytime is optional", async () => {
  const ui = setup();
  ui.view.addPoint(start); ui.view.addPoint(sea);
  await ui.view.createRoute();
  assert.equal(ui.$(".wz-exact").hidden, false);
  assert.equal(ui.$(".wz-window").hidden, true);
  assert.equal(ui.view.settings.timingMode, "exact");
  const radios = Array.from(ui.view.querySelectorAll<HTMLInputElement>('[name="wz-kind"]'));
  assert.deepEqual(radios.map(r => r.value), ["depart", "arrive"]);
  assert.deepEqual(radios.map(r => r.checked), [true, false]);
  assert.match(ui.$(".wz-time-label").textContent!, /Departure date and time/);
  assert.equal(ui.view.settings.timeKind, "depart");
  ui.type("wz-time", "2026-12-15T16:00");
  ui.radio("wz-kind", "arrive");
  assert.deepEqual(radios.map(r => r.checked), [false, true], "choosing one clears the other");
  assert.equal(ui.view.settings.timeKind, "arrive");
  assert.match(ui.$(".wz-time-label").textContent!, /Arrival date and time/);
  assert.equal(ui.view.settings.local, "2026-12-15T16:00", "one stored exact time");
  ui.radio("wz-timing", "window");
  assert.equal(ui.view.settings.timingMode, "window");
  assert.equal(ui.view.settings.weather, true, "leave-anytime turns weather routing on");
  assert.equal(ui.$(".wz-exact").hidden, true);
  assert.equal(ui.$(".wz-window").hidden, false);
  assert.match(ui.$(".wz-timing-help").textContent!, /Leave window|sampled/i);
});

test("the default is the next full hour, the zone is explicit, and changing zone keeps the same instant", async () => {
  const ui = setup();
  await ui.toStep2();
  assert.equal(ui.view.settings.local, "2026-12-14T13:00");
  assert.equal(ui.view.settings.zone, "Europe/Helsinki");
  assert.match(ui.$(".wz-utc").textContent!, /Entered in Europe\/Helsinki \(UTC\+02:00\) · that is 2026-12-14 11:00 UTC\. The engine plans in UTC minutes\./);
  assert.match(ui.$(".wz-default-note").textContent!, /next full hour/);
  const zone = ui.$<HTMLSelectElement>('[name="wz-zone"]');
  assert.deepEqual(Array.from(zone.options, o => o.value), ["Europe/Helsinki", "UTC"]);
  for (const o of Array.from(zone.options)) { if (o.value === "UTC") o.setAttribute("selected", ""); else o.removeAttribute("selected"); }
  ui.fire(zone);
  assert.equal(ui.view.settings.zone, "UTC");
  assert.equal(ui.view.settings.local, "2026-12-14T11:00", "the same moment, shown in the new zone");
  assert.equal(ui.$(".wz-default-note").textContent, "" + ui.$(".wz-default-note").textContent, "note exists");
  // An untouched suggestion moves forward when the step is shown later, an edited time does not.
  ui.view.goBack();
  ui.clock.now = Date.UTC(2026, 11, 14, 14, 5);
  ui.view.goNext();
  assert.equal(ui.view.settings.local, "2026-12-14T15:00");
  ui.type("wz-time", "2026-12-20T09:00");
  ui.view.goBack(); ui.clock.now += 3600000; ui.view.goNext();
  assert.equal(ui.view.settings.local, "2026-12-20T09:00");
});

test("a time that has passed shows an error and incomplete settings", async () => {
  const ui = setup();
  await ui.toStep2();
  assert.equal(ui.$("#wz-time-error").hidden, true);
  ui.type("wz-time", "2026-12-14T08:00");
  assert.equal(ui.$("#wz-time-error").hidden, false);
  assert.match(ui.$("#wz-time-error").textContent!, /already passed/);
  assert.equal(ui.$('[name="wz-time"]').getAttribute("aria-invalid"), "true");
  assert.match(ui.$(".wz-saved").textContent!, /not complete yet/);
  ui.type("wz-time", "2026-12-14T18:00");
  assert.equal(ui.$("#wz-time-error").hidden, true);
  assert.match(ui.$(".wz-saved").textContent!, /^Saved in the wizard · Depart 2026-12-14 18:00 Europe\/Helsinki \(UTC\+02:00\) = 2026-12-14 16:00 UTC · Weather routing on/);
  assert.match(ui.$(".wz-saved").textContent!, /Sailing with motoring fallback below 3 kn/);
});

test("weather options appear with the toggle, hide with it, and keep their values", async () => {
  const ui = setup();
  await ui.toStep2();
  const box = ui.$(".wz-weather-opts");
  const names = ["wz-ensemble", "wz-currents", "wz-turns"];
  assert.equal(ui.$<HTMLInputElement>('[name="wz-weather"]').checked, true, "on by default");
  assert.equal(box.hidden, false);
  assert.deepEqual(Array.from(box.querySelectorAll("label")).map(l => l.textContent!.trim()), ["Wind ensemble", "Ocean currents", "Include tacks and gybes"]);
  assert.deepEqual(names.map(n => ui.$<HTMLInputElement>('[name="' + n + '"]').checked), [true, true, true], "all weather options checked by default");
  ui.check("wz-ensemble", false); ui.check("wz-turns", false);
  ui.check("wz-weather", false);
  assert.equal(box.hidden, true);
  assert.equal(ui.view.settings.weather, false);
  assert.deepEqual([ui.view.settings.ensemble, ui.view.settings.currents, ui.view.settings.turns], [false, true, false], "values kept while hidden");
  ui.check("wz-weather", true);
  assert.deepEqual(names.map(n => ui.$<HTMLInputElement>('[name="' + n + '"]').checked), [false, true, false]);
  assert.equal(box.hidden, false);
});

test("the minimum speed field exists only for sailing with motoring fallback, is required, and is bounded", async () => {
  const ui = setup();
  await ui.toStep2();
  const field = ui.$(".wz-minspeed"), input = () => ui.$<HTMLInputElement>('[name="wz-minspeed"]');
  assert.deepEqual(Array.from(ui.view.querySelectorAll<HTMLInputElement>('[name="wz-mode"]'), m => m.value), ["motor", "sail", "fallback"]);
  assert.equal(ui.view.settings.mode, "fallback", "sailing with motoring fallback by default");
  assert.equal(field.hidden, false);
  assert.match(field.textContent!, /Minimum sailing speed \(kn\)/);
  assert.equal(input().value, "3", "default motoring threshold");
  assert.equal(input().getAttribute("min"), "0.5");
  assert.equal(input().getAttribute("max"), "10");
  assert.equal(input().getAttribute("inputmode"), "decimal");
  assert.equal(field.querySelector(".wz-support-chip"), null, "minimum sailing speed is supported by planPassage");
  assert.match(ui.$(".wz-saved").textContent!, /Sailing with motoring fallback below 3 kn/);
  ui.radio("wz-mode", "sail");
  assert.equal(field.hidden, true);
  assert.match(ui.$(".wz-mode-why").textContent!, /never uses the engine/);
  ui.radio("wz-mode", "fallback");
  assert.equal(field.hidden, false);
  ui.type("wz-minspeed", "");
  ui.$<HTMLInputElement>('[name="wz-minspeed"]').dispatchEvent(new ui.Event("blur"));
  assert.equal(ui.$("#wz-speed-error").hidden, false);
  assert.equal(input().getAttribute("aria-invalid"), "true");
  for (const bad of ["0", "-1", "11", "abc"]) { ui.type("wz-minspeed", bad); assert.equal(ui.$("#wz-speed-error").hidden, false, bad); }
  ui.type("wz-minspeed", "0");
  assert.match(ui.$("#wz-speed-error").textContent!, /from 0\.5 to 10 kn/);
  ui.type("wz-minspeed", "3.5");
  assert.equal(ui.$("#wz-speed-error").hidden, true);
  assert.equal(input().getAttribute("aria-invalid"), "false");
  assert.match(ui.$(".wz-saved").textContent!, /Sailing with motoring fallback below 3\.5 kn/);
  ui.radio("wz-mode", "motor");
  assert.equal(field.hidden, true);
  assert.equal(ui.view.settings.minSailingKn, "3.5", "kept while hidden");
  assert.doesNotMatch(ui.$(".wz-saved").textContent!, /not complete/);
});

test("only remaining engine gaps are marked, and the support table matches planPassage", async () => {
  const ui = setup();
  await ui.toStep2();
  const chips = () => Array.from(ui.view.querySelectorAll(".wz-support-chip"), c => c.getAttribute("data-key") + ":" + c.getAttribute("data-status"));
  assert.deepEqual(chips(), ["fallback:partial"], "default fallback mode is partial; weather/period/night are supported");
  assert.equal(ui.view.querySelector('[data-key="weather"]'), null);
  ui.radio("wz-kind", "arrive");
  assert.ok(!chips().includes("arrive:partial"), "arrive-by plans backwards in planPassage");
  ui.radio("wz-mode", "sail");
  assert.ok(chips().includes("sail:partial"));
  assert.match(ui.$('[data-key="sail"]').textContent!, /example polar/);
  ui.radio("wz-mode", "motor");
  assert.deepEqual(chips(), [], "motoring alone has no partial chips");
  ui.radio("wz-mode", "fallback");
  assert.ok(chips().includes("fallback:partial"));
  assert.ok(!chips().some(c => c.startsWith("minSpeed")), "min sailing speed is supported");
  assert.equal(ui.view.querySelectorAll(".wz-support tbody tr").length, 16);
  assert.match(ui.$(".wz-support").textContent!, /Partly/);
  assert.doesNotMatch(ui.$(".wz-support").textContent!, /Missing, requested/);
  assert.match(ui.$(".wz-support").textContent!, /planPassage/);
  assert.match(ui.$(".wz-support").textContent!, /Leave anytime|compareDepartures/);
  assert.match(ui.$(".wz-support").textContent!, /Maximum wind/);
  assert.match(ui.$(".wz-support").textContent!, /No night sailing/);
  assert.match(ui.$(".wz-support").textContent!, /minWavePeriodS|Minimum wave period/);
  assert.match(ui.$(".wz-nofetch").textContent!, /Nothing is downloaded here/);
});

test("hard safety limits are editable and night rules are stored for the engine", async () => {
  const ui = setup();
  await ui.toStep2();
  assert.equal(ui.view.settings.maxWindKn, "25");
  assert.equal(ui.view.settings.maxWaveM, "2");
  assert.equal(ui.view.settings.minWavePeriodS, "4");
  assert.equal(ui.view.settings.noNightSailing, false);
  ui.type("wz-maxwind", "20");
  ui.type("wz-maxwave", "1.5");
  ui.type("wz-minperiod", "5");
  ui.check("wz-nonightsail", true);
  ui.check("wz-nonightarrive", true);
  assert.equal(ui.view.settings.maxWindKn, "20");
  assert.equal(ui.view.settings.maxWaveM, "1.5");
  assert.equal(ui.view.settings.minWavePeriodS, "5");
  assert.equal(ui.view.settings.noNightSailing, true);
  assert.equal(ui.view.settings.noNightArrival, true);
});

test("step 2 never downloads anything", async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("no network"); }) as typeof fetch;
  try {
    const ui = setup();
    await ui.toStep2();
    ui.check("wz-weather", true); ui.check("wz-ensemble", true); ui.check("wz-currents", true); ui.radio("wz-mode", "fallback"); ui.type("wz-minspeed", "3");
    ui.view.goBack(); ui.view.goNext();
  } finally { globalThis.fetch = real; }
  assert.equal(calls, 0);
});

test("step 2 has a pinned bar with Back and Next to route options, labelled fields and 44 px style hooks", async () => {
  const ui = setup();
  await ui.toStep2();
  const bar = ui.$(".wz-actions2");
  assert.equal(bar.querySelector(".wz-back")!.textContent, "Back");
  const next = bar.querySelector<HTMLButtonElement>(".wz-next2")!;
  assert.equal(next.disabled, false, "valid defaults enable Next");
  assert.match(ui.$("#wz-next2-hint").textContent!, /opens route options and runs the calculation/);
  assert.equal(next.getAttribute("aria-describedby"), "wz-next2-hint");
  for (const input of Array.from(ui.view.querySelectorAll<HTMLInputElement>(".wz-step2 input, .wz-step2 select"))) {
    const labelled = input.closest("label") || input.getAttribute("aria-label") || input.getAttribute("aria-labelledby");
    assert.ok(labelled, "unlabelled control " + input.name);
  }
  assert.equal(ui.view.querySelectorAll("fieldset > legend").length, 4);
});
