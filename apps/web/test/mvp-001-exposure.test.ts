import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { forecastView } from "../src/forecast-view.ts";
import { cacheAge, forecastKey, hour, sources } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { replayRoute, stressTest } from "../src/voyage-robustness.ts";
import { renderExposureCard } from "../src/experiments/mvp-001/card.ts";
import { assessGustExposure } from "../src/experiments/mvp-001/exposure.ts";

const midnight = Date.UTC(2026, 11, 19);
const at = (hours: number) => midnight + Math.round(hours * hour);
const cellId = "synthetic-corridor-cell";
const sea = Object.freeze({ wind: 20, wave: 0.75, windFrom: 270, waveFrom: 270, period: 5 });
const trip = Object.freeze({ earliest: 6, latest: 6, speed: 8, windLimit: 25, waveLimit: 2, arriveBy: 12 });
const scenario = Object.freeze({ label: "Synthetic sustained wind +10 kn", wind: 10 });
const sidecar = Object.freeze({
  unit: "kn", timeBasis: "UTC", interval: "preceding-hour-maximum",
  provenance: "synthetic-fixture",
  readings: Object.freeze([
    Object.freeze({ cellId, endUtcMs: at(7), gustKn: 24 }),
    Object.freeze({ cellId, endUtcMs: at(8), gustKn: 30 }),
  ]),
});
const grid = await corridor({ latitude: 38.55, longitude: 20.3 }, { latitude: 38.75, longitude: 20.25 });
const plan = planTrip(trip, 0, () => sea, "fixed", false, undefined, undefined, grid);
assert.ok(plan.preferred);
const route = plan.preferred;
const segments = route.legs.map(leg => ({ cellId, startUtcMs: at(leg.start), endUtcMs: at(leg.end) }));
const exposure = () => assessGustExposure(segments, sidecar);

function card(gust: ReturnType<typeof exposure>, replay: ReturnType<typeof replayRoute>) {
  const { document } = parseHTML("<html></html>");
  return renderExposureCard(document, {
    baselineSustainedKn: route.peakWind, fixtureLimitKn: trip.windLimit,
    scenarioSustainedKn: sea.wind + scenario.wind, gust, replay,
  });
}

test("AC1/2/5: timed route, interval peak, replay failure and isolated DOM evidence", t => {
  assert.ok(segments.some(s => s.startUtcMs < at(7) && s.endUtcMs > at(7)));
  const before = structuredClone({ route, options: plan.options, trip, sea, sidecar, segments });
  const normalStress = stressTest(route, plan.replay);
  const gust = exposure();
  assert.equal(gust.status, "complete");
  assert.deepEqual([gust.peakKn, gust.covered, gust.required], [30, 2, 2]);

  const replay = replayRoute(route, plan.replay, scenario);
  assert.deepEqual(replay, { label: scenario.label, status: "failed", reason: "wind", segment: 1, start: 6 });
  assert.deepEqual({ route, options: plan.options, trip, sea, sidecar, segments }, before);
  assert.deepEqual(stressTest(route, plan.replay), normalStress);

  const rendered = card(gust, replay);
  const lines = [...rendered.children].map(element => element.textContent);
  assert.deepEqual(lines, [
    "Simulation only — wind exposure",
    "Baseline sustained wind peak: 20 kn. Synthetic sustained limit: 25 kn. Fixture margin: +5 kn.",
    "Synthetic gust interval peak: 30 kn.",
    "Gust coverage: 2/2 distinct mapped cell-intervals. Each value is a preceding-hour UTC maximum.",
    "Synthetic sustained wind +10 kn: 30 kn sustained input. Input vs. synthetic limit margin: −5 kn. Gusts and waves held fixed.",
    "Replay failed at leg 1: Wind limit.",
    "Independent sensitivity check using synthetic data and limits. It provides no passage clearance.",
  ]);
  t.diagnostic(lines.join("\n"));
});

test("AC1: exact boundaries, zero-duration segments, and distinct cell-interval coverage", () => {
  const segment = { cellId, startUtcMs: at(6), endUtcMs: at(7) };
  const duplicate = { ...segment, startUtcMs: at(6.5) };
  const zero = { ...segment, startUtcMs: at(8), endUtcMs: at(8) };
  const first = assessGustExposure([segment, duplicate, zero], sidecar);
  assert.deepEqual([first.peakKn, first.covered, first.required], [24, 1, 1]);
  const next = assessGustExposure([{ ...segment, startUtcMs: at(7), endUtcMs: at(8) }], sidecar);
  assert.deepEqual([next.peakKn, next.covered, next.required], [30, 1, 1]);
  const otherCell = assessGustExposure([segment, { ...segment, cellId: "another-cell" }], sidecar);
  assert.deepEqual([otherCell.status, otherCell.covered, otherCell.required], ["partial", 1, 2]);
  assert.equal(assessGustExposure([zero], sidecar).status, "unknown");
});

test("AC1: invalid or oversized fixture inputs fail closed", () => {
  const valid = { cellId, startUtcMs: at(6), endUtcMs: at(7) };
  const fullDay = { cellId, startUtcMs: at(0), endUtcMs: at(24) };
  const rejected = [
    [{ ...valid, startUtcMs: 1e30, endUtcMs: 2e30 }],
    [{ ...valid, startUtcMs: at(6) + 0.5 }],
    [{ ...valid, startUtcMs: NaN }],
    [{ ...valid, startUtcMs: at(7) + 1 }],
    [{ ...fullDay, endUtcMs: at(24) + 1 }],
    Array.from({ length: 65 }, () => valid),
    Array.from({ length: 11 }, () => fullDay),
  ];
  for (const segments of rejected) {
    assert.deepEqual(assessGustExposure(segments, sidecar), {
      status: "invalid", covered: 0, required: 0, unmapped: 0,
    });
  }
  assert.equal(assessGustExposure([fullDay], sidecar).required, 24);
  for (const readings of [
    [{ ...sidecar.readings[0], endUtcMs: at(25) }],
    Array.from({ length: 257 }, () => sidecar.readings[0]),
  ]) {
    const result = assessGustExposure([valid], { ...sidecar, readings });
    assert.equal(result.status, "invalid");
    assert.equal(result.peakKn, undefined);
  }
});

