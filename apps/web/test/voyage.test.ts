import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRoute, demoRoutes, revisedRoutes } from "../src/voyage.ts";
import { parseHTML } from "linkedom";
import { renderVoyage } from "../src/voyage-view.ts";
import { manageButtonVisible } from "../src/manage-panel.ts";
import { choices, maxScenarios, readScenarios } from "../src/voyage-scenarios.ts";

test("demo responds to departure and speed without replacing the controls", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyage(document);
  assert.match(view.textContent!, /Voyage demo · Deprecated · Optional and unsupported/);
  assert.equal(view.querySelector(".voyage-new-link")?.getAttribute("href"), "#voyage/maplibre");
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
  assert.equal(view.querySelector(".voyage-results tbody tr:last-child td:last-child")!.textContent, "Unknown");
});

const plan = { departure: 360, speedKn: 5, windLimitKn: 20, waveLimitM: 1.5 };

test("Windy maps use a fixed regional view and never include boat or scenario data", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyage(document);
  view.querySelector<HTMLOptionElement>('[name="departure"] option[value="900"]')!.selected = true;
  view.dispatchEvent(new Event("change"));
  const links = Array.from(view.querySelectorAll(".voyage-windy a"));
  assert.deepEqual(links.map(a => a.getAttribute("href")), ["wind", "gust", "waves"].map(layer =>
    `https://www.windy.com/?${layer},39.27,20.33,8`));
  for (const link of links) {
    assert.equal(link.getAttribute("target"), "_blank");
    assert.equal(link.getAttribute("rel"), "noopener noreferrer");
  }
  assert.equal(view.querySelector("[src]"), null);
});

test("all departure, speed and limit combinations match a minute-by-minute simulation", () => {
  for (const route of [...demoRoutes, ...revisedRoutes]) {
    for (const departure of choices.departure) for (const speedKn of choices.speedKn) {
      for (const windLimitKn of choices.windLimitKn) for (const waveLimitM of choices.waveLimitM) {
        const result = compareRoute(route, { departure, speedKn, windLimitKn, waveLimitM });
        let over = 0;
        let missing = false;
        for (let minute = departure; minute < result.arrival; minute++) {
          const sample = route.forecast.find(p => minute >= p.start && minute < p.end);
          if (sample?.windKn == null || sample.waveM == null) missing = true;
          if ((sample?.windKn ?? 0) > windLimitKn || (sample?.waveM ?? 0) > waveLimitM) over++;
        }
        assert.equal(result.overMinutes, over);
        assert.equal(result.incomplete, missing);
        assert.equal(result.segments.reduce((sum, s) => sum + s.end - s.start, 0), result.duration);
      }
    }
  }
});

test("saved inputs survive reload, load together, and reset independently of removal", () => {
  const { document, Event } = parseHTML("<html></html>");
  let raw: string | null = null;
  const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; } };
  const view = renderVoyage(document, storage);
  const save = view.querySelector<HTMLButtonElement>(".voyage-save")!;
  save.click();
  assert.ok(save.disabled);
  assert.deepEqual(readScenarios(storage), [plan]);
  for (const [field, value] of Object.entries({ departure: 420, speed: 4, wind: 25, wave: 2 })) {
    view.querySelector<HTMLOptionElement>(`[name="${field}"] option[value="${value}"]`)!.selected = true;
  }
  view.dispatchEvent(new Event("change"));
  save.click();
  const reloaded = renderVoyage(document, storage);
  const saved = reloaded.querySelector(".voyage-saved")!;
  assert.match(saved.textContent!, /Islands 01:15\+1 · Unknown \(weather gap\)/);
  saved.querySelectorAll("button")[2].click();
  assert.deepEqual(Array.from(reloaded.querySelectorAll("select"), s => s.value), ["420", "4", "25", "2"]);
  assert.match(reloaded.textContent!, /ETA 01:15\+1/);
  reloaded.querySelector<HTMLButtonElement>(".voyage-reset")!.click();
  assert.match(reloaded.textContent!, /ETA 20:36/);
  assert.equal(readScenarios(storage).length, 2);
  saved.querySelectorAll("button")[3].click();
  assert.deepEqual(readScenarios(storage), [plan]);
  assert.match(reloaded.querySelector(".voyage-weather-source")!.textContent!, /23 \/ 1.8/);
});

test("invalid saved data stays untouched, storage errors are visible, and the list is bounded", () => {
  const { document } = parseHTML("<html></html>");
  for (const raw of ["{", "null", JSON.stringify([{ ...plan, departure: -1 }]), JSON.stringify([{ ...plan, speedKn: "5" }])]) {
    const view = renderVoyage(document, { getItem: () => raw, setItem: () => assert.fail() });
    view.querySelector<HTMLButtonElement>(".voyage-save")!.click();
    assert.match(view.textContent!, /This tab only/);
    assert.match(view.querySelector(".voyage-saved")!.textContent!, /Mainland 18:00/);
  }
  const blocked = renderVoyage(document, { getItem: () => null, setItem() { throw new Error("quota"); } });
  blocked.querySelector<HTMLButtonElement>(".voyage-save")!.click();
  assert.match(blocked.textContent!, /Could not update/);
  assert.equal(blocked.querySelector(".voyage-saved")!.childElementCount, 0);
  const full = Array.from({ length: maxScenarios }, (_, i) => ({ ...plan, departure: 420 + i * 60 }));
  const view = renderVoyage(document, { getItem: () => JSON.stringify(full), setItem: () => assert.fail() });
  assert.ok(view.querySelector<HTMLButtonElement>(".voyage-save")!.disabled);
  assert.match(view.textContent!, /Remove a scenario/);
});

test("revised weather isolates wind and waves and suppresses deltas for incomplete passages", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = renderVoyage(document);
  const panel = view.querySelector("details.voyage-change")!;
  panel.setAttribute("open", "");
  const changes = () => Array.from(panel.querySelectorAll("tbody td:last-child"), cell => cell.textContent);
  assert.deepEqual(changes(), ["2h less", "5h more"]);
  assert.match(panel.textContent!, /09:00–11:00 over limit · wind/);
  assert.match(panel.textContent!, /11:00–16:00 over limit · waves/);
  assert.match(view.querySelector(".voyage-results")!.textContent!, /over limit · wind and waves/);
  view.querySelector<HTMLOptionElement>('[name="departure"] option[value="420"]')!.selected = true;
  view.dispatchEvent(new Event("change"));
  assert.deepEqual(changes(), ["2h less", "Unknown"]);
  assert.match(panel.textContent!, /≥ 5h/);
  assert.ok(panel.hasAttribute("open"));
  view.querySelector<HTMLOptionElement>('[name="wave"] option[value="2"]')!.selected = true;
  view.querySelector<HTMLOptionElement>('[name="wind"] option[value="25"]')!.selected = true;
  view.dispatchEvent(new Event("change"));
  assert.deepEqual(changes(), ["Same", "Unknown"]);
});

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
