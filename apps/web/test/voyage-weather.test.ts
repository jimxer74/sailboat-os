import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { cacheAge, candidateGustSources, downloadBatch, downloadCandidateGustBatch, forecastSources, hour, parseBatch, parseFixtureGustBatch } from "../src/ionian-forecast.ts";
import { exposure, planTrip, relativeAngle } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { currentField, forecastField, nearestWindCell, plannerKey, plannerPoints } from "../src/voyage-weather.ts";

const start = Date.UTC(2026, 11, 13);
const tomorrow = start + 24 * hour;
const trip = { earliest: 6, latest: 12, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };
const request: typeof fetch = async url => {
  const time = Array.from({ length: 48 }, (_, i) => (start + i * hour) / 1000);
  if (String(url).includes("ocean_current_velocity")) {
    assert.match(String(url), /ocean_current_direction&wind_speed_unit=kn/);
    return Response.json(plannerPoints.map((point, location_id) => ({
      ...point, location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", ocean_current_velocity: "kn", ocean_current_direction: "°" },
      hourly: { time, ocean_current_velocity: time.map(() => .6), ocean_current_direction: time.map(() => 320) },
    })).reverse());
  }
  const wind = String(url).includes("wind_speed_10m");
  const field = wind ? "wind_speed_10m" : "wave_height";
  const direction = wind ? "wind_direction_10m" : "wave_direction";
  assert.ok(String(url).includes(direction));
  return Response.json(plannerPoints.map((point, location_id) => ({
    ...point, location_id, utc_offset_seconds: 0,
    hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s" },
    hourly: { time, [field]: time.map((_, i) => wind ? (i < 32 ? 30 : 10) : 0.5),
      [direction]: time.map(() => 150), wave_period: time.map(() => 7) },
  })).reverse());
};

test("cached currents validate units, expire and preserve missing readings", async () => {
  const { serialized } = await downloadBatch(plannerPoints, request, () => start, true, true);
  const data = JSON.parse(serialized);
  const batch = parseBatch(data, plannerPoints, true);
  const flow = currentField(batch, tomorrow, start);
  assert.deepEqual(flow(0, 4, 6), { speed: .6, toward: 320 });
  batch[1].current!.direction!.set(tomorrow + 6 * hour, null);
  assert.equal(flow(0, 4, 6.5), null);
  batch[1].current!.values.set(tomorrow + 6 * hour, 0);
  assert.equal(flow(0, 4, 6)?.speed, 0);
  assert.equal(flow(0, 4, 23.1), null);
  assert.throws(() => currentField(batch, tomorrow, start + cacheAge), /expired/);
  data.currents[0].hourly_units.ocean_current_velocity = "km/h";
  assert.throws(() => parseBatch(data, plannerPoints, true), /Unexpected forecast/);
});

test("adding currents needs an explicit refresh and comparison reuses the same download", async () => {
  const { document, Event } = parseHTML("<html></html>");
  let calls = 0;
  const view = plannerView(document, url => { calls++; return request(url); }, () => start);
  const toggle = view.querySelector<HTMLInputElement>('[name="planner-currents"]')!;
  const refresh = view.querySelector<HTMLButtonElement>(".refresh")!;
  refresh.click();
  await new Promise(resolve => setImmediate(resolve));
  toggle.checked = true;
  toggle.dispatchEvent(new Event("change"));
  assert.match(view.textContent!, /Refresh with ocean currents/);
  assert.equal(calls, 2);
  refresh.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(view.textContent!, /Mid-leg current 0.60 kn toward 320°/);
  assert.match(view.textContent!, /No wind against current detected/);
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  assert.doesNotMatch(view.textContent!, /Mid-leg current/);
  assert.equal(calls, 5);
});

test("opposing forecast flows appear on the card, selected map and passage table", async () => {
  const { document } = parseHTML("<html></html>");
  const view = plannerView(document, async url => {
    const response = await request(url);
    if (!String(url).includes("ocean_current_velocity")) return response;
    const cells = await response.json();
    for (const cell of cells) cell.hourly.ocean_current_direction.fill(150);
    return Response.json(cells);
  }, () => start);
  view.querySelector<HTMLInputElement>('[name="planner-currents"]')!.checked = true;
  view.querySelector<HTMLButtonElement>(".refresh")!.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(view.querySelector(".planner-options")!.textContent!, /Wind against current · 12 of 12 legs/);
  assert.match(view.querySelector(".planner-map svg title")!.textContent!, /Wind against current/);
  assert.match(view.querySelector("td.opposing-flow")!.textContent!, /Wind 10.0 kn from 150° · Current 0.60 kn toward 150°/);
});

