import { trialWeather } from "../src/voyage-weather-trial.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cacheAge, downloadBatch, hour, memberCount } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { planPassage } from "../src/voyage-schedule.ts";
import { createPlannerWeather, type PlannerWeather } from "../src/voyage-planner-weather.ts";
import { pairedWeather } from "../src/voyage-gust-provider.ts";
import { bench, start } from "./maplibre-bench.ts";

const grid = await corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 39.43, longitude: 20.2 });
const points = samplingPoints(grid.position);
const signal = new AbortController().signal;
const key = "sailboat-maplibre-icon-global-pair-v1";

// Fake transport only. No global fetch or browser is needed.
function setup(delay = 0, missing = -1) {
  const b = bench(delay, missing);
  const calls: string[] = [];
  const values = new Map<string, string>();
  const navigator = { onLine: true };
  const doc = { defaultView: { navigator, localStorage: {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => values.set(name, value),
  } } } as unknown as Document;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    const response = await b.request(input, init);
    const cells = await response.json();
    for (const { hourly, hourly_units } of cells) {
      if (url.includes("ocean_current_velocity")) {
        hourly_units.ocean_current_velocity = "kn";
        hourly_units.ocean_current_direction = "°";
        hourly.ocean_current_velocity = hourly.time.map(() => 0.1);
        hourly.ocean_current_direction = hourly.time.map(() => 90);
      }
      if (url.includes("ensemble-api")) {
        for (let i = 1; i < memberCount; i++) {
          const suffix = "_member" + String(i).padStart(2, "0");
          for (const field of ["wind_speed_10m", "wind_direction_10m"]) {
            hourly[field + suffix] = hourly[field];
            hourly_units[field + suffix] = hourly_units[field];
          }
        }
      }
    }
    return Response.json(cells);
  };
  const deps = { download: downloadBatch, now: b.now, fetch };
  return { b, calls, values, navigator, doc, deps, open: () => pairedWeather(doc, deps) };
}

async function passage(weather: PlannerWeather, departure = 1) {
  const result = await planPassage(grid, {
    weather: "forecast", batch: weather.forecasts, currents: !!weather.forecasts[0].current,
    departure: { utc: new Date(start + departure * hour).toISOString() }, now: start,
    propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 2,
  });
  assert.ok(result.weatherUsed);
  return result;
}

test("ordinary gate never acquires gusts or reads a cached or injected pair", async () => {
  const { calls, doc, deps, navigator, values, open } = setup();
  const paired = await open()(points, true, true, signal);
  assert.equal(paired.source, "paired");
  assert.ok(values.has(key));
  values.set("sailboat-maplibre-simulated-pair-v1", values.get(key)!);
  calls.length = 0;
  const load = createPlannerWeather(doc, deps);
  const stock = await load(points, true, true, signal);
  assert.equal(stock.source, "primary");
  assert.deepEqual(stock.forecasts, paired.forecasts);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(url => url.includes("forecast_days=5") && !url.includes("wind_gusts_10m")));
  assert.deepEqual(stock.report(undefined, undefined, start, start), { kind: "unavailable", reason: "disabled" });
  navigator.onLine = false;
  assert.equal((await load(points, true, true, signal)).forecasts.length, 0);
  assert.equal(calls.length, 4);
});