test("AC3/5: null, absent, invalid and unmapped gust evidence remain explicit", () => {
  const missing = { ...sidecar, readings: [sidecar.readings[0], { ...sidecar.readings[1], gustKn: null }] };
  const partial = assessGustExposure(segments, missing);
  assert.deepEqual([partial.status, partial.peakKn, partial.covered, partial.required], ["partial", 24, 1, 2]);
  const gap = replayRoute(route, { ...plan.replay, field: () => null }, scenario);
  assert.equal(gap.status, "unknown");
  const content = card(partial, gap).textContent!;
  assert.match(content, /Partial gust peak from covered intervals: 24 kn/);
  assert.match(content, /1\/2 distinct mapped cell-intervals/);
  assert.match(content, /Replay unknown at leg 1: Missing coverage/);
  assert.match(content, /30 kn sustained input\. Input vs\. synthetic limit margin: −5 kn/);
  assert.match(content, /Assessed passage exposure margin unavailable because the replay is incomplete/);
  assert.match(content, /It provides no passage clearance/);
  assert.doesNotMatch(content, /Assessed passage exposure margin:|Replay completed/);

  const unmapped = assessGustExposure([...segments, { startUtcMs: at(6), endUtcMs: at(7) }], sidecar);
  assert.equal(unmapped.status, "partial");
  assert.match(card(unmapped, gap).textContent!, /Route coverage is incomplete.*no cell mapping/);

  const absent = assessGustExposure(segments);
  assert.equal(absent.status, "unknown");
  assert.match(card(absent, gap).textContent!, /Gust exposure unknown/);
  for (const invalid of [
    { ...sidecar, unit: "m/s" },
    { ...sidecar, readings: [{ ...sidecar.readings[0], gustKn: -1 }] },
    { ...sidecar, readings: [sidecar.readings[0], sidecar.readings[0]] },
    { ...sidecar, readings: [{ ...sidecar.readings[0], endUtcMs: at(6.5) }] },
  ]) {
    const result = assessGustExposure(segments, invalid);
    assert.equal(result.status, "invalid");
    assert.equal(result.peakKn, undefined);
    assert.match(card(result, gap).textContent!, /Gust evidence invalid/);
  }
  assert.equal(plan.preferred.peakWind, 20);
});

test("AC3: the single-point legacy cache reloads and expires with zero requests", async () => {
  const { document } = parseHTML("<html></html>");
  function response(field: string, unit: string, value: number) {
    return {
      latitude: 39.25, longitude: 20.25, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", [field]: unit },
      hourly: { time: [at(6) / 1000, at(7) / 1000], [field]: [value, value] },
    };
  }
  const raw = JSON.stringify({
    retrieved: at(6), windSource: sources.wind, waveSource: sources.waves,
    wind: response("wind_speed_10m", "kn", 20), waves: response("wave_height", "m", 0.75),
  });
  const storage = {
    getItem(key: string) { assert.equal(key, forecastKey); return raw; },
    setItem() { assert.fail("offline reload must not write"); },
  };
  let requests = 0;
  const offline = (now: number) => forecastView(document, storage, async () => {
    requests++;
    return new Response(null, { status: 503 });
  }, () => now);
  assert.match(offline(at(6)).querySelector("table")!.textContent!, /20/);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(requests, 0, "valid cache reload requests");
  const expired = offline(at(6) + cacheAge);
  assert.equal(expired.querySelector("table"), null);
  assert.match(expired.textContent!, /expired/i);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(requests, 0, "expired cache reload requests");
});

test("AC4: a permissive synthetic polar changes progress on the same sailing geometry", () => {
  const model = { polar: { winds: [20, 30], rows: [
    { angle: 45, speeds: [5, 7] }, { angle: 180, speeds: [5, 7] },
  ] } };
  const sailing = planTrip({ ...trip, windLimit: 35 }, 0, () => sea, "sail", false, undefined, undefined, grid, model);
  const selected = sailing.preferred;
  assert.ok(selected);
  const before = structuredClone(selected);
  const calls: number[][] = [];
  const field = (row: number, lane: number, time: number) => {
    calls.push([row, lane, time]);
    return sea;
  };
  const context = { ...sailing.replay, field };
  const control = replayRoute(selected, context, { label: "Control" });
  assert.equal(control.status, "met");
  assert.equal(control.arrival, selected.arrival);
  const baselineSamples = calls.splice(0);
  const advanced = replayRoute(selected, context, scenario);
  assert.equal(advanced.status, "met");
  assert.equal(advanced.peakWind, 30);
  assert.equal(advanced.peakWave, sea.wave);
  assert.ok(advanced.arrival < selected.arrival);
  assert.equal(calls[0][2], selected.departure);
  assert.deepEqual(calls.map(([r, l]) => [r, l]), baselineSamples.map(([r, l]) => [r, l]));
  assert.notDeepEqual(calls.map(([, , time]) => time), baselineSamples.map(([, , time]) => time));
  assert.deepEqual(selected, before);
});
