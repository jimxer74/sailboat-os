import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { awaOutside, dialMarkup, openConfigDialog, windInstrumentHtml, type AwaRange } from "../src/wind.ts";

const range: AwaRange = { enabled: true, minDeg: 30, maxDeg: 60, delayS: 10, hysteresisDeg: 3 };

test("the wind instrument has no depth readout and opens its alarm settings", () => {
  const html = windInstrumentHtml();
  assert.equal(html.includes("Depth"), false);
  assert.equal(html.includes("wind-depth"), false);
  assert.equal(html.includes("<article"), false);
  const sog = html.indexOf('id="wind-sog"');
  const dial = html.indexOf('id="wind-dial"');
  const stw = html.indexOf('id="wind-stw"');
  assert.ok(sog > 0 && sog < dial && dial < stw);
  assert.match(html, /class="speed-read"/);
  assert.match(html, /class="speed-read speed-read-right"/);
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.speed-read\s*\{[^}]*border:\s*0/);
  assert.match(css, /\.speed-read strong\s*\{[^}]*border:\s*0/);
  assert.match(html, /id="awa-config-open"/);
  assert.match(html, /id="awa-config"/);
  assert.match(html, /aria-label="Wind alarm settings"/);
  let opened = false;
  openConfigDialog({
    showModal: () => {
      opened = true;
    },
    setAttribute: () => undefined,
  });
  assert.equal(opened, true);
});

test("the dial draws the set range on both tacks and marks an angle outside it", () => {
  const calm = dialMarkup({ awaDeg: 40, twaDeg: 55, range, outside: false });
  assert.match(calm, /class="awa-band"/);
  assert.equal(calm.includes("awa-band alarm"), false);
  assert.match(calm, /close-port/);
  assert.match(calm, /close-stbd/);
  assert.match(calm, /class="awa-needle"/);
  assert.match(calm, /class="twa-needle"/);
  const hot = dialMarkup({ awaDeg: 72, twaDeg: 80, range, outside: true });
  assert.match(hot, /class="awa-band alarm"/);
  assert.match(hot, /class="awa-needle alarm"/);
  assert.equal(awaOutside(72, range), true);
  assert.equal(awaOutside(-72, range), true);
  assert.equal(awaOutside(45, range), false);
  assert.equal(awaOutside(72, { ...range, enabled: false }), false);
});
