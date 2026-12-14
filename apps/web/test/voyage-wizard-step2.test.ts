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

test("the wizard has two real steps: Next needs a created route, Back and Next keep the points, route and settings", async () => {
  const ui = setup();
  assert.equal(wizardSteps.length, 2);
  const items = () => Array.from(ui.view.querySelectorAll(".wz-steps li"));
  assert.match(items()[0].textContent!, /Passage/);
  assert.match(items()[1].textContent!, /Date & weather/);
  assert.equal(items()[0].getAttribute("aria-current"), "step");
  assert.equal(items()[1].getAttribute("aria-disabled"), "true");
  assert.equal(ui.view.step, 1);
  assert.equal(ui.$(".wz-step2").hidden, true);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, true, "no points");
  ui.view.addPoint(start); ui.view.addPoint(sea);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, true, "points but no route yet");
  ui.view.goNext();
  assert.equal(ui.view.step, 1, "cannot skip ahead without a route");
  await ui.view.createRoute();
  assert.ok(ui.view.route);
  assert.equal(ui.$<HTMLButtonElement>(".wz-next").disabled, false);
  assert.match(ui.$(".wz-prompt").textContent!, /Press Next/);
  const route = ui.view.route;
  ui.$<HTMLButtonElement>(".wz-next").click();
  assert.equal(ui.view.step, 2);
  assert.equal(ui.$(".wz-step1").hidden, true);
  assert.equal(ui.$(".wz-step2").hidden, false);
  assert.equal(items()[1].getAttribute("aria-current"), "step");
  assert.equal(items()[0].className, "done");
  assert.match(ui.$(".wz-recap").textContent!, /NM · /);
  assert.match(ui.$(".wz-live").textContent!, /Step 2 of 2: Date & weather/);
  // Change settings, go back, and come forward again.
  ui.radio("wz-kind", "arrive"); ui.check("wz-weather", true); ui.check("wz-currents", true); ui.radio("wz-mode", "fallback"); ui.type("wz-minspeed", "3.5");
  const before = JSON.stringify(ui.view.settings);
  ui.$<HTMLButtonElement>(".wz-back").click();
  assert.equal(ui.view.step, 1);
  assert.equal(ui.$(".wz-step1").hidden, false);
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

test("there is one time input and one meaning for it: Depart at or Arrive by, never both", async () => {
  const ui = setup();
  await ui.toStep2();
  assert.equal(ui.view.querySelectorAll('input[type="datetime-local"]').length, 1);
  assert.equal(ui.view.querySelectorAll('input[type="date"], input[type="time"]').length, 0);
  const radios = Array.from(ui.view.querySelectorAll<HTMLInputElement>('[name="wz-kind"]'));
  assert.deepEqual(radios.map(r => r.value), ["depart", "arrive"]);
  assert.deepEqual(radios.map(r => r.checked), [true, false]);
  assert.match(ui.$(".wz-time-label").textContent!, /Departure date and time/);
  assert.match(ui.view.querySelector(".wz-seg")!.textContent!, /Depart at.*Arrive by/);
  assert.equal(ui.view.settings.timeKind, "depart");
  ui.type("wz-time", "2026-12-15T16:00");
  ui.radio("wz-kind", "arrive");
  assert.deepEqual(radios.map(r => r.checked), [false, true], "choosing one clears the other");
  assert.equal(ui.view.settings.timeKind, "arrive");
  assert.match(ui.$(".wz-time-label").textContent!, /Arrival date and time/);
  assert.equal(ui.view.settings.local, "2026-12-15T16:00", "one stored time");
  assert.deepEqual(Object.keys(ui.view.settings).filter(k => /depart|arriv|window|time/i.test(k)).sort(), ["timeKind"], "no second time and no window in the state");
  assert.equal(ui.view.querySelector('[name*="window" i]'), null);
});

test("the default is the next full hour, the zone is explicit, and changing zone keeps the same instant", async () => {
  const ui = setup();
  await ui.toStep2();
  assert.equal(ui.view.settings.local, "2026-12-14T13:00");
  assert.equal(ui.view.settings.zone, "Europe/Helsinki");
  assert.match(ui.$(".wz-utc").textContent!, /Entered in Europe\/Helsinki \(UTC\+02:00\) · that is 2026-12-14 11:00 UTC\. The engine works in UTC\./);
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
  assert.match(ui.$(".wz-saved").textContent!, /^Saved in the wizard · Depart 2026-12-14 18:00 Europe\/Helsinki \(UTC\+02:00\) = 2026-12-14 16:00 UTC · Weather routing off · Motoring/);
});

