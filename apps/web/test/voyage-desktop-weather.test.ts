import { reserve } from "../../../scripts/weather-budget.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { cacheAge, memberCount } from "../src/ionian-forecast.ts";
import { planPassage } from "../src/voyage-schedule.ts";
import { bench } from "./maplibre-bench.ts";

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
  await desktopWeather(env)(wide,true,true,signal);
  assert.equal(urls.length,18);
  await desktopWeather(env)(wide,false,false,signal);
  assert.equal(urls.length,20);
  assert.ok(urls.slice(-2).every(u => !u.includes("gust")));
  b.advance(90000);
  const updated = await desktopWeather(env)(wide,false,false,signal);
  assert.equal(updated.forecasts[0]?.retrieved, b.now());
  const saved = await desktopWeather({ ...env, consent: () => false })(wide,false,false,signal);
  assert.equal(saved.forecasts[0]?.retrieved, b.now());
});

test("malformed coordinates, budget corruption and cross-layer mismatch fail closed", async () => {
  const { env, urls } = setup();
  const load = desktopWeather(env);
  await load([{ latitude: NaN, longitude: 0 }, points[0]],false,false,signal);
  env.budget = async () => reserve({ history: "invalid", blockedUntil: 0 }, Date.now(), 4);
  await load(points,false,false,signal);
  assert.equal(urls.length,0);
});
