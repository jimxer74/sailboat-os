import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { weatherBudget } from "../../../scripts/weather-budget.mjs";
import { usagePanel } from "../src/voyage-weather-usage-view.ts";
import type { Activity } from "../src/voyage-weather-usage.ts";
import { acquisition, evictions, limits, lookup, type Archive, type Snapshot } from "../src/voyage-weather-cache.ts";
import { quote } from "../../../scripts/weather-budget.mjs";
import { budgetText, weatherQuote } from "../src/voyage-weather-quote.ts";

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

function cachedDesktop() {
  const { env, urls, b } = setup();
  const records = new Map<string, Snapshot>();
  const costs: number[] = [];
  const archive: Archive = {
    async list() { return [...records.values()]; },
    async add(row) {
      for (const id of evictions([...records.values()], row)) records.delete(id);
      records.set(row.id, row);
    },
    async touch(id, used) { records.get(id)!.used = used; },
  };
  let message = "";
  const opts = { ...env, archive, experimentalGusts: true, note: (text: string) => { message = text; },
    budget: async (units: number, cooldown: number) => {
      costs.push(units);
      return env.budget(units, cooldown);
    } };
  return { opts, costs, b, urls, records, message: () => message };
}

test("A → B → offline A after restart reuses the original batch and route at zero cost", async () => {
  const { opts, b, costs, urls, records } = cachedDesktop();
  const load = desktopWeather(opts);
  const a = points.slice(0, 15);
  const first = await load(a, true, true, signal);
  assert.equal(first.forecasts.length, 15);
  assert.deepEqual(costs, [195]);
  const other = a.map((p, i) => i ? p : { ...p, longitude: p.longitude + .000001 });
  const partial = await lookup(opts.archive, opts.storage, other, true, true, false, b.now(), signal);
  assert.equal(partial.covered, 14);
  assert.equal(partial.hit, undefined);
  assert.match(partial.reason, /coherent/);
  const second = await load(other, true, true, signal);
  assert.equal(records.size, 2);
  assert.notEqual(first.acquisitionId, second.acquisitionId);
  const calls = urls.length;
  b.disconnect();
  const again = await desktopWeather(opts)(a, true, true, signal);
  assert.equal(again.source, "cached");
  assert.equal(again.acquisitionId, first.acquisitionId);
  assert.deepEqual(again.forecasts, first.forecasts);
  assert.equal(urls.length, calls);
  assert.deepEqual(costs, [195, 195]);
  assert.equal(acquisition(15, true, true, false).units, 195);
  const sub = await desktopWeather({ ...opts, consent: () => false })(a.slice(2, 8).reverse(), false, false, signal, true);
  assert.equal(sub.forecasts.length, 6);
  assert.equal(sub.forecasts[0].members, undefined);
  assert.equal(sub.forecasts[0].current, undefined);
  assert.deepEqual(sub.forecasts[0].wind, first.forecasts[7].wind);
  assert.equal(sub.forecasts[0].gust?.source, first.forecasts[7].gust?.source);
  assert.equal(sub.refreshForReview, undefined);
  assert.equal(urls.length, calls);
  assert.deepEqual(costs, [195, 195]);
});

test("saved selection preserves original retrieval, exact track, replay and zero debit across planning changes", async () => {
  const { opts, b, costs, records } = cachedDesktop();
  const original = await desktopWeather(opts)(points, false, false, signal);
  b.advance(1000);
  await desktopWeather({ ...opts, fresh: () => true })(points, false, false, signal);
  assert.equal(records.size, 2);
  const offline = desktopWeather({ ...opts, consent: () => false, selection: () => original.acquisitionId });
  const restored = await offline(points, false, false, signal);
  assert.deepEqual(original.forecasts, restored.forecasts);
  for (const h of [1, 2]) {
    const plan = (batch: typeof original.forecasts) => planPassage(grid, {
      weather: "forecast", batch, now: b.now(), departure: { utc: new Date(b.now() - 1000 + h * 3600000).toISOString() },
      propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 2,
    });
    const first = await plan(original.forecasts), next = await plan(restored.forecasts);
    assert.ok(first.weatherUsed && next.weatherUsed);
    assert.deepEqual(next.route, first.route);
    assert.equal(restored.report(next.route, next.plan.replay, Date.parse(next.midnightUtc), b.now()).kind, "forecast");
  }
  assert.equal(costs.length, 2);
  records.delete(original.acquisitionId!);
  assert.equal((await offline(points, false, false, signal)).forecasts.length, 0);
  assert.equal(costs.length, 2);
});

