import { explainStage } from "../src/voyage-recommendation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { forecastSources, hour, type Point } from "../src/ionian-forecast.ts";
import { prepareStage, routeStage } from "../src/voyage-rolling.ts";

const now = Date.UTC(2026, 11, 14);
const start = { latitude: 27.7, longitude: -16.7 };
const destination = { latitude: 17, longitude: -25 };
const voyage = { destination, via: [], clearance: 0, planningKn: 5, stageHours: 88 };
const fix = { position: start, fixMs: now, passed: 0 };
const controls = { propulsion: { kind: "fixed" as const, motorKn: 5 }, windLimit: 25, waveLimit: 2 };

function forecast(points: Point[], retrieved: number, stormRow = -1, count = 120, height = 4) {
  const sources = forecastSources(points, true, 5);
  const time = Array.from({ length: count }, (_, i) => (retrieved + i * hour) / 1000);
  const values = (v: number) => time.map(() => v);
  const cells = points.map((p, location_id) => ({ ...p, location_id, utc_offset_seconds: 0 }));
  return JSON.stringify({ retrieved, windSource: sources.wind, waveSource: sources.waves,
    wind: cells.map(p => ({ ...p, hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°" },
      hourly: { time, wind_speed_10m: values(12), wind_direction_10m: values(240) } })),
    waves: cells.map(p => ({ ...p, hourly_units: { time: "unixtime", wave_height: "m", wave_direction: "°", wave_period: "s" },
      hourly: { time, wave_height: values(p.location_id === stormRow / 2 * 3 + 1 ? height : .6),
        wave_direction: values(215), wave_period: values(7) } })) });
}

test("a weather front at an arc junction allows an offset crossing, then a fresh fix completes the passage", async () => {
  const stage = await prepareStage(voyage, fix);
  const { grid, points } = stage;
  assert.ok(grid.ocean && points.length <= 93);
  const row = grid.sections[2].first;
  assert.ok(!grid.gates.includes(row));
  const raw = forecast(points, now, row);
  const out = await routeStage(stage, raw, controls, now);
  assert.equal(out.status, "partial");
  const advice = explainStage(out, "crew", now);
  assert.ok(advice.status === "recommended");
  assert.match(advice.headline, /stage arrival/);
  assert.match(advice.warnings.join(" "), /remaining passage are unknown/);
  assert.equal(advice.reviewByUtc, out.reviewByUtc);
  assert.equal(explainStage(out, "crew", now + 6 * hour).status, "refresh");
  assert.equal(out.reviewByUtc, new Date(now + 6 * hour).toISOString());
  assert.equal(out.remainder?.weather, "unknown");
  assert.deepEqual(out.remainder?.preview.at(-1), destination);
  assert.ok(out.options.some(o => o.preferred));
  for (const o of out.options) {
    assert.notEqual(o.route.path[row], 4);
    assert.ok(o.route.peakWave <= controls.waveLimit);
    assert.deepEqual(o.positions.at(-1), out.remainder!.preview[0]);
    o.positions.slice(1).forEach((p, i) => assert.ok(!grid.blocked(o.positions[i], p)));
  }

  const later = now + 84 * hour;
  const position = { latitude: 22, longitude: -21 };
  const next = await prepareStage(out.progress, { position, fixMs: later, passed: 0 });
  await assert.rejects(routeStage(next, raw, controls, later), /source/);
  const arrived = await routeStage(next, forecast(next.points, later), controls, later);
  assert.equal(arrived.status, "complete");
  assert.equal(arrived.remainder, undefined);
  assert.deepEqual(arrived.options[0].positions[0], position);
  assert.deepEqual(arrived.options[0].positions.at(-1), destination);
});

test("replanning retains unpassed waypoints and rejects invalid fixes, expired or short batches", async () => {
  const via = [{ latitude: 26.5, longitude: -17.8 }, { latitude: 20, longitude: -23 }];
  const stage = await prepareStage({ ...voyage, via }, fix);
  assert.equal(stage.grid.stops.length, 1);
  assert.ok(stage.grid.gates.includes(stage.grid.stops[0]));
  assert.ok(stage.remainder?.preview.some(p => p.latitude === 20));
  await assert.rejects(prepareStage(stage.progress, fix), RangeError);
  await assert.rejects(prepareStage(stage.progress, { ...fix, passed: 3, fixMs: now + hour }), RangeError);
  const next = await prepareStage(stage.progress, { position: via[0], fixMs: now + 20 * hour, passed: 1 });
  await assert.rejects(prepareStage(next.progress, { ...fix, fixMs: now + 21 * hour }), RangeError);
  await assert.rejects(routeStage(stage, forecast(stage.points, now - 6 * hour), controls, now), { code: "missing-forecast" });
  await assert.rejects(routeStage(stage, forecast(stage.points, now), controls, now + hour), { code: "invalid-time" });
  await assert.rejects(routeStage(stage, forecast(stage.points, now, -1, 24), controls, now), { code: "beyond-forecast" });
});

