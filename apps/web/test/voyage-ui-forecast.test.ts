import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { plannerView } from "../src/voyage-planner-view.ts";
import { cacheAge, candidateGustSources, downloadBatch, downloadCandidateGustBatch, hour } from "../src/ionian-forecast.ts";
import { plannerKey, plannerPoints, samplingPoints } from "../src/voyage-weather.ts";
import { corridor } from "../src/voyage-corridor.ts";

const start = Date.UTC(2026, 11, 13);
// Same shape as the Open-Meteo responses in voyage-weather.test.ts: 48 hourly values from today UTC.
const request: typeof fetch = async url => {
  const time = Array.from({ length: 48 }, (_, i) => (start + i * hour) / 1000);
  const wind = String(url).includes("wind_speed_10m");
  const field = wind ? "wind_speed_10m" : "wave_height";
  const direction = wind ? "wind_direction_10m" : "wave_direction";
  return Response.json(plannerPoints.map((point, location_id) => ({
    ...point, location_id, utc_offset_seconds: 0,
    hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s" },
    hourly: { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150), wave_period: time.map(() => 7) },
  })).reverse());
};
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(fetcher: typeof fetch, now: () => number, storage?: Map<string, string>) {
  const { document, Event } = parseHTML("<html></html>");
  if (storage) Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) } });
  const view = plannerView(document, fetcher, now);
  const $ = (selector: string) => view.querySelector<HTMLElement>(selector)!;
  return { view, $, Event,
    weather: () => $(".passage-summary").querySelectorAll("dd")[1].textContent!,
    selected: () => $(".passage-summary").querySelectorAll("dd")[2].textContent!,
    cards: () => view.querySelectorAll(".planner-options article").length,
    tracks: () => view.querySelectorAll("polyline").length,
    submit: () => $("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    recovery: () => Array.from(view.querySelectorAll(".planner-recovery:not([hidden]) button"), b => b.textContent) };
}

test("saved, failed and expired forecasts are explicit states and never fall back to simulation", async () => {
  let time = start, fail = false, calls = 0;
  const storage = new Map<string, string>();
  const ui = setup(async url => { calls++; return fail ? Response.error() : request(url); }, () => time, storage);
  assert.equal(calls, 0, "no implicit download");
  assert.match(ui.weather(), /Offline simulation · Not a forecast/);
  assert.equal(ui.$(".simulate").getAttribute("aria-pressed"), "true");
  assert.match(ui.$(".weather-mode").textContent!, /Now using · Offline simulation/);
  assert.match(ui.view.textContent!, /Refresh sends \d+ points/);
  ui.$(".refresh").click();
  assert.match(ui.weather(), /Downloading forecast/);
  await tick();
  assert.equal(calls, 2);
  assert.match(ui.weather(), /Downloaded forecast/);
  assert.equal(ui.$(".cached").getAttribute("aria-pressed"), "true");
  assert.match(ui.$(".weather-state").textContent!, /Downloaded .* UTC · Refresh by .* UTC · Last wind and wave pair/);
  assert.match(ui.selected(), /Option 1 · .* · Forecast$/);
  assert.ok(ui.cards() > 0 && ui.tracks() > 0);
  assert.equal(storage.size, 1, "the download is cached locally");

  // A reloaded page offers the saved forecast but keeps simulation until it is chosen.
  const reloaded = setup(async () => assert.fail("unexpected download"), () => time, storage);
  assert.equal(reloaded.$<HTMLButtonElement>(".cached" as never) && (reloaded.$(".cached") as HTMLButtonElement).disabled, false);
  assert.match(reloaded.weather(), /Offline simulation/);
  reloaded.$(".cached").click();
  assert.match(reloaded.weather(), /Downloaded forecast/);
  assert.match(reloaded.selected(), /Forecast$/);

  fail = true;
  ui.$(".refresh").click();
  await tick();
  const attempts = calls;
  assert.match(ui.weather(), /Forecast unavailable/);
  assert.match(ui.$(".voyage-flag").textContent!, /Forecast unavailable/);
  assert.equal(ui.cards(), 0);
  assert.equal(ui.tracks(), 0);
  ui.submit();
  assert.equal(ui.cards(), 0, "a failed download never substitutes simulation");
  assert.equal(calls, attempts, "no automatic retry");
  assert.match(ui.selected(), /forecast download failed/);
  ui.$(".cached").click();
  assert.ok(ui.cards() > 0);
  assert.match(ui.weather(), /Downloaded forecast/);

  time += cacheAge;
  ui.submit();
  assert.equal(ui.cards(), 0);
  assert.equal(ui.tracks(), 0);
  assert.match(ui.selected(), /No option · .*expired/i);
  assert.deepEqual(ui.recovery(), ["Go to Refresh forecast", "Change the departure date"]);
  ui.$(".simulate").click();
  assert.match(ui.weather(), /Offline simulation/);
  assert.ok(ui.cards() > 0);
  assert.deepEqual(ui.recovery(), []);
});

test("missing forecast hours stay unknown and lead to the date and refresh controls", async () => {
  const ui = setup(request, () => start);
  ui.$(".refresh").click();
  await tick();
  assert.ok(ui.cards() > 0);
  const date = ui.view.querySelector<HTMLInputElement>('[name="forecast-date"]')!;
  date.value = "2026-12-15";
  date.dispatchEvent(new ui.Event("change"));
  assert.equal(ui.cards(), 0);
  assert.equal(ui.tracks(), 0);
  assert.match(ui.$(".planner-status").textContent!, /without complete forecast coverage/);
  assert.match(ui.selected(), /No option found/);
  assert.deepEqual(ui.recovery(), ["Change the departure date", "Go to Refresh forecast", "Edit points on the map"]);
  assert.match(ui.weather(), /Downloaded forecast/);
});

test("forecast options and advanced controls stay discoverable and report what is switched on", () => {
  const ui = setup(async () => assert.fail("unexpected download"), () => start);
  const options = ui.$(".forecast-options > summary");
  const advanced = ui.$(".planner-advanced > summary");
  assert.match(advanced.textContent!, /Now: Fixed speed/);
  for (const name of ["planner-ensemble", "planner-currents", "planner-turns", "crew-enabled"])
    assert.ok(ui.view.querySelector(`details [name="${name}"]`), name);
  for (const selector of ["[data-model='sail']", "[data-model='fallback']", ".voyage-stress", "a[href*='open-meteo.com']", "a.navily"])
    assert.ok(ui.view.querySelector(selector), selector);
  const currents = ui.view.querySelector<HTMLInputElement>('[name="planner-currents"]')!;
  currents.checked = true;
  currents.dispatchEvent(new ui.Event("change"));
  assert.match(options.textContent!, /On: ocean currents/);
  ui.$("[data-model='sail']").click();
  assert.match(advanced.textContent!, /Now: Sail only/);
  assert.match(ui.view.querySelector(".voyage-flag")!.textContent!, /prototype/i);
});

test("ordinary planner stays gust-free while fixture rendering shows separate sustained and gust peaks", async () => {
  const live = setup(request, () => start);
  live.$(".refresh").click();
  await tick();
  assert.ok(live.cards() > 0);
  assert.doesNotMatch(live.view.textContent!, /Gust exposure/);
  const stressBefore = Array.from(live.view.querySelectorAll(".planner-options article:first-child .voyage-stress li"), li => li.textContent);
  const rankingBefore = Array.from(live.view.querySelectorAll(".planner-options article h2"), h => h.textContent);
  const arrivalBefore = live.view.querySelector(".planner-options article.selected")!.textContent!.match(/Arrive [^U]+/)?.[0];
  const trackBefore = live.view.querySelector("polyline.option-track[stroke-width='4'], polyline[stroke-width='4']")?.getAttribute("points");
  assert.equal(typeof arrivalBefore, "string");
  assert.ok(arrivalBefore && arrivalBefore.length > 0);
  assert.equal(typeof trackBefore, "string");
  assert.ok(trackBefore && trackBefore.trim().split(/\s+/).length > 0);
  assert.ok(Array.isArray(stressBefore) && stressBefore.length > 0 && stressBefore.every(item => typeof item === "string" && item.length > 0));
  assert.ok(Array.isArray(rankingBefore) && rankingBefore.length > 0 && rankingBefore.every(item => typeof item === "string" && item.length > 0));

  const gustRequest = (windKn: number, gustKn: number): typeof fetch => async url => {
    const time = Array.from({ length: 120 }, (_, i) => (start + i * hour) / 1000);
    const wind = String(url).includes("wind_speed_10m");
    const field = wind ? "wind_speed_10m" : "wave_height";
    const direction = wind ? "wind_direction_10m" : "wave_direction";
    assert.equal(String(url).includes("wind_gusts_10m"), wind);
    return Response.json(plannerPoints.map((point, location_id) => ({
      ...point, location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s",
        ...(wind ? { wind_gusts_10m: "kn" } : {}) },
      hourly: { time, [field]: time.map(() => wind ? windKn : 0.5), [direction]: time.map(() => 150),
        wave_period: time.map(() => 7), ...(wind ? { wind_gusts_10m: time.map(() => gustKn) } : {}) },
    })).reverse());
  };
  const same = await downloadCandidateGustBatch(plannerPoints, gustRequest(10, 18), () => start, 5);
  const failed = await downloadCandidateGustBatch(plannerPoints, gustRequest(20, 28), () => start, 5);
  assert.equal(candidateGustSources(plannerPoints, 5).wind.includes("wind_gusts_10m"), true);

  const storage = new Map<string, string>([[plannerKey, same.serialized]]);
  const { document, Event } = parseHTML("<html></html>");
  Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) } });
  let calls = 0;
  const view = plannerView(document, async () => { calls++; return Response.error(); }, () => start, { fixture: true });
  view.querySelector<HTMLButtonElement>(".cached")!.click();
  assert.equal(calls, 0);
  const selected = view.querySelector(".planner-options article.selected")!;
  const section = selected.querySelector(".voyage-gust-fixture")!;
  assert.ok(section);
  assert.match(section.textContent!, /Peak sampled sustained wind 10.0 kn/);
  assert.match(section.textContent!, /Peak preceding-hour gust interval 18.0 kn sampled-cell\/time-envelope maximum/);
  assert.match(section.textContent!, /Gust coverage 27\/27 sampled cell-intervals/);
  assert.match(section.textContent!, /partial/);
  assert.match(section.textContent!, /unproven intersample coverage/);
  assert.match(section.textContent!, /Coverage between samples is unknown/);
  assert.match(section.textContent!, /Forecast advisory only/);
  assert.match(section.textContent!, /No vessel-specific gust threshold, safety clearance, probability of a safe passage/);
  assert.match(section.textContent!, /Independent sustained-wind \+10 kn sensitivity/);
  assert.match(section.textContent!, /Five-day gust output is research\/fixture only/);
  assert.match(section.textContent!, /Days 4–5 are not presented as proven independent hourly maxima/);
  assert.match(section.textContent!, /Synthetic fixture \/ modified data/);
  assert.match(section.textContent!, /Open-Meteo/);
  assert.match(section.textContent!, /DWD/);
  assert.equal(section.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]')?.textContent, "CC BY 4.0");
  assert.match(section.textContent!, /Retimed route exposure remains unknown/);
  assert.doesNotMatch(section.textContent!, /safe to sail|reef|probability safe/i);
  assert.equal(view.querySelectorAll(".voyage-gust-fixture").length, 1);
  assert.deepEqual(Array.from(view.querySelectorAll(".planner-options article:first-child .voyage-stress li"), li => li.textContent), stressBefore);
  assert.deepEqual(Array.from(view.querySelectorAll(".planner-options article h2"), h => h.textContent), rankingBefore);
  assert.equal(view.querySelector(".planner-options article.selected")!.textContent!.match(/Arrive [^U]+/)?.[0], arrivalBefore);
  assert.equal(view.querySelector("polyline[stroke-width='4']")?.getAttribute("points"), trackBefore);
  const comfortToggle = live.view.querySelector<HTMLInputElement>('[name="crew-enabled"]')!;
  assert.ok(comfortToggle);
  comfortToggle.checked = true;
  comfortToggle.dispatchEvent(new live.Event("change"));
  live.submit();
  await tick();
  const comfortBefore = live.view.querySelector(".planner-options article.selected")!.textContent;
  assert.ok(comfortBefore);
  assert.match(comfortBefore, /No intervals outside crew preferences|outside preferences/);
  const fixtureComfort = view.querySelector<HTMLInputElement>('[name="crew-enabled"]')!;
  fixtureComfort.checked = true;
  fixtureComfort.dispatchEvent(new Event("change"));
  view.querySelector("form")!.dispatchEvent(new Event("submit"));
  await tick();
  const comfortAfter = view.querySelector(".planner-options article.selected")!.textContent;
  assert.ok(comfortAfter);
  assert.match(comfortAfter, /No intervals outside crew preferences|outside preferences/);
  const comfortOrdinary = comfortBefore.match(/No intervals outside crew preferences[^.]*|Longest stretch outside preferences[\s\S]*Total outside preferences [^<]*/)?.[0];
  const comfortFixture = comfortAfter.match(/No intervals outside crew preferences[^.]*|Longest stretch outside preferences[\s\S]*Total outside preferences [^<]*/)?.[0];
  assert.ok(comfortOrdinary && comfortOrdinary.length > 0);
  assert.equal(comfortFixture, comfortOrdinary);
  assert.equal(view.querySelectorAll(".voyage-gust-fixture").length, 1);

  storage.set(plannerKey, failed.serialized);
  const failing = plannerView(document, async () => { calls++; return Response.error(); }, () => start, { fixture: true });
  failing.querySelector<HTMLButtonElement>(".cached")!.click();
  assert.match(failing.querySelector(".voyage-gust-fixture")!.textContent!, /Wind limit · Leg/);
  assert.doesNotMatch(failing.querySelector(".voyage-gust-fixture")!.textContent!, /Peak sustained 30/);

  const ordinary = plannerView(document, async () => assert.fail("unexpected download"), () => start);
  assert.equal(ordinary.querySelector<HTMLButtonElement>(".cached")!.disabled, true);
  assert.doesNotMatch(ordinary.textContent!, /Gust exposure/);
  ordinary.querySelector("form")!.dispatchEvent(new Event("submit"));
  await tick();
  assert.equal(calls, 0);

  const seen: string[] = [];
  const ordinaryRefresh = setup(async url => {
    seen.push(String(url));
    return request(url);
  }, () => start);
  ordinaryRefresh.$(".refresh").click();
  await tick();
  await tick();
  assert.deepEqual(seen, [
    "https://api.open-meteo.com/v1/forecast?latitude=" + plannerPoints.map(p => p.latitude).join(",") +
      "&longitude=" + plannerPoints.map(p => p.longitude).join(",") +
      "&forecast_days=5&timeformat=unixtime&cell_selection=sea&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kn&models=icon_global",
    seen[1],
  ]);
  assert.equal(seen[0].includes("forecast_days=5"), true);
  assert.equal(seen.every(url => !url.includes("wind_gusts_10m")), true);
  assert.doesNotMatch(ordinaryRefresh.view.textContent!, /Gust exposure/);
  assert.ok(ordinaryRefresh.cards() > 0);

  for (const days of [2, 3, 5] as const) {
    const candidate = await downloadCandidateGustBatch(plannerPoints, async url => {
      const time = Array.from({ length: days * 24 }, (_, i) => (start + i * hour) / 1000);
      const wind = String(url).includes("wind_speed_10m");
      const field = wind ? "wind_speed_10m" : "wave_height";
      const direction = wind ? "wind_direction_10m" : "wave_direction";
      return Response.json(plannerPoints.map((point, location_id) => ({
        ...point, location_id, utc_offset_seconds: 0,
        hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s",
          ...(wind ? { wind_gusts_10m: "kn" } : {}) },
        hourly: { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150),
          wave_period: time.map(() => 7), ...(wind ? { wind_gusts_10m: time.map(() => 18) } : {}) },
      })).reverse());
    }, () => start, days);
    storage.set(plannerKey, candidate.serialized);
    const fixture = plannerView(document, async () => { calls++; return Response.error(); }, () => start, { fixture: true });
    assert.equal(fixture.querySelector<HTMLButtonElement>(".cached")!.disabled, false);
    fixture.querySelector<HTMLButtonElement>(".cached")!.click();
    await tick();
    const card = fixture.querySelector(".voyage-gust-fixture")!;
    assert.ok(card);
    if (days === 5) assert.match(card.textContent!, /research\/fixture only/);
    else assert.match(card.textContent!, new RegExp(`Qualified candidate support for the ${days}-day request`));
    const ordinaryReload = plannerView(document, async () => { calls++; return Response.error(); }, () => start);
    assert.equal(ordinaryReload.querySelector<HTMLButtonElement>(".cached")!.disabled, true);
    assert.doesNotMatch(ordinaryReload.textContent!, /Gust exposure/);
  }

  const unknown = JSON.parse((await downloadCandidateGustBatch(plannerPoints, gustRequest(10, 18), () => start, 5)).serialized);
  unknown.windSource = String(unknown.windSource).replace("forecast_days=5", "forecast_days=4");
  storage.set(plannerKey, JSON.stringify(unknown));
  const rejected = plannerView(document, async () => { calls++; return Response.error(); }, () => start, { fixture: true });
  assert.equal(rejected.querySelector<HTMLButtonElement>(".cached")!.disabled, true);
  assert.doesNotMatch(rejected.textContent!, /Gust exposure/);

});