test("forecast search rejects early departures and records actual leg samples", async () => {
  const { forecasts } = await downloadBatch(plannerPoints, request, () => start, true);
  const sample = forecastField(forecasts, tomorrow, start);
  assert.deepEqual(sample(0, 4, 7.5), { wind: 20, wave: 0.5, windFrom: 150, waveFrom: 150, period: 7 });
  assert.equal(sample(0, 4, 23.01), null);
  const { options } = planTrip(trip, 120, sample);
  assert.equal(Math.min(...options.map(o => o.route.departure)), 8);
  assert.ok(options.every(o => o.route.legs.every(l => l.wind === 10 && l.wave === 0.5)));
  forecasts[1].waves.values.set(tomorrow + 8 * hour, null);
  assert.equal(sample(0, 4, 8.5), null);
  assert.ok(sample(0, 7, 8.5));
  const missing = planTrip({ ...trip, earliest: 8, latest: 8 }, 120, sample);
  assert.equal(missing.coverageGap, true);
  assert.equal(missing.options.length, 0);
  assert.throws(() => forecastField(forecasts, tomorrow, start + cacheAge), /expired/);
  assert.throws(() => forecastField(forecasts, tomorrow, start - 1), /expired/);
});

test("a local wave limit violation changes the chosen path at a fixed departure", async () => {
  const { forecasts } = await downloadBatch(plannerPoints, request, () => start, true);
  const search = () => planTrip({ ...trip, earliest: 8, latest: 8 }, 120,
    forecastField(forecasts, tomorrow, start)).preferred;
  const calm = search();
  const middle = forecasts[7].waves.values;
  for (const t of middle.keys()) middle.set(t, 3);
  const detour = search();
  assert.ok(calm && detour);
  assert.notDeepEqual(detour.path, calm.path);
  assert.ok(detour.miles > calm.miles);
  assert.equal(detour.peakWave, 0.5);
});

test("planner switches sources explicitly, handles failed refresh and blocks stale results", async () => {
  const { document, Event } = parseHTML("<html></html>");
  let time = start, fail = false, calls = 0;
  const view = plannerView(document, async url => {
    calls++;
    return fail ? Response.error() : request(url);
  }, () => time);
  const click = (name: string) => view.querySelector<HTMLButtonElement>("." + name)!.click();
  const submit = () => view.querySelector("form")!.dispatchEvent(new Event("submit"));
  const results = view.querySelector(".planner-results")!;
  assert.equal(calls, 0);
  click("refresh");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  assert.match(results.textContent!, /forecast waves at 08:00/);
  assert.match(results.textContent!, /10.0 kn/);
  assert.match(results.textContent!, /Following seas from 150° · 7.0 s period/);
  assert.match(results.textContent!, /Headwind exposure 0.0/);
  const date = view.querySelector<HTMLInputElement>('[name="forecast-date"]')!;
  date.value = "2026-12-15";
  date.dispatchEvent(new Event("change"));
  assert.match(view.textContent!, /without complete forecast/);
  assert.equal(results.querySelector("article"), null);
  date.value = "2026-12-14";
  fail = true;
  click("refresh");
  await new Promise(resolve => setImmediate(resolve));
  submit();
  assert.equal(results.childElementCount, 0);
  click("cached");
  assert.match(results.textContent!, /forecast waves/);
  time += cacheAge;
  submit();
  assert.match(view.textContent!, /expired/);
  assert.equal(results.childElementCount, 0);
  click("simulate");
  assert.match(results.textContent!, /simulated waves/);
});