test("the crew can accept a longer stage to avoid a band of steep seas", async () => {
  const stage = await prepareStage(voyage, fix);
  const raw = forecast(stage.points, now, stage.grid.sections[2].first, 120, 1.8);
  const result = await routeStage(stage, raw, { ...controls, extraMinutes: 120,
    comfort: { height: 1, steepness: 2, seconds: 4, opposing: .5 } }, now);
  const fastest = result.options[0].route;
  const preferred = result.options.find(o => o.preferred)!.route;
  assert.ok(preferred.arrival > fastest.arrival && preferred.arrival <= fastest.arrival + 2);
  assert.ok(preferred.stretch.longest < fastest.stretch.longest);
});

test("a stage ending at a required waypoint leaves it pending until confirmed", async () => {
  const via = [{ latitude: 26.7, longitude: start.longitude }];
  const stage = await prepareStage({ ...voyage, via, stageHours: 12 }, fix);
  assert.deepEqual(stage.grid.route.at(-1)?.position, via[0]);
  assert.equal(stage.progress.passed, 0);
  assert.deepEqual(stage.remainder?.preview[0], via[0]);
});

test("rolling stages separate missing wind members, breaches and completed arrival ranges", async () => {
  const stage = await prepareStage({ ...voyage, stageHours: 6 }, fix);
  const raw = JSON.parse(forecast(stage.points, now, -1, 24));
  raw.ensembleSource = forecastSources(stage.points, true, 5).ensemble;
  raw.ensemble = raw.wind.map((cell: typeof raw.wind[number]) => {
    const member = structuredClone(cell);
    for (let id = 1; id < 40; id++) {
      const suffix = "_member" + String(id).padStart(2, "0");
      for (const field of ["wind_speed_10m", "wind_direction_10m"]) {
        member.hourly_units[field + suffix] = member.hourly_units[field];
        member.hourly[field + suffix] = member.hourly.time.map(() =>
          field === "wind_direction_10m" ? 240 : id === 39 ? null : id === 38 ? 27 : 12);
      }
    }
    return member;
  });
  const result = await routeStage(stage, JSON.stringify(raw), controls, now);
  const preferred = result.options.find(o => o.preferred)!;
  const { stress, ensemble } = preferred.uncertainty;
  assert.equal(stress.met, 6);
  assert.ok(ensemble);
  assert.deepEqual([ensemble.met, ensemble.failed, ensemble.unknown], [38, 1, 1]);
  assert.equal(ensemble.failures["Wind limit"], 1);
  assert.equal(ensemble.arrivalUtc?.median, preferred.stageArrivalUtc);
  assert.equal(ensemble.issues[0].segment, 1);
  assert.equal(ensemble.issues[0].segmentStartUtc, result.departureUtc);
  assert.equal(ensemble.issues[1].reason, "gap");
  assert.equal(ensemble.completed.length, 38);
  assert.ok(!result.options.some(o => o.robustAlternative));
});

test("a stronger wind scenario can reveal a more robust offshore alternative", async () => {
  const stage = await prepareStage(voyage, fix);
  const raw = JSON.parse(forecast(stage.points, now));
  const index = stage.grid.sections[2].first / 2 * 3 + 1;
  raw.wind[index].hourly.wind_speed_10m.fill(23);
  const result = await routeStage(stage, JSON.stringify(raw), { ...controls, extraMinutes: 120 }, now);
  const primary = result.options.find(o => o.preferred)!;
  assert.equal(primary.uncertainty.ensemble, undefined);
  assert.equal(primary.uncertainty.stress.failed, 1);
  const alternative = result.options.find(o => o.robustAlternative)!;
  assert.ok(alternative);
  assert.equal(alternative.uncertainty.stress.met, 6);
  assert.ok(alternative.route.arrival <= result.options[0].route.arrival + 2);
  assert.ok(!alternative.preferred);
  const strict = await routeStage(stage, JSON.stringify(raw), controls, now);
  assert.ok(!strict.options.some(o => o.robustAlternative));
});