test("invalid saved evidence, stale times and unsupported layers fail closed with no debit", async () => {
  const { opts, b, costs, records } = cachedDesktop();
  const a = points.slice(0, 6);
  await desktopWeather(opts)(a, false, false, signal);
  const offline = desktopWeather({ ...opts, consent: () => false });
  assert.equal((await offline(a, true, false, signal)).forecasts.length, 0);
  const row = [...records.values()][0], original = row.raw;
  for (const corrupt of [
    (d: any) => { d.wind[1].location_id = 0; },
    (d: any) => { delete d.waves[0].hourly.wave_period; },
    (d: any) => { delete d.wind[2].hourly.wind_direction_10m; },
    (d: any) => { d.retrieved += 1; },
    (d: any) => { d.windSource += "&other=1"; },
    (d: any) => { d.wind[0].run_id = "A"; d.wind[1].run_id = "B"; },
    (d: any) => { d.simulated = true; },
    (d: any) => { d.wind[0].hourly.time[0] -= 3600; },
  ]) {
    const envelope = JSON.parse(original), primary = JSON.parse(envelope.primary);
    corrupt(primary);
    envelope.primary = JSON.stringify(primary);
    row.raw = JSON.stringify(envelope);
    assert.equal((await offline(a, false, false, signal)).forecasts.length, 0);
  }
  row.raw = original;
  b.advance(cacheAge);
  const expired = await offline(a, false, false, signal);
  assert.match(expired.diagnostic!, /expired/);
  assert.equal(costs.length, 1);
});

test("eviction is bounded, storage failure keeps the last good record and refresh bypasses cache", async () => {
  const { opts, b, records, costs, message } = cachedDesktop();
  const original = await desktopWeather(opts)(points, false, false, signal);
  const raw = [...records.values()][0].raw;
  const rows = Array.from({ length: limits.count }, (_, i) => ({ id: String(i), used: i,
    retrieved: b.now() - (i === 3 ? cacheAge : 0), raw }));
  assert.deepEqual(evictions(rows, { ...rows[0], used: b.now() }), ["3"]);
  b.advance(1000);
  const revision = await original.refreshForReview!(signal);
  assert.equal(revision.forecasts[0].retrieved, b.now());
  assert.equal(records.size, 1);
  assert.equal(costs[1], points.length * 2);
  opts.archive.add = async () => { throw Error("quota"); };
  const retry = await desktopWeather({ ...opts, fresh: () => true })(points, false, false, signal);
  assert.ok(retry.forecasts.length);
  assert.match(message(), /not saved/);
  assert.equal([...records.values()][0].raw, raw);
});

test("read-only allowance distinguishes binding windows and provider cooldown with no reservation", async () => {
  const now = Date.UTC(2026, 11, 19);
  const state = { history: [{ at: now, units: 405 }], blockedUntil: now + 3600000 };
  const before = structuredClone(state);
  const info = quote(state, now, 195);
  assert.equal(info.allowances[0].remaining, 194);
  assert.deepEqual(info.binding, ["minute"]);
  assert.equal(info.admissibleAt, state.blockedUntil);
  assert.equal(info.allowances[0].until, now + 85000);
  const text = budgetText(info);
  assert.match(text, /Provider backoff/);
  assert.match(text, /Local quota blocked/);
  assert.deepEqual(state, before);
  assert.throws(() => quote(state, now - 1, 195));
});

test("missing pair only uses two requests with explicit matching runs, never substitutes a full download", async () => {
  for (const run of ["matching", "unknown", "changed", "too late"]) {
    const { opts, b, records, costs, urls } = cachedDesktop();
    opts.archive.supplement = async (id, before, raw) => {
      assert.equal(records.get(id)?.raw, before);
      records.get(id)!.raw = raw;
    };
    const transport = opts.request;
    let supplement = false;
    opts.request = async (url, init) => {
      const cells = await (await transport(url, init)).json();
      if (run !== "unknown") for (const cell of cells)
        cell.model_run = (String(url).includes("marine-api") ? "wave-" : "wind-") + (supplement && run === "changed" ? "2" : "1");
      return Response.json(cells);
    };
    const a = points.slice(0, 15);
    const original = await desktopWeather(opts)(a, false, false, signal, true);
    assert.equal(urls.length, 2);
    const record = records.get(original.acquisitionId!)!;
    const before = record.raw;
    supplement = true;
    b.advance(run === "too late" ? 12001 : 1000);
    const next = await desktopWeather({ ...opts, supplement: () => original.acquisitionId })(a, false, false, signal);
    const eligible = run === "matching" || run === "changed";
    assert.equal(urls.length, eligible ? 4 : 2);
    assert.ok(urls.slice(2).every(url => url.includes("forecast_days=2")));
    assert.deepEqual(costs, eligible ? [30, 30] : [30]);
    if (run === "matching") {
      assert.equal(next.forecasts[0].retrieved, original.forecasts[0].retrieved);
      assert.equal(JSON.parse(record.raw).primary, JSON.parse(before).primary);
      assert.equal(JSON.parse(record.raw).candidate.retrieved, b.now());
    } else {
      assert.equal(next.forecasts.length, 0);
      assert.equal(record.raw, before);
    }
  }
});