test("default layers, actual plan context, UTC coverage and offline cache stay aligned", async () => {
  const { calls, open, navigator, values } = setup();
  const weather = await open()(points, true, true, signal);
  assert.equal(weather.source, "paired");
  assert.equal(weather.forecasts[0].members?.length, 40);
  assert.ok(weather.forecasts[0].current);
  assert.equal(calls.length, 6);
  assert.equal(calls.filter(s => s.includes("wind_gusts_10m") && s.includes("forecast_days=2")).length, 1);
  assert.equal(new Set(calls).size, calls.length);
  const { route, plan } = await passage(weather);
  const report = weather.report(route, plan.replay, start, start);
  assert.equal(report.kind, "forecast");
  assert.equal(report.lastIntervalEnd, start + 47 * hour);
  assert.equal(report.rows.length, 6);
  assert.equal(report.rows[0].originalGust.peakKn, 18);
  assert.equal(report.rows[2].retimedGust.peakKn, 28);
  assert.equal(report.rows[0].arrival, report.rows[2].arrival);
  assert.equal(weather.report(route, plan.replay, start + 24 * hour, start).kind, "unavailable");
  assert.equal(weather.report(route, plan.replay, start, start + cacheAge).kind, "unavailable");
  const beyond = await passage(weather, 49);
  assert.deepEqual(weather.report(beyond.route, beyond.plan.replay, start + 48 * hour, start),
    { kind: "unavailable", reason: "outside-window" });
  navigator.onLine = false;
  const restored = await open()(points, true, true, signal);
  assert.equal(restored.source, "cached");
  assert.deepEqual(restored.report(route, plan.replay, start, start), report);
  assert.equal((await open()(points, false, true, signal)).forecasts.length, 0);
  assert.equal((await open()(points.slice(1), true, true, signal)).forecasts.length, 0);
  values.set("sailboat-maplibre-simulated-pair-v1", values.get(key)!);
  values.delete(key);
  assert.equal((await open()(points, true, true, signal)).forecasts.length, 0);
  assert.equal(calls.length, 6);
});

test("interrupted refresh preserves a matching fresh pair, then drops it on expiry", async () => {
  const { b, open, values, navigator } = setup();
  const load = open();
  const first = await load(points, false, false, signal);
  assert.equal(first.source, "paired");
  const bytes = values.get(key)!;
  b.failGust();
  const retained = await load(points, false, false, signal);
  assert.equal(retained.source, "retained");
  assert.equal(retained.forecasts[0].wind.values.get(start + hour), 10);
  assert.deepEqual(first.forecasts, retained.forecasts);
  assert.ok(values.get(key) === bytes);
  b.advance(cacheAge);
  const fresh = await load(points, false, false, signal);
  assert.equal(fresh.source, "primary");
  assert.equal(fresh.forecasts[0].wind.values.get(start + 8 * hour), 22);
  navigator.onLine = false;
  const expired = await open()(points, false, false, signal);
  assert.equal(expired.forecasts.length, 0);
  assert.deepEqual(expired.report(undefined, undefined, start, b.now()), { kind: "unavailable", reason: "expired" });
});

test("invalid candidate metadata never invents a peak or destroys independent primary weather", async () => {
  const { open, values, navigator } = setup();
  await open()(points, false, false, signal);
  const original = values.get(key)!;
  navigator.onLine = false;
  for (const change of [
    (c: any) => c.wind[0].hourly_units.wind_gusts_10m = "m/s",
    (c: any) => c.wind[1].location_id = 0,
    (c: any) => c.wind[1].longitude += 0.1,
    (c: any) => c.wind[0].hourly.time[47]++,
    (c: any) => c.wind[0].hourly.wind_speed_10m[7]++,
    (c: any) => c.simulatedBench = true,
    (c: any) => c.windSource += "&extra=1",
    (c: any) => { c.wind[0].model_run = "a"; c.wind[1].run_id = "b"; },
    (c: any) => c.wind.forEach((v: any) => v.hourly.wind_gusts_10m.fill(null)),
  ]) {
    const data = JSON.parse(original);
    change(data.candidate);
    values.set(key, JSON.stringify(data));
    const saved = await open()(points, false, false, signal);
    assert.equal(saved.forecasts[0].wind.values.get(start + hour), 10);
    assert.deepEqual(saved.report(undefined, undefined, start, start), { kind: "unavailable", reason: "incompatible" });
  }
  for (const raw of ["{", "x".repeat(4 * 1024 * 1024 + 1), '{"simulated":true}']) {
    values.set(key, raw);
    assert.equal((await open()(points, false, false, signal)).forecasts.length, 0);
  }
});

test("skew limit is inclusive and missing intervals stay partial", async () => {
  const good = setup(12000, 4);
  const weather = await good.open()(points, false, false, signal);
  assert.equal(weather.source, "paired");
  const { route, plan } = await passage(weather);
  const report = weather.report(route, plan.replay, start, good.b.now());
  assert.equal(report.kind, "forecast");
  const peak = report.rows[0].originalGust;
  assert.ok(peak.covered > 0 && peak.covered < peak.required);
  const late = setup(12001);
  assert.equal((await late.open()(points, false, false, signal)).source, "primary");
  assert.equal(late.values.size, 0);
});

