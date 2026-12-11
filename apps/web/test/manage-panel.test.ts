import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { applyManageVisibility, manageButtonVisible, manageVisible } from "../src/manage-panel.ts";

test("Manage shows on a layout page and hides on Done, toggle, Home, and Configure", () => {
  const { document } = parseHTML(`<div id="edit-bar" class="edit-bar" hidden></div>`);
  const bar = document.getElementById("edit-bar") as HTMLElement;
  let editing = false;
  let page = "home";

  const sync = () => {
    const visible = manageVisible(editing, page);
    applyManageVisibility(bar, visible);
    if (visible && bar.childElementCount === 0) bar.textContent = "MANAGE";
  };

  const hidden = () => {
    assert.equal(bar.hidden, true);
    assert.equal(bar.hasAttribute("hidden"), true);
    assert.equal(bar.childElementCount, 0);
    assert.equal(bar.textContent, "");
  };

  sync();
  hidden();

  editing = true;
  page = "now";
  sync();
  assert.equal(bar.hidden, false);
  assert.equal(bar.textContent, "MANAGE");

  editing = false;
  page = "home";
  sync();
  hidden();

  editing = true;
  page = "now";
  sync();
  editing = false;
  sync();
  hidden();

  editing = true;
  page = "wind";
  sync();
  editing = false;
  page = "home";
  sync();
  hidden();

  editing = true;
  page = "now";
  sync();
  editing = false;
  page = "config";
  sync();
  hidden();

  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.edit-bar\[hidden\]\s*\{[^}]*display:\s*none/);
});

test("the Manage icon is hidden on Home and Configure and shown on Now", () => {
  const { document } = parseHTML(`<button id="manage-toggle" class="icon-button"></button>`);
  const button = document.getElementById("manage-toggle") as HTMLButtonElement;
  const apply = (pageId: string) => {
    button.hidden = !manageButtonVisible(pageId);
  };
  apply("home");
  assert.equal(button.hidden, true);
  apply("config");
  assert.equal(button.hidden, true);
  apply("log");
  assert.equal(button.hidden, true);
  apply("now");
  assert.equal(button.hidden, false);
  apply("wind");
  assert.equal(button.hidden, false);
});
