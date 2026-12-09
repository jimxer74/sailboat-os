import assert from "node:assert/strict";
import { test } from "node:test";
import { historyPreferenceKey, historySectionOpen, setHistorySectionOpen } from "../src/alarm-history-pref.ts";

test("recent alarms stay open until this device collapses them", () => {
  const store = new Map<string, string>();
  const read = (key: string) => store.get(key) ?? null;
  const write = (key: string, value: string) => {
    store.set(key, value);
  };
  assert.equal(historySectionOpen("phone", read), true);
  assert.equal(historySectionOpen("laptop", read), true);
  setHistorySectionOpen("phone", false, write);
  assert.equal(historySectionOpen("phone", read), false);
  assert.equal(historySectionOpen("laptop", read), true);
  assert.equal(store.get(historyPreferenceKey("phone")), "0");
  assert.equal(store.has("sailboat-layout"), false);
  setHistorySectionOpen("phone", true, write);
  assert.equal(historySectionOpen("phone", read), true);
});