test("weather options appear with the toggle, hide with it, and keep their values", async () => {
  const ui = setup();
  await ui.toStep2();
  const box = ui.$(".wz-weather-opts");
  const names = ["wz-ensemble", "wz-currents", "wz-turns"];
  assert.equal(ui.$<HTMLInputElement>('[name="wz-weather"]').checked, false, "off by default");
  assert.equal(box.hidden, true);
  assert.deepEqual(Array.from(box.querySelectorAll("label")).map(l => l.textContent!.trim()), ["Wind ensemble", "Ocean currents", "Include tacks and gybes"]);
  ui.check("wz-weather", true);
  assert.equal(box.hidden, false);
  assert.deepEqual(names.map(n => ui.$<HTMLInputElement>('[name="' + n + '"]').checked), [false, false, false]);
  ui.check("wz-ensemble", true); ui.check("wz-turns", true);
  ui.check("wz-weather", false);
  assert.equal(box.hidden, true);
  assert.equal(ui.view.settings.weather, false);
  assert.deepEqual([ui.view.settings.ensemble, ui.view.settings.currents, ui.view.settings.turns], [true, false, true], "values kept while hidden");
  ui.check("wz-weather", true);
  assert.deepEqual(names.map(n => ui.$<HTMLInputElement>('[name="' + n + '"]').checked), [true, false, true]);
  assert.equal(box.hidden, false);
});

test("the minimum speed field exists only for sailing with motoring fallback, is required, and is bounded", async () => {
  const ui = setup();
  await ui.toStep2();
  const field = ui.$(".wz-minspeed"), input = () => ui.$<HTMLInputElement>('[name="wz-minspeed"]');
  assert.deepEqual(Array.from(ui.view.querySelectorAll<HTMLInputElement>('[name="wz-mode"]'), m => m.value), ["motor", "sail", "fallback"]);
  assert.equal(ui.view.settings.mode, "motor");
  assert.equal(field.hidden, true);
  ui.radio("wz-mode", "sail");
  assert.equal(field.hidden, true);
  assert.match(ui.$(".wz-mode-why").textContent!, /never uses the engine/);
  ui.radio("wz-mode", "fallback");
  assert.equal(field.hidden, false);
  assert.match(field.textContent!, /Minimum sailing speed \(kn\)/);
  assert.equal(input().value, "", "no invented default");
  assert.equal(input().getAttribute("min"), "0.5");
  assert.equal(input().getAttribute("max"), "10");
  assert.equal(input().getAttribute("inputmode"), "decimal");
  assert.match(field.textContent!, /Needs engine support \(requested\)/);
  assert.match(ui.$(".wz-saved").textContent!, /Enter the speed below which the engine is used/, "incomplete until entered");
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

test("controls the engine cannot honour are marked plainly, and the engine table is there", async () => {
  const ui = setup();
  await ui.toStep2();
  const chips = () => Array.from(ui.view.querySelectorAll(".wz-support-chip"), c => c.getAttribute("data-key") + ":" + c.getAttribute("data-status"));
  assert.deepEqual(chips().filter(c => !c.startsWith("minSpeed")), ["depart:partial", "weather:missing"]);
  assert.equal(ui.$(".wz-minspeed").hidden, true, "the threshold's note is inside the hidden field");
  assert.match(ui.$('[data-key="weather"]').textContent!, /Needs engine support \(requested\)/);
  ui.radio("wz-kind", "arrive");
  assert.ok(chips().includes("arrive:partial"));
  assert.match(ui.$('[data-key="arrive"]').textContent!, /deadline.*not planning backwards/);
  ui.radio("wz-mode", "sail");
  assert.ok(chips().includes("sail:partial"));
  ui.radio("wz-mode", "fallback");
  assert.ok(chips().includes("fallback:partial") && chips().includes("minSpeed:missing"));
  assert.equal(ui.view.querySelectorAll(".wz-support tbody tr").length, 10);
  assert.match(ui.$(".wz-support").textContent!, /Missing, requested/);
  assert.match(ui.$(".wz-nofetch").textContent!, /Nothing is downloaded here/);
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

test("step 2 has a pinned bar with Back and a disabled Next, labelled fields and 44 px style hooks", async () => {
  const ui = setup();
  await ui.toStep2();
  const bar = ui.$(".wz-actions2");
  assert.equal(bar.querySelector(".wz-back")!.textContent, "Back");
  const next = bar.querySelector<HTMLButtonElement>(".wz-next2")!;
  assert.equal(next.disabled, true);
  assert.match(ui.$("#wz-next2-hint").textContent!, /not been designed yet/);
  assert.equal(next.getAttribute("aria-describedby"), "wz-next2-hint");
  for (const input of Array.from(ui.view.querySelectorAll<HTMLInputElement>(".wz-step2 input, .wz-step2 select"))) {
    const labelled = input.closest("label") || input.getAttribute("aria-label") || input.getAttribute("aria-labelledby");
    assert.ok(labelled, "unlabelled control " + input.name);
  }
  assert.equal(ui.view.querySelectorAll("fieldset > legend").length, 3);
});
