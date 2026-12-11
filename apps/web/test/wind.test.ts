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
  assert.equal(html.includes("wind-stage"), false);
  const dial = html.indexOf('id="wind-dial"');
  const ais = html.indexOf('id="wind-ais"');
  const sog = html.indexOf('id="wind-sog"');
  const stw = html.indexOf('id="wind-stw"');
  assert.ok(dial > 0 && dial < sog && sog < stw && stw < ais);
  const foot = html.match(/class="wind-foot">([\s\S]*?)<\/div>/);
  assert.ok(foot);
  assert.equal(foot[1].includes("wind-ais"), false);
  assert.match(html, /class="wind-foot"/);
  assert.match(html, /class="speed-read"/);
  assert.match(html, /class="speed-read speed-read-right"/);
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.speed-read\s*\{[^}]*border:\s*0/);
  assert.match(css, /\.speed-read strong\s*\{[^}]*border:\s*0/);
  assert.match(css, /#wind-dial\s*\{[^}]*width:\s*min\(100%,\s*calc\(100vh - 15rem\)\)/);
  assert.doesNotMatch(css, /(?<![\d.])22rem/);
  assert.match(css, /\.wind-foot\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.wind-foot\s*\{[^}]*justify-content:\s*space-between/);
  assert.match(css, /article\.wind-widget\s*\{[^}]*border:\s*0/);
  assert.match(css, /\.wind-card\s*\{[^}]*border:\s*1px solid var\(--line\)/);
  assert.match(css, /\.wind-ais\s*\{[^}]*border:\s*1px solid var\(--line\)/);
  assert.match(css, /\.wind-ais\[hidden\]\s*\{[^}]*display:\s*none/);
  assert.match(css, /\.wind-ais-facts\s*\{[^}]*repeat\(auto-fit,\s*minmax\(min\(100%,\s*8\.5rem\),\s*1fr\)\)/);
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