test("rejected, oversized or non-JSON responses cannot replace usable primary forecasts", async () => {
  for (const invalid of [
    () => new Response("{}", { status: 503 }),
    () => new Response("<html>error</html>"),
    () => new Response("{}", { headers: { "content-type": "application/json", "content-length": "1048577" } }),
    () => new Response(new Uint8Array(1048577), { headers: { "content-type": "application/json" } }),
    () => new Response("{", { headers: { "content-type": "application/json" } }),
  ]) {
    const { doc, deps, values } = setup();
    const attempts: (RequestInit | undefined)[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (!String(input).includes("wind_gusts_10m")) return deps.fetch(input, init);
      attempts.push(init);
      return invalid();
    };
    const result = await pairedWeather(doc, { ...deps, fetch })(points, false, false, signal);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0]?.redirect, "error");
    assert.equal(attempts[0]?.credentials, "omit");
    assert.equal(attempts[0]?.cache, "no-store");
    assert.equal(result.source, "primary");
    assert.equal(result.forecasts[0].wind.values.get(start + hour), 10);
    assert.equal(values.size, 0);
  }
});

test("cancelled and superseded downloads cannot publish despite a late response", async () => {
  for (const cancel of [true, false]) {
    const { doc, deps, values } = setup();
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const controller = new AbortController();
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (String(input).includes("wind_gusts_10m") && !values.size) {
        started.resolve();
        await release.promise;
      }
      return deps.fetch(input, init);
    };
    const load = pairedWeather(doc, { ...deps, fetch });
    const slow = load(points, false, false, controller.signal);
    await started.promise;
    if (cancel) controller.abort();
    else {
      values.set(key, "keep");
      assert.equal((await load(points, true, true, signal)).source, "paired");
    }
    const before = values.get(key);
    release.resolve();
    await assert.rejects(slow, { name: "AbortError" });
    assert.ok(values.get(key) === before);
  }
});

test("storage failure keeps the session pair without crossing into another corridor", async () => {
  const { doc, open, navigator, calls } = setup();
  Object.defineProperty(doc.defaultView, "localStorage", { get() { throw new Error("blocked"); } });
  const load = open();
  assert.equal((await load(points, false, false, signal)).source, "paired");
  navigator.onLine = false;
  assert.equal((await load(points, false, false, signal)).source, "cached");
  const other = points.map(p => ({ ...p, longitude: p.longitude + 0.01 }));
  assert.equal((await load(other, false, false, signal)).forecasts.length, 0);
  assert.equal((await open()(points, false, false, signal)).forecasts.length, 0);
  assert.equal(calls.length, 4);
});

test("21 vs 39 real corridor samples: bound all transport and reject invalid points before download", async () => {
  const wide = samplingPoints((await corridor({ latitude: 37.90, longitude: 20.60 },
    { latitude: 39.50, longitude: 20.20 })).position);
  assert.equal(points.length, 21);
  assert.equal(wide.length, 39);
  for (const samples of [points, wide]) {
    const { doc, deps, calls, values } = setup();
    const requests: (RequestInit | undefined)[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      requests.push(init);
      return deps.fetch(input, init);
    };
    const load = pairedWeather(doc, { ...deps, fetch });
    const result = await load(samples, true, true, signal);
    assert.equal(result.forecasts.length, samples.length);
    assert.equal(result.forecasts[0].wind.values.get(start + hour), 10);
    assert.equal(result.forecasts[0].members?.length, 40);
    assert.equal(requests.length, samples === points ? 6 : 4);
    assert.ok(requests.every(r => r?.redirect === "error" && r.credentials === "omit" && r.cache === "no-store"));
    if (samples === wide) {
      assert.ok(calls.every(url => !url.includes("wind_gusts_10m")));
      assert.equal(values.size, 0);
      assert.deepEqual(result.report(undefined, undefined, start, start), { kind: "unavailable", reason: "unsupported" });
    } else assert.equal(result.source, "paired");
    const count = requests.length;
    for (const invalid of [{ latitude: 91 }, { longitude: NaN }]) {
      const bad = samples.map((p, i) => i ? p : { ...p, ...invalid });
      const rejected = await load(bad, true, true, signal);
      assert.equal(rejected.forecasts.length, 0);
      assert.equal(requests.length, count);
    }
  }
});

