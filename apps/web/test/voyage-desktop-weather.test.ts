import { reserve } from "../../../scripts/weather-budget.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { cacheAge, memberCount } from "../src/ionian-forecast.ts";
import { planPassage } from "../src/voyage-schedule.ts";
import { bench } from "./maplibre-bench.ts";
import { buildCompareTable } from "../src/voyage-wizard-compare.ts";
import { parseHTML } from "linkedom";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";

const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
const points = samplingPoints(grid.position);
const signal = new AbortController().signal;
function setup() {
  const values = new Map<string, string>();
  const b = bench();
  const urls: string[] = [];
  const state = { history: [], blockedUntil: 0 };
  const env = {
    storage: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string,v: string) => values.set(k,v) } as unknown as Storage,
    budget: async (units: number, cooldown: number) => reserve(state, b.now(), units, cooldown),
    consent: () => true, now: b.now, note: (_: string) => {},
    request: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.redirect, "error");
      const data = await (await b.request(input, init)).json();
      for (const { hourly: h, hourly_units: u } of data) {
        if (url.includes("ocean_current")) {
          u.ocean_current_velocity = "kn"; u.ocean_current_direction = "°";
          h.ocean_current_velocity = h.time.map(() => .1); h.ocean_current_direction = h.time.map(() => 90);
        }
        if (url.includes("ensemble-api")) for (let i=1; i<memberCount; i++) {
          const suffix = "_member" + String(i).padStart(2, "0");
          for (const key of ["wind_speed_10m", "wind_direction_10m"]) {
            h[key+suffix] = h[key]; u[key+suffix] = u[key];
          }
        }
      }
      return Response.json(data);
    },
  };
  return { env, values, urls, b };
}

test("Desktop weather uses the selected route with consent and restores only matching fresh layers", async () => {
  const { env, values, urls, b } = setup();
  const load = desktopWeather(env);
  const local = () => desktopWeather({ ...env, consent: () => false });
  await local()(points, true, true, signal);
  await local()(points.map((p,i) => i ? p : { ...p, latitude: 39 }), true, true, signal);
  assert.equal(urls.length, 0);
  const result = await load(points,true,true,signal);
  assert.equal(result.forecasts.length, 21);
  assert.equal(result.forecasts[0].members?.length, 40);
  assert.ok(result.forecasts[0].current);
  assert.equal(result.report(undefined,undefined,0,b.now()).kind, "unavailable");
  const now = b.now();
  const trip = await planPassage(grid, { weather: "forecast", batch: result.forecasts, currents: true,
    departure: { utc: new Date(now + 3600000).toISOString() }, now,
    propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 2 });
  assert.ok(trip.weatherUsed);
  const report = result.report(trip.route, trip.plan.replay, Date.parse(trip.midnightUtc), now);
  assert.equal(report.kind, "forecast");
  assert.equal(report.rows.length, 6);
  assert.ok(values.has("sailboat-dev-route-pair-v2"));
  assert.equal((await local()(points.slice().reverse(),true,true,signal)).forecasts.length,0);
  assert.equal((await local()(points,true,true,signal)).forecasts.length,21);
  assert.equal((await local()(points,false,true,signal)).forecasts.length,0);
  b.advance(cacheAge);
  assert.equal((await local()(points,true,true,signal)).forecasts.length,0);
  values.set("sailboat-dev-route-pair-v2", "{");
  assert.equal((await local()(points,true,true,signal)).forecasts.length,0);
  assert.equal(urls.length,6);
  assert.equal(urls.filter(u => u.includes("gust") && u.includes("forecast_days=2")).length,1);
  assert.equal(urls.filter(u => u.includes("forecast_days=5")).length,4);
});

