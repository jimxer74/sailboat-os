import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { elementFromClick } from "../src/click-target.ts";

test("a click on an svg icon still reaches Home, Configure, and a Home tile", () => {
  const { document, Event, Element, SVGElement } = parseHTML(`<!doctype html>
    <button id="home-button"><svg><path></path></svg></button>
    <button id="configure-toggle"><svg><circle></circle></svg></button>
    <button class="home-tile" data-page="now"><svg><path></path></svg></button>`);
  const previous = globalThis.Element;
  globalThis.Element = Element;
  const hits: string[] = [];
  document.addEventListener("click", (event: Event) => {
    const target = elementFromClick(event.target);
    assert.ok(target instanceof SVGElement);
    if (target?.closest("#home-button")) hits.push("home");
    else if (target?.closest("#configure-toggle")) hits.push("configure");
    else if (target?.closest(".home-tile")) hits.push(target.closest(".home-tile")?.getAttribute("data-page") ?? "");
  });
  try {
    for (const selector of ["#home-button svg", "#configure-toggle svg", ".home-tile svg"]) {
      const icon = document.querySelector(selector);
      assert.ok(icon instanceof SVGElement);
      icon.dispatchEvent(new Event("click", { bubbles: true }));
    }
    assert.deepEqual(hits, ["home", "configure", "now"]);
  } finally {
    globalThis.Element = previous;
  }
});