test("direction follows the short arc across north and ambiguous or missing inputs block samples", async () => {
  const { forecasts, serialized } = await downloadBatch(plannerPoints, request, () => start, true);
  const { wind, waves } = forecasts[1];
  const read = forecastField(forecasts, start, start);
  wind.direction!.set(start, 350).set(start + hour, 10);
  waves.direction!.set(start, 10).set(start + hour, 350);
  waves.period!.set(start, 3);
  assert.deepEqual(read(0, 4, .5), { wind: 30, wave: .5, windFrom: 0, waveFrom: 0, period: 5 });
  wind.direction!.set(start, 190);
  assert.equal(read(0, 4, .5), null);
  wind.direction!.set(start, null);
  assert.equal(read(0, 4, 0), null);
  wind.direction!.set(start, 360);
  waves.period!.set(start, 0);
  assert.equal(read(0, 4, .5), null);
  const raw = JSON.parse(serialized);
  raw.waves[0].hourly.wave_direction[0] = 361;
  assert.throws(() => parseBatch(raw, plannerPoints, true), /Invalid hourly/);
  raw.waves[0].hourly.wave_direction[0] = 90;
  raw.waves[0].hourly_units.wave_period = "min";
  assert.throws(() => parseBatch(raw, plannerPoints, true), /Unexpected forecast/);
});

test("short head seas add exposure and headwinds can create a separate departure alternative", () => {
  assert.equal(relativeAngle(355, 5), 10);
  const base = { wind: 12, wave: 1, windFrom: 0, waveFrom: 0, period: 3 };
  assert.deepEqual(exposure(base, 0), { headwind: 12, dose: 1.75 });
  assert.deepEqual(exposure({ ...base, period: 7 }, 180), { headwind: 0, dose: 1 });
  // Use a sailable headwind angle and allow time for the slower downwind passage.
  const result = planTrip({ ...trip, arriveBy: 28 }, 120, (_r, _l, t) => ({ ...base, windFrom: t < 12 ? 30 : 150 }), "sail");
  const option = result.options.find(o => o.label === "Less headwind");
  assert.equal(option?.route.departure, 12);
  assert.equal(option?.route.headwind, 0);
  assert.ok(result.preferred!.headwind > 0);
});

test("period and wave direction independently change the crew choice at identical heights", () => {
  const baseline = { wind: 10, windFrom: 150, wave: 1, waveFrom: 150, period: 8 };
  const choose = (morning: Partial<typeof baseline>) => planTrip(trip, 120,
    (_row, _lane, time) => time < 12 ? { ...baseline, ...morning } : baseline).preferred!.departure;
  assert.equal(choose({}), 6);
  assert.equal(choose({ period: 2 }), 8);
  assert.equal(choose({ waveFrom: 320 }), 8);
});

function gustPlannerRequest(gust: number | null | "omit" | "bad" = 18): typeof fetch {
  return async url => {
    const time = Array.from({ length: 120 }, (_, i) => (start + i * hour) / 1000);
    const wind = String(url).includes("wind_speed_10m");
    const field = wind ? "wind_speed_10m" : "wave_height";
    const direction = wind ? "wind_direction_10m" : "wave_direction";
    const gusts = gust === "omit" ? undefined : time.map(() => gust === "bad" ? -4 : gust);
    return Response.json(plannerPoints.map((point, location_id) => ({
      ...point, location_id, utc_offset_seconds: 0, generationtime_ms: 9,
      hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s",
        ...(wind && gusts ? { wind_gusts_10m: "kn" } : {}) },
      hourly: { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150),
        wave_period: time.map(() => 7), ...(wind && gusts ? { wind_gusts_10m: gusts } : {}) },
    })).reverse());
  };
}

test("legacy and candidate planner caches keep expiry, source checks and unknown gusts", async () => {
  const live = await downloadBatch(plannerPoints, request, () => start, true, false, false, 5);
  const legacy = parseBatch(JSON.parse(live.serialized), plannerPoints, true, 5);
  assert.equal(legacy[0].gust?.quality, "unknown");
  assert.equal(forecastField(legacy, tomorrow, start)(0, 4, 8)?.wind, 10);
  assert.ok(nearestWindCell(legacy, plannerPoints[0]));

  const candidate = await downloadCandidateGustBatch(plannerPoints, gustPlannerRequest(18), () => start, 5);
  assert.throws(() => parseBatch(JSON.parse(candidate.serialized), plannerPoints, true, 5), /Unknown forecast source/);
  const enabled = parseFixtureGustBatch(JSON.parse(candidate.serialized), plannerPoints, 5);
  assert.equal(enabled[0].gust?.quality, "known");
  assert.equal(enabled[0].gust?.values.get(start + 8 * hour), 18);
  assert.equal(forecastField(enabled, tomorrow, start)(0, 4, 8)?.wind, 10);
  assert.equal(candidateGustSources(plannerPoints, 5).wind.includes("wind_gusts_10m"), true);
  assert.equal(forecastSources(plannerPoints, true, 5).wind.includes("wind_gusts_10m"), false);

  const malformed = await downloadCandidateGustBatch(plannerPoints, gustPlannerRequest("bad"), () => start, 5);
  const broken = parseFixtureGustBatch(JSON.parse(malformed.serialized), plannerPoints, 5);
  assert.equal(broken[0].gust?.quality, "invalid");
  assert.equal(forecastField(broken, tomorrow, start)(0, 4, 8)?.wind, 10);

  assert.throws(() => forecastField(legacy, tomorrow, start + cacheAge), /expired/);
  assert.throws(() => forecastField(legacy, tomorrow, start - 1), /expired/);
  const raw = JSON.parse(live.serialized);
  raw.windSource = "https://example.invalid/forecast";
  assert.throws(() => parseBatch(raw, plannerPoints, true, 5), /Unknown forecast source/);
});