test("window gusts use each departure day, charge both requests once and restore offline", async () => {
  const { env, urls, b } = setup();
  const area = await corridor({ latitude: 39.515, longitude: 19.78 }, { latitude: 39.866, longitude: 18.47 });
  const cells = samplingPoints(area.position);
  assert.ok(cells.length > 21);
  const request = env.request;
  env.request = async (input, init) => {
    const response = await request(input, init);
    if (!String(input).includes("wind_gusts_10m")) return response;
    const data = await response.json();
    for (const cell of data) cell.hourly.wind_gusts_10m = cell.hourly.time.map((_: number, i: number) => i < 24 ? 18 : 32);
    return Response.json(data);
  };
  let cost = 0;
  const budget = env.budget;
  env.budget = (units, cooldown) => { cost += units; return budget(units, cooldown); };
  const pair = await desktopWeather(env)(cells,false,false,signal,true);
  assert.equal(cost, cells.length * 4);
  assert.equal(urls.length,4);
  assert.ok(pair.windowGusts);
  const saved = await desktopWeather({ ...env, consent: () => false })(cells,false,false,signal,true);
  assert.ok(saved.windowGusts);
  const now = b.now();
  const cards = [];
  for (const hour of [1,25,42,49]) {
    const trip = await planPassage(area, { weather: "forecast", batch: pair.forecasts,
      departure: { utc: new Date(now + hour * 3600000).toISOString() }, now,
      propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 3 });
    const midnight = Date.parse(trip.midnightUtc);
    const gust = pair.windowGusts(trip.route, area.position, midnight, now);
    assert.deepEqual(saved.windowGusts(trip.route, area.position, midnight, now), gust);
    assert.equal(gust.peakKn, hour === 1 ? 18 : hour === 49 ? undefined : 32);
    if (hour === 42) assert.match(gust.coverage, /Incomplete/);
    if (hour === 49) assert.match(gust.coverage, /Outside/);
    assert.equal(pair.windowGusts(trip.route, grid.position, midnight, now).peakKn, undefined);
    assert.equal(pair.windowGusts(trip.route, area.position, midnight, now + cacheAge).peakKn, undefined);
    cards.push({ id: String(hour), label: String(hour), selected: hour === 1, windowGusts: gust,
      leaveUtc: trip.departureUtc, arriveUtc: trip.arrivalUtc, miles: trip.route.miles, hours: 13, weatherUsed: true });
  }
  const row = buildCompareTable(cards).rows.find(r => r.id === "peak-gust");
  assert.ok(row?.kind === "metric");
  assert.match(row.cells[0].text, /18.0 kn/);
  assert.match(row.cells[1].text, /32.0 kn/);
  assert.match(row.cells[2].text, /Incomplete/);
  assert.match(row.cells[3].text, /Unavailable/);
  assert.equal(urls.length,4);
});

test("desktop window shows sampled gusts on highlighted and review-only routes", async () => {
  const { env, urls, b } = setup();
  const { document } = parseHTML("<html></html>");
  const view = renderResultsStep(document, {
    ...defaultResultsDeps(), loadLand: async () => [], now: b.now,
  }, { weather: desktopWeather(env) });
  for (const maxWindKn of ["35", "5"]) {
    view.enter({ settings: { ...defaultSettings(b.now(), "UTC"), timingMode: "window",
      localEnd: "2026-12-19T12:00", ensemble: false, currents: false, maxWindKn }, grid });
    for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(!view.busy, view.status);
    assert.match(view.querySelector(".gust-advisory")?.textContent ?? "", /Sampled peak gust 18.0 kn/);
    const arrow = view.querySelector(".wz-wind-arrow-wrap");
    assert.ok(arrow);
    const enter = new document.defaultView.Event("keydown", { bubbles: true });
    Object.defineProperty(enter, "key", { value: "Enter" });
    arrow.dispatchEvent(enter);
    assert.match(view.querySelector(".wz-wind-callout")?.textContent ?? "", /gust 18.0 kn.*Hour ending .* UTC/);
    assert.equal(view.status.includes("review only"), maxWindKn === "5");
  }
  assert.equal(urls.length,8);
});