test("ordinary standard and custom legacy caches remain accepted without gust display", async () => {
  const live = await downloadBatch(plannerPoints, request, () => start, true, false, false, 2);
  const storage = new Map<string, string>([[plannerKey, live.serialized]]);
  const { document } = parseHTML("<html></html>");
  Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) } });
  let calls = 0;
  const view = plannerView(document, async () => { calls++; return Response.error(); }, () => start);
  assert.equal(view.querySelector<HTMLButtonElement>(".cached")!.disabled, false);
  view.querySelector<HTMLButtonElement>(".cached")!.click();
  await tick();
  assert.equal(calls, 0);
  assert.match(view.textContent!, /Downloaded forecast/);
  assert.doesNotMatch(view.textContent!, /Gust exposure/);
  assert.ok(view.querySelector(".planner-options article.selected"));
  const arrival = view.querySelector(".planner-options article.selected")!.textContent!.match(/Arrive [^U]+/)?.[0];
  assert.ok(arrival);

  const grid = await corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 39.2, longitude: 20.2 });
  const points = samplingPoints(grid.position);
  const customLive = await downloadBatch(points, async url => {
    const time = Array.from({ length: 48 }, (_, i) => (start + i * hour) / 1000);
    const wind = String(url).includes("wind_speed_10m");
    const field = wind ? "wind_speed_10m" : "wave_height";
    const direction = wind ? "wind_direction_10m" : "wave_direction";
    return Response.json(points.map((point, location_id) => ({
      ...point, location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s" },
      hourly: { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150), wave_period: time.map(() => 7) },
    })).reverse());
  }, () => start, true, false, false, 2);
  storage.set(plannerKey + "-custom", customLive.serialized);
  const custom = plannerView(document, async () => { calls++; return Response.error(); }, () => start);
  custom.querySelector<HTMLButtonElement>(".new-trip")!.click();
  custom.querySelector<HTMLInputElement>('[name="lat-0"]')!.value = "38.93";
  custom.querySelector<HTMLInputElement>('[name="lon-0"]')!.value = "20.68";
  custom.querySelector<HTMLInputElement>('[name="lat-1"]')!.value = "39.2";
  custom.querySelector<HTMLInputElement>('[name="lon-1"]')!.value = "20.2";
  custom.querySelector<HTMLButtonElement>(".apply-trip")!.click();
  for (let i = 0; i < 100 && custom.querySelector<HTMLButtonElement>(".cached")!.disabled; i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  await tick();
  assert.equal(custom.querySelector<HTMLButtonElement>(".cached")!.disabled, false);
  custom.querySelector<HTMLButtonElement>(".cached")!.click();
  await tick();
  assert.equal(calls, 0);
  assert.match(custom.textContent!, /Downloaded forecast/);
  assert.doesNotMatch(custom.textContent!, /Gust exposure/);
});

