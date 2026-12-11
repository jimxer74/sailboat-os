import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { pageRebuildOnResize, shouldReplacePage } from "../src/page-rebuild.ts";

test("a keyboard resize and a live tick leave the widget name field mounted", () => {
  const phone = pageRebuildOnResize(0, 390);
  const keyboard = pageRebuildOnResize(phone.band, 390);
  assert.equal(phone.band, 0);
  assert.equal(keyboard.rebuild, false);
  assert.equal(pageRebuildOnResize(0, 900).rebuild, true);
  assert.equal(pageRebuildOnResize(0, 900).band, 2);

  const { document } = parseHTML(`<div id="page"><input class="widget-header-input" value="Wind"></div>`);
  const page = document.getElementById("page");
  const input = document.querySelector("input");
  assert.ok(page && input);
  let built = "layout-a";
  const liveKey = "layout-a";
  const replace = (key: string, editing: boolean) => {
    if (!shouldReplacePage(key !== built, editing)) return;
    built = key;
    page.replaceChildren();
  };
  replace(liveKey, true);
  input.value = "Wind rose";
  replace(liveKey, true);
  assert.equal(input.isConnected, true);
  assert.equal(input.value, "Wind rose");
  assert.equal(shouldReplacePage(true, true), false);
  replace("layout-b", false);
  assert.equal(input.isConnected, false);
  assert.equal(built, "layout-b");
});
