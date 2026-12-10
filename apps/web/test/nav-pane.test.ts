import assert from "node:assert/strict";
import { test } from "node:test";
import { readNavMinimized, writeNavMinimized } from "../src/nav-pane.ts";

test("the bottom menu stays expanded unless this device minimized it", () => {
  const store = new Map<string, string>();
  const read = (key: string) => store.get(key) ?? null;
  const write = (key: string, value: string) => {
    store.set(key, value);
  };
  assert.equal(readNavMinimized(read), false);
  writeNavMinimized(true, write);
  assert.equal(readNavMinimized(read), true);
  assert.equal(store.get("sailboat-nav-minimized"), "1");
  writeNavMinimized(false, write);
  assert.equal(readNavMinimized(read), false);
  store.set("sailboat-nav-minimized", "junk");
  assert.equal(readNavMinimized(read), false);
});