test("custom planner cache path rejects candidate sources on the ordinary view", async () => {
  const grid = await corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 39.2, longitude: 20.2 });
  const points = samplingPoints(grid.position);
  const gustRequest: typeof fetch = async url => {
    const time = Array.from({ length: 120 }, (_, i) => (start + i * hour) / 1000);
    const wind = String(url).includes("wind_speed_10m");
    const field = wind ? "wind_speed_10m" : "wave_height";
    const direction = wind ? "wind_direction_10m" : "wave_direction";
    return Response.json(points.map((point, location_id) => ({
      ...point, location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s",
        ...(wind ? { wind_gusts_10m: "kn" } : {}) },
      hourly: { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150),
        wave_period: time.map(() => 7), ...(wind ? { wind_gusts_10m: time.map(() => 18) } : {}) },
    })).reverse());
  };
  const { serialized } = await downloadCandidateGustBatch(points, gustRequest, () => start, 5);
  const storage = new Map<string, string>([[plannerKey + "-custom", serialized]]);
  const { document, Event } = parseHTML("<html></html>");
  Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) } });
  let calls = 0;
  const view = plannerView(document, async () => { calls++; return Response.error(); }, () => start);
  view.querySelector<HTMLButtonElement>(".new-trip")!.click();
  view.querySelector<HTMLInputElement>('[name="lat-0"]')!.value = "38.93";
  view.querySelector<HTMLInputElement>('[name="lon-0"]')!.value = "20.68";
  view.querySelector<HTMLInputElement>('[name="lat-1"]')!.value = "39.2";
  view.querySelector<HTMLInputElement>('[name="lon-1"]')!.value = "20.2";
  view.querySelector<HTMLButtonElement>(".apply-trip")!.click();
  for (let i = 0; i < 100 && !view.querySelector(".planner-map"); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  await tick();
  assert.equal(view.querySelector<HTMLButtonElement>(".cached")!.disabled, true);
  assert.doesNotMatch(view.textContent!, /Gust exposure/);
  assert.equal(calls, 0);

  const fixture = plannerView(document, async () => { calls++; return Response.error(); }, () => start, { fixture: true });
  fixture.querySelector<HTMLButtonElement>(".new-trip")!.click();
  fixture.querySelector<HTMLInputElement>('[name="lat-0"]')!.value = "38.93";
  fixture.querySelector<HTMLInputElement>('[name="lon-0"]')!.value = "20.68";
  fixture.querySelector<HTMLInputElement>('[name="lat-1"]')!.value = "39.2";
  fixture.querySelector<HTMLInputElement>('[name="lon-1"]')!.value = "20.2";
  fixture.querySelector<HTMLButtonElement>(".apply-trip")!.click();
  for (let i = 0; i < 100 && fixture.querySelector<HTMLButtonElement>(".cached")!.disabled; i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  await tick();
  assert.equal(fixture.querySelector<HTMLButtonElement>(".cached")!.disabled, false);
  fixture.querySelector<HTMLButtonElement>(".cached")!.click();
  await tick();
  assert.equal(calls, 0);
  assert.match(fixture.querySelector(".voyage-gust-fixture")!.textContent!, /sampled-cell\/time-envelope maximum/);
});