test("ordinary live downloads stay gust-free for 2-, 3- and 5-day requests", async () => {
  for (const days of [2, 3, 5] as const) {
    const seen: string[] = [];
    const horizonRequest: typeof fetch = async url => {
      seen.push(String(url));
      const time = Array.from({ length: days * 24 }, (_, i) => (start + i * hour) / 1000);
      const wind = String(url).includes("wind_speed_10m");
      const field = wind ? "wind_speed_10m" : "wave_height";
      const direction = wind ? "wind_direction_10m" : "wave_direction";
      return Response.json(plannerPoints.map((point, location_id) => ({
        ...point, location_id, utc_offset_seconds: 0,
        hourly_units: { time: "unixtime", [field]: wind ? "kn" : "m", [direction]: "°", wave_period: "s" },
        hourly: { time, [field]: time.map(() => wind ? 10 : 0.5), [direction]: time.map(() => 150), wave_period: time.map(() => 7) },
      })).reverse());
    };
    const live = await downloadBatch(plannerPoints, horizonRequest, () => start, true, false, false, days);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(seen, [forecastSources(plannerPoints, true, days).wind, forecastSources(plannerPoints, true, days).waves]);
    assert.equal(seen.every(url => !url.includes("wind_gusts_10m")), true);
    assert.equal(forecastSources(plannerPoints, true, days).wind.includes("wind_gusts_10m"), false);
    const batch = parseBatch(JSON.parse(live.serialized), plannerPoints, true, days);
    assert.equal(batch[0].gust?.quality, "unknown");
    assert.equal(forecastField(batch, start, start)(0, 4, 8)?.wind, 10);
  }
});

test("offline reload of legacy and candidate caches performs no fetch", async () => {
  const { document } = parseHTML("<html></html>");
  const storage = new Map<string, string>();
  Object.defineProperty(document.defaultView, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  } });
  const live = await downloadBatch(plannerPoints, request, () => start, true, false, false, 5);
  storage.set(plannerKey, live.serialized);
  let calls = 0;
  const legacyView = plannerView(document, async () => { calls++; return Response.error(); }, () => start);
  assert.equal(calls, 0);
  assert.equal(legacyView.querySelector<HTMLButtonElement>(".cached")!.disabled, false);
  legacyView.querySelector<HTMLButtonElement>(".cached")!.click();
  assert.equal(calls, 0);
  assert.match(legacyView.textContent!, /Downloaded forecast/);
  assert.doesNotMatch(legacyView.textContent!, /Gust exposure/);

  const candidate = await downloadCandidateGustBatch(plannerPoints, gustPlannerRequest(22), () => start, 5);
  storage.set(plannerKey, candidate.serialized);
  const ordinaryCandidate = plannerView(document, async () => { calls++; return Response.error(); }, () => start);
  assert.equal(ordinaryCandidate.querySelector<HTMLButtonElement>(".cached")!.disabled, true);
  assert.equal(calls, 0, "ordinary reload rejects candidate cache without fetching");
  assert.doesNotMatch(ordinaryCandidate.textContent!, /Gust exposure/);

  const fixtureView = plannerView(document, async () => { calls++; return Response.error(); }, () => start, { fixture: true });
  assert.equal(fixtureView.querySelector<HTMLButtonElement>(".cached")!.disabled, false);
  fixtureView.querySelector<HTMLButtonElement>(".cached")!.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0, "offline reload performs no fetch");
  assert.match(fixtureView.textContent!, /Downloaded forecast/);
});