test("planner shows coverage, replay eligibility and local allowance without a provider request", async () => {
  const { opts, b, costs, urls } = cachedDesktop();
  const a = points.slice(0, 15);
  await desktopWeather(opts)(a, false, false, signal);
  const calls = urls.length;
  const { document } = parseHTML("<html></html>");
  let quotes = 0;
  const panel = weatherQuote(document, { now: b.now, async quote(plan) {
    quotes++;
    const cost = acquisition(plan.points.length, plan.currents, plan.ensemble, plan.window);
    assert.equal(cost.units, 60);
    return { now: b.now(), cost, coverage: await lookup(opts.archive, opts.storage, plan.points, plan.currents, cost.ensemble, plan.window, b.now(), signal),
      budget: quote({ history: [], blockedUntil: 0 }, b.now(), 60) as any };
  } }, () => true);
  try {
    await panel.show({ points: a, currents: false, ensemble: false, window: false });
    assert.match(panel.panel.textContent!, /Cache hit · 15\/15/);
    assert.match(panel.panel.textContent!, /0 units.*60 estimated units/);
    assert.match(panel.panel.textContent!, /minute 599/);
    assert.equal(panel.pair.hidden, true);
    assert.equal(quotes, 1);
    assert.equal(costs.length, 1);
    assert.equal(urls.length, calls);
  } finally { panel.reset(); }
});

function observedDesktop() {
  const { opts, urls } = cachedDesktop();
  const file = join(mkdtempSync(join(tmpdir(), "observed-weather-")), "test.json");
  const controller = weatherBudget(file);
  const env = { ...opts, budget: async (units: number, cooldown: number, _: unknown, id?: string) =>
    controller(units, cooldown, false, id), record: async (event: Activity) => controller.record(event) };
  return { env, urls, controller, file, report: () => weatherBudget(file)(0,0,"usage") };
}

test("actual transport, ensemble weight, cache savings and missing historical outcomes survive restart", async () => {
  const { env, urls, report, controller, file } = observedDesktop();
  controller(40);
  await desktopWeather(env)(points,true,true,signal);
  const before = readFileSync(file, "utf8");
  await desktopWeather(env)(points,true,true,signal);
  await desktopWeather({ ...env, consent: () => false })(points.map(p => ({ ...p, latitude: 10 })),true,false,signal);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(urls.length, 6);
  const data = report();
  const find = (key: string) => data.recent.find((r: Activity) => r.outcome === key);
  assert.equal(find("unknown").reserved, 40);
  assert.equal(find("download").reserved, 273);
  assert.equal(find("download").dispatched, 273);
  assert.equal(find("download").requests.length, 6);
  assert.equal(find("cache").estimated, 273);
  assert.equal(find("cache").reserved, 0);
  assert.equal(find("miss").dispatched, 0);
  assert.equal(readFileSync(file, "utf8"), before);
  const { document } = parseHTML("<html></html>");
  const panel = usagePanel(document, async () => data);
  panel.querySelector("button")!.click();
  await Promise.resolve();
  assert.match(panel.textContent!, /40 reserved units have unknown/);
  assert.match(panel.textContent!, /273 units/);
  assert.match(panel.textContent!, /Ensemble 2xx/);
  assert.equal(panel.querySelectorAll("tbody tr").length, 4);
  writeFileSync(file + ".usage.json", "bad");
  assert.equal(report().unavailable, true);
  assert.equal(report().recent.length, 2);
  assert.equal(report().allowances[0].remaining, 286);
});

test("rejected 2xx data never claims success or counts unsent replay calls, no quota refund", async () => {
  const { env, report } = observedDesktop();
  await desktopWeather({ ...env, request: async () => Response.json([]) })(points,true,false,signal);
  await new Promise(resolve => setImmediate(resolve));
  const row = report().recent[0];
  assert.equal(row.outcome, "failed");
  assert.equal(row.reserved, 105);
  assert.equal(row.dispatched, 63);
  assert.deepEqual(row.requests.map((r: {status:string}) => r.status), ["ok","ok","ok"]);
});

test("rate limit and failed fetches are observed, subsequent refusal does not dispatch", async () => {
  const { env, report } = observedDesktop();
  const load = desktopWeather({ ...env, request: async url => {
    if (String(url).includes("marine")) throw Error("offline");
    return new Response(null, {status:429});
  } });
  await load(points,false,false,signal,true);
  await load(points,false,false,signal,true);
  await new Promise(resolve => setImmediate(resolve));
  const rows = report().recent;
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r: Activity) => r.outcome === "denied").reserved, 0);
  const failed = rows.find((r: Activity) => r.outcome === "failed");
  assert.equal(failed.dispatched, 42);
  assert.deepEqual(failed.requests.map((r: {status:string}) => r.status).sort(), ["limited","network"]);
  assert.ok(report().providerUntil);
});
