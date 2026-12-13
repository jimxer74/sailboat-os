import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { AIS_ALARM_PRESETS as ENGINE_PRESETS, DEFAULT_AIS_ALARM_CONFIG as ENGINE_DEFAULT } from "../../../services/alarm-engine/src/ais-alarm-config.ts";
import {
  AIS_ALARM_PRESETS,
  DEFAULT_AIS_ALARM_CONFIG,
  describeFeed,
  ENGINE_NOT_UPDATED,
  loadAisAlarm,
  readAisAlarmForm,
  renderAisAlarmSection,
  resetAisAlarmDraft,
  saveAisAlarm,
  validateAisAlarm,
  type FetchLike,
} from "../src/ais-alarm-config.ts";

const { document, Event } = parseHTML("<!doctype html><html><body></body></html>");
(globalThis as { document?: unknown }).document = document;

type Call = { url: string; method: string; body?: unknown };

function fakeFetch(routes: Record<string, { status: number; body: unknown }>, calls: Call[] = []): FetchLike {
  return async (url, init) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body) : undefined });
    const route = routes[method + " " + url] ?? { status: 404, body: { error: "Not found." } };
    return { ok: route.status >= 200 && route.status < 300, status: route.status, json: async () => route.body };
  };
}

const saved = { enabled: true, ...AIS_ALARM_PRESETS.coastal };
const feed = { enabled: true, subscribed: true, ownShip: "valid", ownMissing: [], targetsTracked: 3, threats: [] };

function mount(fetchImpl?: FetchLike) {
  resetAisAlarmDraft();
  const section = renderAisAlarmSection({ fetchImpl, autoload: false });
  document.body.replaceChildren(section);
  return section;
}

function q<T extends Element = HTMLInputElement>(section: HTMLElement, selector: string): T {
  const node = section.querySelector(selector);
  assert.ok(node, selector);
  return node as unknown as T;
}

test("web presets and defaults mirror the alarm engine exactly", () => {
  assert.deepEqual(AIS_ALARM_PRESETS, ENGINE_PRESETS);
  assert.deepEqual(DEFAULT_AIS_ALARM_CONFIG, ENGINE_DEFAULT);
});

test("the card renders every control with units, off by default on the offshore preset", () => {
  const section = mount();
  assert.equal(q<HTMLElement>(section, "h2").textContent, "AIS CPA / TCPA alert");
  for (const label of ["Warn CPA (NM)", "Alarm CPA (NM)", "TCPA window (min)", "Min target speed (kn)", "Raise delay (s)", "Clear hysteresis (NM)"]) {
    assert.ok(section.textContent?.includes(label), label);
  }
  assert.equal(q(section, "#ais-alarm-enabled").checked, false);
  assert.equal(q<HTMLElement>(section, "#ais-alarm-armed-label").textContent, "Off");
  assert.equal(q(section, "#ais-alarm-ignore-moored").checked, true);
  assert.equal(q(section, "#ais-alarm-warn").value, "1");
  assert.equal(q<HTMLElement>(section, "#ais-alarm-preset").textContent, "Preset: Offshore");
  assert.equal(q(section, "button[data-ais-preset=offshore]").getAttribute("aria-pressed"), "true");
  assert.equal(q<HTMLButtonElement>(section, "#ais-alarm-save").disabled, true);
});

test("loading fills the form from the engine and shows the AIS feed", async () => {
  const section = mount();
  const result = await loadAisAlarm(section, fakeFetch({
    "GET /api/ais-alarm": { status: 200, body: saved },
    "GET /api/ais-alarm/status": { status: 200, body: feed },
  }));
  assert.equal(result, "loaded");
  assert.equal(q(section, "#ais-alarm-enabled").checked, true);
  assert.equal(q(section, "#ais-alarm-alarm").value, "0.25");
  assert.equal(q<HTMLElement>(section, "#ais-alarm-preset").textContent, "Preset: Coastal");
  assert.equal(q<HTMLElement>(section, "#ais-alarm-feed").textContent, "3 AIS targets tracked.");
  assert.equal(q<HTMLButtonElement>(section, "#ais-alarm-save").disabled, false);
});

test("an alarm engine without the new endpoint gives a clear restart message, not a crash", async () => {
  const section = mount();
  assert.equal(await loadAisAlarm(section, fakeFetch({})), "missing");
  assert.equal(q<HTMLElement>(section, "#ais-alarm-status").textContent, ENGINE_NOT_UPDATED);
  assert.equal(q<HTMLButtonElement>(section, "#ais-alarm-save").disabled, true);
  const down = mount();
  assert.equal(await loadAisAlarm(down, async () => { throw new TypeError("fetch failed"); }), "error");
  assert.match(q<HTMLElement>(down, "#ais-alarm-status").textContent ?? "", /unreachable/);
});

test("preset buttons fill the fields, keep the armed state, and edits show custom", () => {
  const section = mount();
  q(section, "#ais-alarm-enabled").checked = true;
  q<HTMLButtonElement>(section, "button[data-ais-preset=coastal]").click();
  assert.equal(q(section, "#ais-alarm-warn").value, "0.5");
  assert.equal(q(section, "#ais-alarm-tcpa").value, "15");
  assert.equal(q(section, "#ais-alarm-hysteresis").value, "0.05");
  assert.equal(q(section, "#ais-alarm-enabled").checked, true);
  assert.equal(q<HTMLElement>(section, "#ais-alarm-preset").textContent, "Preset: Coastal");
  assert.equal(q(section, "button[data-ais-preset=coastal]").getAttribute("aria-pressed"), "true");
  const tcpa = q(section, "#ais-alarm-tcpa");
  tcpa.value = "20";
  tcpa.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(q<HTMLElement>(section, "#ais-alarm-preset").textContent, "Custom values");
  assert.equal(q(section, "button[data-ais-preset=coastal]").getAttribute("aria-pressed"), "false");
});

