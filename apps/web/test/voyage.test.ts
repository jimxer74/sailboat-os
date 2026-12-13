import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRoute, demoRoutes } from "../src/voyage.ts";
import { parseHTML } from "linkedom";
import { renderVoyage } from "../src/voyage-view.ts";
import { manageButtonVisible } from "../src/manage-panel.ts";

test("demo responds to departure and speed without replacing the controls", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyage(document);
  assert.equal(manageButtonVisible("voyage/demo"), false);
  const change = (name: string, value: string) => {
    const select = view.querySelector(`select[name="${name}"]`)!;
    select.querySelector("option[selected]")?.removeAttribute("selected");
    select.querySelector(`option[value="${value}"]`)!.setAttribute("selected", "");
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const departure = view.querySelector("select");
  assert.match(view.textContent!, /09:00–10:48 over limit/);
  change("departure", "780");
  assert.equal(view.querySelectorAll(".voyage-track .over").length, 0);
  assert.equal(view.querySelector("select"), departure);
  change("departure", "900");
  change("speed", "4");
  assert.match(view.textContent!, /21:00–22:30 missing weather/);
  assert.equal(view.querySelector("tbody tr:last-child td:last-child")!.textContent, "Unknown");
});

const plan = { departure: 360, speedKn: 5, windLimitKn: 20, waveLimitM: 1.5 };

test("shorter passage saves 72 minutes but crosses both limits for 108 minutes total", () => {
  const [direct, inside] = demoRoutes.map(route => compareRoute(route, plan));
  assert.equal(inside.arrival - direct.arrival, 72);
  assert.equal(direct.overMinutes, 108);
  assert.equal(inside.overMinutes, 0);
  assert.equal(direct.peakWave, 1.8);
  assert.equal(inside.peakWind, 17);
  assert.equal(compareRoute(demoRoutes[0], { ...plan, departure: 780 }).overMinutes, 0);
  assert.equal(compareRoute(demoRoutes[0], { ...plan, windLimitKn: 23, waveLimitM: 1.8 }).overMinutes, 0);
});

test("forecast gaps remain unknown and known violations survive partial coverage", () => {
  const result = compareRoute({ ...demoRoutes[0], forecast: [
    { start: 400, end: 450, waveM: null, windKn: 25 },
    { start: 500, end: 550, waveM: 0, windKn: 0 },
  ] }, plan);
  assert.deepEqual(result.segments.map(s => s.status), ["unknown", "over", "unknown", "within", "unknown"]);
  assert.equal(result.overMinutes, 50);
  assert.equal(result.incomplete, true);
  assert.equal(result.peakWave, null);
  assert.equal(result.peakWind, null);
});

test("expiry clips coverage and invalid performance or overlapping periods cannot produce a comparison", () => {
  const route = demoRoutes[1];
  assert.ok(compareRoute(route, { ...plan, departure: 900, speedKn: 4 }).incomplete);
  assert.throws(() => compareRoute(route, { ...plan, speedKn: 0 }), RangeError);
  assert.throws(() => compareRoute({ ...route, forecast: [...route.forecast, route.forecast[0]] }, plan), RangeError);
});
