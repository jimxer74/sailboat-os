import { parseHTML } from "linkedom";
import { appendAdvisory, advisorySummary } from "../src/voyage-advisory-view.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { downloadBatch, hour, type Forecast } from "../src/ionian-forecast.ts";
import { corridor, type Corridor } from "../src/voyage-corridor.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { planWithAdvisories } from "../src/voyage-advisory.ts";

const now = Date.UTC(2026, 11, 15);
const departure = { utc: new Date(now).toISOString() };
const trip = { weather: "forecast" as const, now, departure, windLimit: 25, waveLimit: 2,
  propulsion: { kind: "fixed" as const, motorKn: 5 } };
const local = corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 38.98, longitude: 20.63 });
function batch(grid: Corridor, wind = 10, wave = .5, count = 24): Forecast[] {
  const values = (v: number) => new Map(Array.from({ length: count }, (_, i) => [now + hour * i, v]));
  return samplingPoints(grid.position).map(point => ({
    retrieved: now, wind: { ...point, values: values(wind), direction: values(120) },
    waves: { ...point, values: values(wave), direction: values(180), period: values(7) },
  }));
}

test("complete options at the limits retain the normal plan, exceedances preserve the actual forecast", async () => {
  const grid = await local;
  const normal = await planWithAdvisories(grid, { ...trip, batch: batch(grid, 25, 2) });
  assert.ok(!("advisory" in normal) && normal.weatherUsed);
  const out = await planWithAdvisories(grid, { ...trip, batch: batch(grid, 30, 2.8) });
  assert.ok("advisory" in out && out.advisory === "exceeded");
  assert.ok(out.options.length);
  for (const o of out.options) {
    assert.deepEqual(o.issues, ["wind", "waves"]);
    assert.equal(o.wind, 30);
    assert.equal(o.wave, 2.8);
    assert.equal(o.segments[0].startUtc, departure.utc);
    assert.ok(o.segments.every(s => s.issues.includes("wind")));
    o.positions.slice(1).forEach((p, i) => assert.ok(!grid.blocked(o.positions[i], p)));
  }
  assert.ok(!("assess" in out));
  const { document } = parseHTML("<html></html>");
  const card = document.createElement("article");
  appendAdvisory(document, card, out, 0);
  assert.match(card.textContent!, /Wind exceeds 25 kn/);
  assert.match(card.textContent!, /Waves exceed 2 m/);
  assert.equal(card.querySelectorAll("details p").length, 1);
  assert.ok(advisorySummary(out).cards.every(c => !c.selected));
});

test("unknown waves retain excessive wind and never become zero-height seas", async () => {
  const grid = await local, data = batch(grid, 32);
  for (const f of data) f.waves.values.clear();
  const out = await planWithAdvisories(grid, { ...trip, batch: data });
  assert.ok("advisory" in out && out.advisory === "estimate");
  assert.equal(out.wind, 32);
  assert.equal(out.wave, null);
  assert.ok(out.issues.includes("wave-gap") && out.issues.includes("wind"));
  assert.equal(out.missingNm, grid.routeNm);
  assert.deepEqual(out.positions, grid.route.map(v => v.position));
});

test("a 790 NM passage retains the checked route and distinguishes the uncovered tail", async () => {
  const grid = await corridor({ latitude: 27.7, longitude: -16.7 }, { latitude: 17, longitude: -25 });
  const out = await planWithAdvisories(grid, { ...trip, batch: batch(grid, 12, 1, 120) });
  assert.ok("advisory" in out && out.advisory === "estimate");
  assert.ok(out.miles > 780 && out.missingNm > 180 && out.missingNm < out.miles);
  assert.equal(out.wind, 12);
  assert.equal(out.segments.at(-1)?.wind, null);
  assert.equal(out.segments.at(-1)?.wave, null);
  assert.equal(out.arrivalUtc, new Date(now + Math.round(grid.routeNm / 5 * hour)).toISOString());
});

test("offline, expired data and a missed arrival retain geometry while invalid requests and aborts stop", async () => {
  const grid = await local;
  for (const data of [undefined, batch(grid).map(f => ({ ...f, retrieved: now - 6 * hour }))]) {
    const out = await planWithAdvisories(grid, { ...trip, batch: data, arrival: { utc: new Date(now + 60000).toISOString() } });
    assert.ok("advisory" in out && out.advisory === "estimate");
    assert.equal(out.wind, null);
    assert.ok(out.lateMinutes! > 0);
  }
  await assert.rejects(planWithAdvisories({ ...grid, coverage: { covered: false } }, trip), { code: "unknown-coverage" });
  await assert.rejects(planWithAdvisories(grid, { ...trip, signal: AbortSignal.abort() }), { name: "AbortError" });
  await assert.rejects(planWithAdvisories(grid, { ...trip, windLimit: -1 }), { code: "invalid-model" });
});

test("optional partial downloads retain valid columns without weakening strict imports", async () => {
  const grid = await local, points = samplingPoints(grid.position);
  const request: typeof fetch = async url => {
    if (String(url).includes("marine-api")) throw Error("offline");
    return Response.json(points.map((p, location_id) => ({ ...p, location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°" },
      hourly: { time: [now / 1000, (now + hour) / 1000], wind_speed_10m: [28, 29], wind_direction_10m: [40, 45] } })));
  };
  await assert.rejects(downloadBatch(points, request, () => now, true, false, false, 5), /offline/);
  const out = await downloadBatch(points, request, () => now, true, false, false, 5, true);
  assert.equal(out.serialized, "");
  const estimate = await planWithAdvisories(grid, { ...trip, batch: out.forecasts });
  assert.ok("advisory" in estimate && estimate.advisory === "estimate");
  assert.ok(estimate.wind! > 28);
  assert.equal(estimate.wave, null);
});

test("an interior gap does not erase later observations or hide a later breach", async () => {
  const grid = await corridor({ latitude: 36.9, longitude: -9 }, { latitude: 36.8, longitude: -9.5 });
  const data = batch(grid);
  for (const f of data) {
    f.wind.values.delete(now + 2 * hour);
    f.waves.values.set(now + 4 * hour, 3.2);
  }
  const out = await planWithAdvisories(grid, { ...trip, batch: data });
  assert.ok("advisory" in out && out.advisory === "estimate");
  assert.ok(out.missingNm > 0 && out.missingNm < grid.routeNm);
  assert.ok(out.issues.includes("wind-gap") && out.issues.includes("waves"));
  assert.equal(out.segments.at(-1)?.wind, 10);
  assert.ok(out.wave! > 2);
  const { document } = parseHTML("<html></html>");
  const card = document.createElement("article");
  appendAdvisory(document, card, out, 0);
  assert.match(card.querySelector(".wz-pass-weather")!.textContent!, /Peak wind 10.0 kn · Peak waves/);
  const samples = card.querySelector("details")!.textContent!;
  assert.match(samples, /Wind and waves by segment/);
  assert.match(samples, /incomplete coverage/);
  const sections = card.querySelector("details:last-child")!.textContent!;
  assert.match(sections, /Wind unknown/);
  assert.match(sections, /Waves over limit/);
});

test("arrival-only estimates preserve the deadline when there is time and never start in the past", async () => {
  const grid = await local;
  for (const minutes of [10, 90]) {
    const arrival = { utc: new Date(now + minutes * 60000).toISOString() };
    const out = await planWithAdvisories(grid, { ...trip, departure: undefined, arrival });
    assert.ok("advisory" in out && out.advisory === "estimate");
    assert.ok(Date.parse(out.departureUtc) >= now);
    assert.equal(out.lateMinutes! > 0, minutes === 10);
  }
});