test("unsaved edits survive a #config rebuild", () => {
  const section = mount();
  const warn = q(section, "#ais-alarm-warn");
  warn.value = "1.5";
  warn.dispatchEvent(new Event("input", { bubbles: true }));
  const rebuilt = renderAisAlarmSection({ autoload: false });
  assert.equal(q(rebuilt, "#ais-alarm-warn").value, "1.5");
  resetAisAlarmDraft();
});

test("validation never turns a blank box into 0 and mirrors the engine limits", () => {
  const base = { enabled: true, ignoreMooredOrAnchored: true, warnCpaNm: "1", alarmCpaNm: "0.5", tcpaMin: "30", minTargetSogKn: "0.5", delayS: "10", hysteresisNm: "0.1" };
  const ok = validateAisAlarm(base);
  assert.deepEqual(ok, { ok: true, config: { enabled: true, ...AIS_ALARM_PRESETS.offshore } });
  const blank = validateAisAlarm({ ...base, warnCpaNm: " " });
  assert.equal(blank.ok, false);
  assert.equal(!blank.ok && blank.error, "Warn CPA (NM) is required.");
  assert.equal(!blank.ok && blank.field, "ais-alarm-warn");
  const inverted = validateAisAlarm({ ...base, alarmCpaNm: "1.2" });
  assert.equal(!inverted.ok && inverted.error, "Alarm CPA must be at or inside the warning CPA.");
  assert.equal(validateAisAlarm({ ...base, tcpaMin: "0" }).ok, false);
  assert.equal(validateAisAlarm({ ...base, alarmCpaNm: "0" }).ok, false);
  assert.equal(validateAisAlarm({ ...base, delayS: "601" }).ok, false);
  assert.equal(validateAisAlarm({ ...base, hysteresisNm: "abc" }).ok, false);
  assert.equal(validateAisAlarm({ ...base, minTargetSogKn: "0", delayS: "0", hysteresisNm: "0" }).ok, true);
});

test("save sends the exact config with PUT and reports success", async () => {
  const calls: Call[] = [];
  const section = mount();
  q(section, "#ais-alarm-enabled").checked = true;
  q<HTMLButtonElement>(section, "button[data-ais-preset=coastal]").click();
  q(section, "#ais-alarm-ignore-moored").checked = false;
  const result = await saveAisAlarm(section, fakeFetch({ "PUT /api/ais-alarm": { status: 200, body: {} } }, calls));
  const expected = { enabled: true, ...AIS_ALARM_PRESETS.coastal, ignoreMooredOrAnchored: false };
  assert.deepEqual(result, expected);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "PUT");
  assert.equal(calls[0]?.url, "/api/ais-alarm");
  assert.deepEqual(calls[0]?.body, expected);
  assert.equal(q<HTMLElement>(section, "#ais-alarm-status").textContent, "Saved. AIS CPA alarm armed.");
  assert.deepEqual(readAisAlarmForm(section).ignoreMooredOrAnchored, false);
});

test("save does not call the engine with invalid input and shows server errors and 404", async () => {
  const calls: Call[] = [];
  const section = mount();
  q(section, "#ais-alarm-tcpa").value = "";
  assert.equal(await saveAisAlarm(section, fakeFetch({}, calls)), null);
  assert.equal(calls.length, 0);
  assert.equal(q<HTMLElement>(section, "#ais-alarm-status").textContent, "TCPA window (min) is required.");
  q(section, "#ais-alarm-tcpa").value = "30";
  await saveAisAlarm(section, fakeFetch({ "PUT /api/ais-alarm": { status: 400, body: { error: "Alarm CPA must be at or inside the warning CPA." } } }));
  assert.equal(q<HTMLElement>(section, "#ais-alarm-status").textContent, "Alarm CPA must be at or inside the warning CPA.");
  await saveAisAlarm(section, fakeFetch({}));
  assert.equal(q<HTMLElement>(section, "#ais-alarm-status").textContent, ENGINE_NOT_UPDATED);
});

test("submitting the form saves through the same path", async () => {
  const calls: Call[] = [];
  resetAisAlarmDraft();
  const section = renderAisAlarmSection({ fetchImpl: fakeFetch({ "PUT /api/ais-alarm": { status: 200, body: {} } }, calls), autoload: false });
  document.body.replaceChildren(section);
  q<HTMLFormElement>(section, "#ais-alarm-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls[0]?.method, "PUT");
  assert.deepEqual(calls[0]?.body, DEFAULT_AIS_ALARM_CONFIG);
});

test("feed wording treats no AIS targets as missing data, never clear water", () => {
  assert.match(describeFeed({ enabled: true, subscribed: true, ownShip: "valid", ownMissing: [], targetsTracked: 0 }), /AIS missing or no traffic in range, not clear water/);
  assert.match(describeFeed({ enabled: true, subscribed: false, ownShip: "missing", ownMissing: ["GPS position"], targetsTracked: 0 }), /not subscribed yet.*own GPS position missing/);
  assert.equal(describeFeed(null), "AIS feed status unknown.");
});

test("#config includes the AIS CPA / TCPA alert card", async () => {
  const { renderConfig } = await import("../src/config-view.ts");
  resetAisAlarmDraft();
  const root = renderConfig(
    { points: [], soundOn: false, night: false, boatName: "Hallberg-Rassy 38", linkText: "Live", linkClass: "ok", simulated: false },
    { enabled: false, maxCpaNm: null, maxTcpaH: null },
  );
  assert.ok(root.querySelector("#ais-alarm-config"));
  assert.ok(root.querySelector("#ais-alarm-form"));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
