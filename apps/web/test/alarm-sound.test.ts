import assert from "node:assert/strict";
import { test } from "node:test";
import { createAlarmSound, type AlarmTone } from "../src/alarm-sound.ts";

function fakeTone(): AlarmTone & { beeps: number; buzzes: number; unlocked: boolean } {
  const tone = {
    beeps: 0,
    buzzes: 0,
    unlocked: false,
    async unlock() {
      tone.unlocked = true;
      return true;
    },
    beep() {
      tone.beeps += 1;
    },
    vibrate() {
      tone.buzzes += 1;
    },
  };
  return tone;
}

test("sound stays silent until the enable tap, then beeps once per alarm", async () => {
  const tone = fakeTone();
  const sound = createAlarmSound(tone);
  sound.sync([{ id: "bilge-float", acknowledged: false }]);
  assert.equal(tone.beeps, 0);
  assert.equal(await sound.enable(), true);
  sound.sync([{ id: "bilge-float", acknowledged: false }]);
  sound.sync([{ id: "bilge-float", acknowledged: false }]);
  assert.equal(tone.beeps, 1);
  assert.equal(tone.buzzes, 1);
  sound.sync([
    { id: "bilge-float", acknowledged: false },
    { id: "data-lost", acknowledged: false },
  ]);
  assert.equal(tone.beeps, 2);
  sound.sync([]);
  sound.sync([{ id: "bilge-float", acknowledged: false }]);
  assert.equal(tone.beeps, 3);
});
