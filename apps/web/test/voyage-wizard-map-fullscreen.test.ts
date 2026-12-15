import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { bindMapFullscreen } from "../src/voyage-wizard-map.ts";

test("map full screen toggles the CSS fallback class used on mobile", () => {
  const { document } = parseHTML("<html><body></body></html>");
  const frame = document.createElement("div");
  frame.className = "wz-map";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "wz-full";
  frame.append(button);
  document.body.append(frame);

  let changes = 0;
  bindMapFullscreen(frame, button, () => { changes++; });
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.match(button.getAttribute("aria-label")!, /Full screen/);

  button.click();
  assert.equal(frame.classList.contains("is-fullscreen"), true);
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.match(button.getAttribute("aria-label")!, /Exit full screen/);
  assert.ok(changes >= 1);

  button.click();
  assert.equal(frame.classList.contains("is-fullscreen"), false);
  assert.equal(button.getAttribute("aria-pressed"), "false");
});
