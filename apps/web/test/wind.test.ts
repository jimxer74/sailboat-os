import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { awaOutside, compassRingMarkup, dialMarkup, openConfigDialog, windInstrumentHtml, type AwaRange } from "../src/wind.ts";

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
  assert.match(css, /\.bezel\s*\{[^}]*stroke-width:\s*3\.5/);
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

test("the outer compass ring rotates with heading and keeps its labels upright", () => {
  const northUp = compassRingMarkup(0);
  for (const label of ["N", "NE", "E", "SE", "S", "SW", "W", "NW", "030", "060", "120", "150", "210", "240", "300", "330"]) {
    assert.match(northUp, new RegExp(`>${label}<`));
  }
  assert.match(northUp, /class="compass-label cardinal north"/);
  assert.doesNotMatch(northUp, /NaN/);
  const bow = compassLabel(northUp, "N");
  assert.ok(bow.y < 120);
  assert.ok(Math.abs(bow.x - 120) < 1);

  const headingEast = compassRingMarkup(90);
  const north = compassLabel(headingEast, "N");
  const east = compassLabel(headingEast, "E");
  assert.ok(north.x < 120);
  assert.ok(Math.abs(north.y - 120) < 1);
  assert.ok(east.y < 120);
  assert.ok(Math.abs(east.x - 120) < 1);
  assert.equal(headingEast.includes("rotate("), false);

  const missing = compassRingMarkup(null);
  assert.doesNotMatch(missing, /NaN/);
  assert.match(missing, /data-compass-heading=""/);
  const fallback = compassLabel(missing, "N");
  assert.ok(fallback.y < 120);
  assert.match(dialMarkup({ awaDeg: 0, twaDeg: 0, range: null, outside: false, headingDeg: 30 }), /class="compass-ring"/);
});

function compassLabel(markup: string, label: string): { x: number; y: number } {
  const match = markup.match(new RegExp(`<text x="([-\\d.]+)" y="([-\\d.]+)" class="[^"]*">${label}</text>`));
  assert.ok(match, label);
  return { x: Number(match[1]), y: Number(match[2]) };
}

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