test("experimental desktop gusts use the matching hour on day five, including offline and missing intervals", async () => {
  const { env, urls, b } = setup();
  const request = env.request;
  const area = await corridor({ latitude: 39.515, longitude: 19.78 }, { latitude: 39.866, longitude: 18.47 });
  const cells = samplingPoints(area.position);
  env.request = async (input, init) => {
    const response = await request(input, init);
    if (!String(input).includes("wind_gusts_10m")) return response;
    const data = await response.json();
    for (const cell of data) cell.hourly.wind_gusts_10m = cell.hourly.time.map((_: number, i: number) => i === 100 ? null : i / 5);
    return Response.json(data);
  };
  const now = b.now();
  for (const download of [true, false]) {
    const load = desktopWeather({ ...env, experimentalGusts: true, consent: () => download });
    const weather = await load(cells, false, false, signal, download);
    assert.equal(urls.length, 2);
    assert.equal(urls.filter(u => u.includes("wind_gusts_10m") && u.includes("forecast_days=5")).length, 1);
    const trip = await planPassage(area, { weather: "forecast", batch: weather.forecasts,
      departure: { utc: new Date(now + 97 * 3600000).toISOString() }, now,
      propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 3 });
    const sample = weather.windowGusts!(trip.route, area.position, Date.parse(trip.midnightUtc), now);
    assert.match(sample.coverage, /Incomplete/);
    assert.equal(sample.days, 5);
    assert.equal(sample.peakKn, Math.ceil(96 + trip.route.arrival) / 5);
    for (const [i, leg] of trip.route.legs.entries()) {
      const end = 96 + Math.ceil((leg.start + leg.end) / 2);
      assert.equal(sample.legs?.[i]?.kn, end === 100 ? undefined : end / 5);
    }
    assert.ok(sample.legs?.some(v => !v));
  }
  assert.equal((await desktopWeather({ ...env, consent: () => false })(cells,false,false,signal,true)).forecasts.length,0);
});

test("conflicting model IDs suppress experimental gusts on download and reload without discarding wind", async () => {
  const { env, urls, b } = setup();
  const request = env.request;
  env.request = async (input, init) => {
    const response = await request(input, init);
    if (!String(input).includes("wind_gusts_10m")) return response;
    const data = await response.json();
    data[0].model_run = "A";
    data[1].run_id = "B";
    return Response.json(data);
  };
  for (const download of [true, false]) {
    const load = desktopWeather({ ...env, experimentalGusts: true, consent: () => download });
    const weather = await load(points, false, false, signal, true);
    assert.equal(weather.forecasts[0].wind.values.get(b.now()), 10);
    assert.equal(weather.forecasts[0].waves.values.size, 120);
    assert.ok(weather.forecasts.every(cell => cell.gust?.quality === "unknown"));
    assert.equal(urls.length, 2);
  }
});

test("individual desktop passage keeps replay and supplies arrow gusts without extra downloads on click", async () => {
  const { env, urls, b } = setup();
  const { document } = parseHTML("<html></html>");
  const view = renderResultsStep(document, {
    ...defaultResultsDeps(), loadLand: async () => [], now: b.now,
  }, { weather: desktopWeather({ ...env, experimentalGusts: true }) });
  view.enter({ settings: { ...defaultSettings(b.now(), "UTC"), ensemble: false, currents: false }, grid });
  for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(!view.busy, view.status);
  assert.match(view.querySelector(".gust-advisory")?.textContent ?? "", /Experimental five-day/);
  assert.match(view.querySelector(".gust-advisory details")?.textContent ?? "", /Two-day gust scenario replay/);
  assert.equal(view.summary?.cards[0].winds?.peakGustKn, 18);
  assert.equal(view.summary?.cards[0].mapPaint?.windBarbs[0].gustKn, 18);
  assert.equal(view.querySelector(".wz-wind-gust")?.textContent, "G18");
  assert.equal(urls.length,4);
});

test("Desktop weather fails closed on cancellation, denied storage and provider errors", async () => {
  const { env, urls } = setup();
  const load = desktopWeather(env);
  await assert.rejects(load(points,false,false,AbortSignal.abort()), { name: "AbortError" });
  env.budget = async () => { throw Error("denied"); };
  assert.equal((await load(points,false,false,signal)).forecasts.length,0);
  assert.equal(urls.length,0);
  const broken = setup();
  let attempts = 0;
  const fail = desktopWeather({ ...broken.env, request: async () => { attempts++; return new Response("", { status: 429 }); } });
  for (let i=0; i<2; i++) assert.equal((await fail(points,false,false,signal)).forecasts.length,0);
  assert.equal(attempts,2);
});