const trialGrid = await corridor({ latitude: 38.3, longitude: 18.9 }, { latitude: 38.65, longitude: 19.1 });
const publicPoints = samplingPoints(trialGrid.position);
function trialSetup() {
  const b = setup();
  Object.assign(b.navigator, { locks: { request: async (_: string, _opts: unknown, run: () => boolean) => run() } });
  return b;
}

test("trial reserves one weighted refresh across reloads, rejects other routes and replays next UTC day", async () => {
  const { doc, deps, calls, values, b } = trialSetup();
  const open = (refresh: boolean) => trialWeather(doc, deps, () => refresh);
  await open(false)(publicPoints, true, true, signal);
  await open(true)(points, true, true, signal);
  assert.equal(calls.length, 0);
  const loaded = await open(true)(publicPoints, true, true, signal);
  assert.equal(loaded.source, "paired");
  assert.equal(loaded.expiresAt, start + cacheAge);
  assert.equal(calls.length, 6);
  assert.ok([...values.values()].includes("273"));
  assert.ok(!values.has(key));
  const result = await planPassage(trialGrid, {
    weather: "forecast", batch: loaded.forecasts, currents: true,
    departure: { utc: new Date(start + 30 * hour).toISOString() }, now: start,
    propulsion: { kind: "fixed", motorKn: 5 }, windLimit: 30, waveLimit: 2,
  });
  assert.ok(result.weatherUsed);
  const report = loaded.report(result.route, result.plan.replay, Date.parse(result.midnightUtc), start);
  assert.equal(report.kind, "forecast");
  assert.equal(report.rows.length, 6);
  assert.equal((await open(true)(publicPoints, true, true, signal)).source, "cached");
  b.advance(cacheAge);
  assert.equal((await open(true)(publicPoints, true, true, signal)).forecasts.length, 0);
  assert.equal(calls.length, 6);
});

test("trial denies access without locks or storage and keeps a failed reservation spent", async () => {
  const denied = setup();
  await trialWeather(denied.doc, denied.deps, () => true)(publicPoints, false, false, signal);
  assert.equal(denied.calls.length, 0);
  const locked = trialSetup();
  locked.doc.defaultView!.localStorage.setItem = () => { throw Error("denied"); };
  await trialWeather(locked.doc, locked.deps, () => true)(publicPoints, false, false, signal);
  assert.equal(locked.calls.length, 0);
  const { doc, deps, calls } = trialSetup();
  const fail = trialWeather(doc, { ...deps, fetch: async input => {
    calls.push(String(input));
    return new Response("", { status: 429 });
  } }, () => true);
  assert.match((await fail(publicPoints, false, false, signal)).diagnostic!, /429/);
  await fail(publicPoints, false, false, signal);
  assert.equal(calls.length, 2);
});

test("coastal wave offset withholds gusts and reports the matching limit", async () => {
  const { doc, deps, calls } = setup();
  const load = pairedWeather(doc, { ...deps, fetch: async (url, init) => {
    const response = await deps.fetch(url, init);
    if (!String(url).includes("wave_height")) return response;
    const raw = await response.json();
    raw[11].latitude += 0.255;
    return Response.json(raw);
  } });
  const result = await load(points, false, false, signal);
  assert.match(result.diagnostic!, /12 NM/);
  assert.equal(calls.length, 2);
  assert.equal(result.source, "primary");
});

test("ordinary cancellation reaches underlying transport", async () => {
  const { doc, deps } = setup();
  const controller = new AbortController();
  const seen: AbortSignal[] = [];
  const load = createPlannerWeather(doc, { ...deps, fetch: async (_, init) => {
    seen.push(init!.signal!);
    return new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(Error("cancelled"))));
  } });
  const pending = load(points, false, false, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(seen.length, 2);
  assert.ok(seen.every(s => s.aborted));
});
