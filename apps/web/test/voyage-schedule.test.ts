import assert from "node:assert/strict";
import { test } from "node:test";
import { hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { planPassage } from "../src/voyage-schedule.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { replayRoute } from "../src/voyage-robustness.ts";

const now = Date.UTC(2026, 11, 31, 23);
const departure = { utc: "2026-12-31T23:37Z" };
const arrival = { utc: "2027-01-01T00:30Z" };
const passage = corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 38.98, longitude: 20.63 });
const polar = { winds: [4, 16], rows: [0, 180].map(angle => ({ angle, speeds: [4, 4] })) };
const readings = (value: number) => new Map(Array.from({ length: 5 }, (_, i) => [now + i * hour, value]));
async function fixture() {
  const grid = await passage;
  const batch = samplingPoints(grid.position).map(point => ({
    retrieved: now, wind: { ...point, values: readings(10), direction: readings(120) },
    waves: { ...point, values: readings(.5), direction: readings(180), period: readings(7) },
  }));
  return { weather: "forecast" as const, now, batch, propulsion: { kind: "fixed" as const, motorKn: 5 },
    windLimit: 25, waveLimit: 2 };
}

test("timing only uses the checked geometry, with an exact minute and no weather result", async () => {
  const grid = await passage;
  const request = { weather: "off" as const, now, speed: 5 };
  const out = await planPassage(grid, { ...request, departure });
  assert.equal(out.weatherUsed, false);
  assert.equal(out.departureUtc, "2026-12-31T23:37:00.000Z");
  assert.ok(!("plan" in out));
  assert.equal(out.arrivalUtc, new Date(Date.parse(departure.utc) + Math.round(grid.routeNm / 5 * hour)).toISOString());
  const back = await planPassage(grid, { ...request, arrival });
  assert.ok(back.marginMinutes! >= 0 && back.marginMinutes! < 1);
  assert.equal(back.departureUtc, "2026-12-31T23:44:00.000Z");
  await assert.rejects(planPassage(grid, { ...request, departure: { utc: "2026-12-31T23:37:01Z" } }), { code: "invalid-time" });
});

test("forecast requires actual data and reports the last usable hour", async () => {
  const grid = await passage, input = await fixture();
  await assert.rejects(planPassage(grid, { ...input, departure, batch: undefined }), { code: "missing-forecast" });
  for (const f of input.batch) f.waves.period.delete(now + 4 * hour);
  await assert.rejects(planPassage(grid, { ...input, arrival: { utc: "2027-01-01T02:01Z" } }),
    { code: "beyond-forecast", horizonUtc: "2027-01-01T02:00:00.000Z" });
  await assert.rejects(planPassage(grid, { ...input, departure: { utc: "2027-01-01T01:50Z" } }), { code: "beyond-forecast" });
});

test("forecast searches minute departures across UTC midnight and finds the latest feasible minute", async () => {
  const grid = await passage, input = await fixture();
  const window = { earliest: departure, latest: { utc: "2027-01-01T00:01Z" } };
  const back = await planPassage(grid, { ...input, arrival, window });
  assert.equal(back.weatherUsed, true);
  assert.equal(back.departureUtc, "2026-12-31T23:44:00.000Z");
  assert.ok(back.marginMinutes! >= 0 && back.marginMinutes! < 1);
  await assert.rejects(planPassage(grid, { ...input, departure: { utc: "2026-12-31T23:45Z" }, arrival }), { code: "no-passage" });
  for (const f of input.batch) f.wind.values.set(now, 60);
  const forward = await planPassage(grid, { ...input, window, windLimit: 10 });
  assert.equal(forward.departureUtc, "2027-01-01T00:00:00.000Z");
});

test("fallback compares sailing speed through water, uses separate motor speed and replays the supplied polar", async () => {
  const grid = await passage, input = await fixture();
  const drive = { kind: "fallback" as const, motorKn: 6, minSailingKn: 4, polar };
  for (const [minSailingKn, motor] of [[4, false], [4.1, true]] as const) {
    const out = await planPassage(grid, { ...input, departure, propulsion: { ...drive, minSailingKn } });
    assert.ok(out.weatherUsed);
    assert.equal(out.polarSource, "provided");
    assert.equal(out.route.motorHours > 0, motor);
    assert.ok(Math.abs(out.route.miles / (out.route.arrival - out.route.departure) - (motor ? 6 : 4)) < 1e-6);
    const replay = replayRoute(out.route, out.plan.replay, { label: "unchanged" });
    assert.ok(replay.status === "met");
    assert.equal(replay.arrival, out.route.arrival);
  }
  for (const f of input.batch) f.wind.values = readings(19);
  const missing = await planPassage(grid, { ...input, departure, propulsion: drive });
  assert.ok(missing.weatherUsed && missing.route.motorHours > 0);
  await assert.rejects(planPassage(grid, { ...input, departure, propulsion: { ...drive, motorKn: NaN } }), { code: "invalid-model" });
  await assert.rejects(planPassage(grid, { ...input, departure, propulsion: { ...drive, polar: { ...polar, winds: [4, 4] } } }), { code: "invalid-model" });
});

test("arrival-only search works without a window and interrupting a search never returns a stale plan", async () => {
  const grid = await passage, input = await fixture();
  const back = await planPassage(grid, { ...input, arrival });
  assert.equal(back.departureUtc, "2026-12-31T23:44:00.000Z");
  await assert.rejects(planPassage(grid, { ...input, arrival, currents: true }), { code: "missing-forecast" });
  await assert.rejects(planPassage(grid, { ...input, arrival: { utc: "2027-01-08T00:00Z" } }), { code: "beyond-forecast" });
  await assert.rejects(planPassage(grid, { ...input, arrival, signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("interior missing wind is a gap and cannot trigger motoring", async () => {
  const grid = await passage, input = await fixture();
  for (const f of input.batch) f.wind.values.delete(now + hour);
  await assert.rejects(planPassage(grid, { ...input, departure,
    propulsion: { kind: "fallback", motorKn: 5, minSailingKn: 3, polar } }), { code: "forecast-gap" });
});