test("refresh reserves weighted cost across tabs and recovers after the rolling limit", async () => {
  const { env, urls, b } = setup();
  const notes: string[] = [];
  env.note = text => notes.push(text);
  for (let i=0; i<3; i++) await desktopWeather(env)(points,true,true,signal);
  assert.equal(urls.length,12);
  assert.match(notes.at(-1)!, /limit reached/);
  b.advance(90000);
  await desktopWeather(env)(points,true,true,signal);
  assert.equal(urls.length,18);
  const wide = Array.from({length: 60}, (_,i) => ({latitude:38 + i * .001, longitude:19}));
  assert.match(await env.budget(660, 0), /Too many samples/);
  const large = await desktopWeather(env)(wide,true,true,signal);
  assert.equal(urls.length,21);
  assert.ok(urls.slice(-3).every(u => !u.includes("ensemble-api") && !u.includes("gust")));
  assert.match(notes.at(-1)!, /ensemble skipped/);
  assert.equal(large.forecasts.length,60);
  assert.ok(large.forecasts[0].current);
  assert.equal(large.forecasts[0].members,undefined);
  await desktopWeather(env)(wide,false,false,signal);
  assert.equal(urls.length,23);
  assert.ok(urls.slice(-2).every(u => !u.includes("gust")));
  b.advance(90000);
  const updated = await desktopWeather(env)(wide,false,false,signal);
  assert.equal(updated.forecasts[0]?.retrieved, b.now());
  const saved = await desktopWeather({ ...env, consent: () => false })(wide,false,false,signal);
  assert.equal(saved.forecasts[0]?.retrieved, b.now());
});

test("a distant coastal wave cell is excluded without losing the other forecasts, including on reload", async () => {
  const { env, urls, b } = setup();
  const request = env.request;
  env.request = async (input, init) => {
    const response = await request(input, init);
    if (!String(input).includes("wave_height")) return response;
    const cells = await response.json();
    cells[0].latitude += 0.6;
    cells[0].hourly.wave_height.fill(99);
    return Response.json(cells);
  };
  for (const consent of [true, false]) {
    const result = await desktopWeather({ ...env, consent: () => consent })(points,true,true,signal);
    assert.equal(result.forecasts.length, points.length);
    assert.equal(result.forecasts[0].waves.values.size, 0);
    assert.equal(result.forecasts[0].wind.values.size, 120);
    assert.equal(result.forecasts[1].waves.values.size, 120);
    const trip = await planPassage(grid, { weather: "forecast", batch: result.forecasts, currents: true,
      departure: { utc: new Date(b.now() + 3600000).toISOString() }, now: b.now(),
      propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 2 });
    assert.ok(trip.weatherUsed);
    assert.ok(trip.route.legs.every(leg => leg.wave <= 2));
    assert.equal(result.report(trip.route, trip.plan.replay, Date.parse(trip.midnightUtc), b.now()).kind, "unavailable");
  }
  assert.equal(urls.length, 6);
});

test("a short local quota wait reserves once more before the first download, with no background retries", async () => {
  const { env, urls, b } = setup();
  const wide = Array.from({ length: 45 }, (_, i) => ({ latitude: 38 + i * .001, longitude: 19 }));
  assert.equal(await env.budget(495, 0), "");
  let waits = 0;
  const load = desktopWeather({ ...env, waitForQuota: async until => {
    waits++;
    assert.equal(urls.length, 0);
    assert.equal(until - b.now(), 85000);
    b.advance(85000);
    return true;
  } });
  assert.equal((await load(wide,true,true,signal)).forecasts.length,45);
  assert.equal(urls.length, 4);
  assert.equal((await load(wide,true,true,signal)).source,"cached");
  assert.equal(waits, 1);
  assert.equal(urls.length, 4);
});

test("cancelled or blocked reservations never send a route", async () => {
  const { env, urls, b } = setup();
  const limited = () => Promise.resolve("Weather limit reached. Try again after " + new Date(b.now()+5000).toISOString() + ".");
  for (const ready of [false, true]) {
    const load = desktopWeather({ ...env, budget: limited, waitForQuota: async () => ready });
    assert.equal((await load(points,true,true,signal)).forecasts.length, 0);
  }
  const control = new AbortController();
  const load = desktopWeather({ ...env, budget: limited, waitForQuota: async () => { control.abort(); return true; } });
  await assert.rejects(load(points,true,true,control.signal), { name: "AbortError" });
  assert.equal(urls.length, 0);
});

test("malformed coordinates, budget corruption and cross-layer mismatch fail closed", async () => {
  const { env, urls } = setup();
  const load = desktopWeather(env);
  await load([{ latitude: NaN, longitude: 0 }, points[0]],false,false,signal);
  env.budget = async () => reserve({ history: "invalid", blockedUntil: 0 }, Date.now(), 4);
  await load(points,false,false,signal);
  assert.equal(urls.length,0);
});
