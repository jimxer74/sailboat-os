import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { windSpeedConfigSchema } from "../../../services/alarm-engine/src/wind-speed-config.ts";
import type { FetchLike } from "../src/ais-alarm-config.ts";
import {
  loadWindSpeedAlarm, loadWindSpeedStatus, renderWindSpeedAlarmSection, resetWindSpeedDraft, saveWindSpeedAlarm, validateWindSpeedAlarm, windSpeedStatusText,
} from "../src/wind-speed-alarm.ts";

const { document, Event } = parseHTML("<!doctype html><html><body></body></html>");
(globalThis as { document?: unknown }).document = document;
const off = { enabled: false, warnKn: "", alarmKn: "", delayS: "10", hysteresisKn: "2" };
const reading = { enabled: true, quality: "valid", windKn: 12.34, ageS: 0, severity: null, held: false };

test("form rules agree with the alarm engine, and an empty limit is never 0", () => {
  const cases: [Partial<typeof off>, boolean][] = [
    [{}, true], [{ enabled: true }, false], [{ enabled: true, warnKn: "20" }, true], [{ enabled: true, alarmKn: "30" }, true],
    [{ warnKn: "20", alarmKn: "20" }, false], [{ warnKn: "0" }, false], [{ alarmKn: "146" }, false], [{ warnKn: "x" }, false],
    [{ delayS: "" }, false], [{ delayS: "0" }, true], [{ warnKn: "2" }, false],
  ];
  for (const [change, ok] of cases) {
    const result = validateWindSpeedAlarm({ apparent: { ...off, ...change }, true: off });
    assert.equal(result.ok, ok, JSON.stringify(change));
    if (result.ok) assert.ok(windSpeedConfigSchema.safeParse(result.config).success);
  }
  const blank = validateWindSpeedAlarm({ apparent: off, true: off });
  assert.ok(blank.ok && blank.config.apparent.warnKn === null);
});

test("status says when an armed alarm cannot work", () => {
  assert.equal(windSpeedStatusText(reading), "On. Now 12.3 kn.");
  assert.match(windSpeedStatusText({ ...reading, quality: "missing", windKn: null }), /No wind speed received\. This alarm cannot work/);
  assert.match(windSpeedStatusText({ ...reading, quality: "stale", windKn: null, ageS: 31, severity: "alarm", held: true }), /^Earlier alarm kept\. .*31 s old/);
  assert.match(windSpeedStatusText({ ...reading, quality: "missing", windKn: null, lost: true }), /Wind data lost alarm active\.$/);
  assert.match(windSpeedStatusText({ ...reading, lost: true }), /^On\. Now 12\.3 kn\. Wind data lost alarm stays/);
  assert.equal(windSpeedStatusText({ ...reading, enabled: false }), "Off. Now 12.3 kn.");
  assert.equal(windSpeedStatusText(null), "Status unknown.");
});

test("card: loads, refuses an alarm without a limit, saves, and shows a refusal", async () => {
  resetWindSpeedDraft();
  const rule = { enabled: false, warnKn: null, alarmKn: null, delayS: 10, hysteresisKn: 2 };
  const sent: unknown[] = [];
  let status = 200;
  const fetchImpl: FetchLike = async (url, init) => {
    if (init?.method === "PUT") { sent.push(JSON.parse(init.body!)); return { ok: status === 200, status, json: async () => ({ error: "disk full" }) }; }
    return { ok: true, status: 200, json: async () => (url.endsWith("/status") ? { apparent: reading, true: { ...reading, quality: "missing", windKn: null }, settingsProblem: true } : { apparent: rule, true: rule }) };
  };
  const section = renderWindSpeedAlarmSection({ fetchImpl, autoload: false });
  document.body.replaceChildren(section);
  const $ = (id: string) => section.querySelector<HTMLInputElement>("#wind-speed-" + id)!;
  await loadWindSpeedAlarm(section, fetchImpl);
  assert.deepEqual([$("apparent-warnKn").value, $("apparent-delayS").value, $("save").disabled, $("problem").hidden], ["", "10", false, false]);
  assert.match($("true-now").textContent!, /No wind speed received/);
  $("apparent-enabled").checked = true;
  $("apparent-enabled").dispatchEvent(new Event("change", { bubbles: true }));
  await saveWindSpeedAlarm(section, fetchImpl);
  assert.match($("status").textContent!, /set a warning or alarm/);
  assert.equal(sent.length, 0);
  $("apparent-alarmKn").value = "30";
  await saveWindSpeedAlarm(section, fetchImpl);
  assert.deepEqual(sent, [{ apparent: { ...rule, enabled: true, alarmKn: 30 }, true: rule }]);
  assert.equal($("status").textContent, "Saved. Apparent wind alarm on, True wind alarm off.");
  status = 500;
  await saveWindSpeedAlarm(section, fetchImpl);
  assert.equal($("status").textContent, "Not saved. disk full");
  await loadWindSpeedStatus(section, async () => { throw new Error("offline"); });
  assert.equal($("problem").hidden, false, "a failed check does not hide a known problem");
});
