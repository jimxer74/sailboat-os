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
  assert.match(view.textContent!, /Preveza → Corfu/);
  assert.equal(view.querySelector<HTMLSelectElement>('[name="speed"]')!.value, "5");
  assert.match(view.textContent!, /Parga 11:24 · Syvota 13:48/);
  assert.match(view.textContent!, /Antipaxos 14:00 · Paxos 15:12/);
  assert.match(view.textContent!, /09:00–13:00 over limit/);
  change("departure", "780");
  assert.equal(view.querySelectorAll(".voyage-track .over").length, 0);
  assert.equal(view.querySelector("select"), departure);
  change("departure", "900");
  change("speed", "4");
  assert.match(view.textContent!, /21:00–09:15\+1 missing weather/);
  assert.match(view.textContent!, /ETA 06:00\+1/);
  change("speed", "6");
  assert.match(view.textContent!, /ETA 03:10\+1/);
  assert.doesNotMatch(view.querySelector(".voyage-axis")!.textContent!, /\./);
  assert.equal(view.querySelector("tbody tr:last-child td:last-child")!.textContent, "Unknown");
});

const plan = { departure: 360, speedKn: 5, windLimitKn: 20, waveLimitM: 1.5 };

test("Preveza to Mandraki at 5 kn takes 12h or 14h36 with no stops", () => {
  const [mainland, islands] = demoRoutes.map(route => compareRoute(route, plan));
  assert.deepEqual([mainland.distanceNm, islands.distanceNm], [60, 73]);
  assert.deepEqual([mainland.arrival, islands.arrival], [1080, 1236]);
  assert.equal(islands.arrival - mainland.arrival, 156);
  assert.equal(mainland.overMinutes, 240);
  assert.equal(islands.overMinutes, 0);
  assert.equal(mainland.peakWave, 1.8);
  assert.equal(islands.peakWind, 17);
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
