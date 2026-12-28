import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { paintLocalSound, paintSoundWarning, renderLocalSound, soundProblem, soundStatusText, type LocalAlarmSound } from "../src/local-alarm-sound.ts";

const on: LocalAlarmSound = { enabled: true, output: "ready", detail: null, volumePercent: 40, checkedAt: null, failure: null, last: null };
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("status: says what is known, and never calls an unknown state working", () => {
  assert.match(soundStatusText(undefined), /unknown/i);
  assert.equal(soundStatusText(on), "On. Sound output found, volume 40 %.");
  assert.match(soundStatusText({ ...on, output: "not-checked" }), /Checking/);
  assert.match(soundStatusText({ ...on, volumePercent: null }), /volume unknown/);
  assert.match(soundStatusText({ ...on, last: { at: "2026-12-28T12:00:00Z", severity: "alarm", test: false, ok: true, confirmed: false } }), /played, but not confirmed/);
  assert.match(soundStatusText({ ...on, enabled: false }), /^Off\./);
  assert.match(soundStatusText({ ...on, last: { at: "2026-12-28T12:00:00Z", severity: "alarm", test: true, ok: false } }), /Last test alarm tone .*not heard/);
});

test("warning strip: shown only when sound is on and cannot be relied on", () => {
  const { document } = parseHTML("<p hidden></p>");
  const strip = document.querySelector("p") as unknown as HTMLElement;
  for (const [sound, text] of [
    [{ ...on, output: "muted" }, /muted/], [{ ...on, output: "unavailable", detail: "No output." }, /No output/],
    [{ ...on, failure: "Broken." }, /did not sound\. Broken/],
  ] as [LocalAlarmSound, RegExp][]) {
    paintSoundWarning(strip, sound);
    assert.equal(strip.hidden, false);
    assert.match(strip.textContent!, text);
    assert.equal(soundProblem({ ...sound, enabled: false }), null);
  }
  paintSoundWarning(strip, on);
  assert.equal(strip.hidden, true);
  paintSoundWarning(strip, { ...on, enabled: false }, "Wind speed alarms are off.");
  assert.deepEqual([strip.hidden, strip.textContent], [false, "Wind speed alarms are off."], "another problem shows with sound off");
});

test("settings: switch and test call the alarm engine, and a refusal is shown", async () => {
  const { document } = parseHTML("<html></html>");
  const calls: string[] = [];
  let ok = true;
  const root = renderLocalSound(document as unknown as Document, async (url, init) => {
    calls.push(init!.method + " " + url + " " + init!.body);
    return { ok, json: async () => (ok ? { alarmSound: on } : { error: "A test tone is already waiting." }) };
  });
  const toggle = root.querySelector<HTMLButtonElement>("#local-sound-toggle")!;
  assert.equal(toggle.disabled, true, "unknown until the engine answers");
  paintLocalSound(root, { ...on, enabled: false });
  toggle.click();
  await settle();
  assert.equal(toggle.textContent, "Boat computer sound on");
  ok = false;
  root.querySelector<HTMLButtonElement>('[data-test="alarm"]')!.click();
  await settle();
  assert.match(root.querySelector('[role="alert"]')!.textContent!, /already waiting/);
  assert.deepEqual(calls, ['PUT /api/alarm-sound {"enabled":true}', 'POST /api/alarm-sound/test {"severity":"alarm"}']);
});
