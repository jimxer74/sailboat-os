import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { parseHTML } from "linkedom";
import { forecastView } from "../src/forecast-view.ts";
import { batchGustHorizonPolicy, bindExpectedGustBatch, cacheAge, candidateGustHorizonPolicy, candidateGustSources, downloadBatch, downloadCandidateGustBatch, exactCandidateGustSource, forecastDaysFromWindSource, forecastKey, forecastSources, hour, parseBatch, parseFixtureGustBatch, parseForecast, rowsAt, sources } from "../src/ionian-forecast.ts";

const start = Date.UTC(2026, 11, 13, 20);
function response(field: string, unit: string, hours: number[]) {
  return {
    latitude: 39.25, longitude: 20.25, utc_offset_seconds: 0,
    hourly_units: { time: "unixtime", [field]: unit },
    hourly: { time: hours.map(i => (start + i * hour) / 1000), [field]: hours.map(i => i === 4 ? null : i) },
  };
}
function fixture() {
  return {
    retrieved: start, windSource: sources.wind, waveSource: sources.waves,
    wind: response("wind_speed_10m", "kn", [0, 1, 2, 4, 7]),
    waves: response("wave_height", "m", [0, 2, 3, 4, 7]),
  };
}

test("UTC alignment keeps calm readings, gaps and missing values across midnight", () => {
  const forecast = parseForecast(fixture());
  const rows = rowsAt(forecast, start);
  assert.equal(rows.length, 12);
  assert.deepEqual(rows.slice(0, 5).map(r => [r.wind, r.waves]), [[0, 0], [1, null], [2, 2], [null, 3], [null, null]]);
  assert.equal(rowsAt(forecast, start + 1)[0].time, start + hour);
  assert.equal(rowsAt(forecast, start + cacheAge - 1).length, 12);
  assert.deepEqual(rowsAt(forecast, start + cacheAge), []);
  assert.deepEqual(rowsAt(forecast, start - 1), []);
});

test("unknown sources, wrong units, shifted grids, malformed hours and disjoint coverage fail validation", () => {
  const raw = fixture();
  for (const change of [
    { windSource: "other" }, { retrieved: NaN }, { wind: { ...raw.wind, latitude: 50 } },
    { waves: response("wave_height", "ft", [0]) },
    { wind: response("wind_speed_10m", "km/h", [0]) },
    { wind: response("wind_speed_10m", "kn", [0, 0]) },
    { wind: response("wind_speed_10m", "kn", [0, -1]) },
    { waves: response("wave_height", "m", [3]) },
  ]) assert.throws(() => parseForecast({ ...raw, ...change }));
  raw.waves.hourly.wave_height.pop();
  assert.throws(() => parseForecast(raw));
});

test("only explicit refresh contacts both services and failed updates preserve the offline copy", async () => {
  const { document } = parseHTML("<html></html>");
  const data = fixture();
  let raw: string | null = null;
  const storage = {
    getItem: () => raw,
    setItem(key: string, value: string) { assert.equal(key, forecastKey); raw = value; },
  };
  let now = start;
  let requests = 0;
  const panel = forecastView(document, storage, async (url, options) => {
    requests++;
    assert.equal(options?.credentials, "omit");
    if (url === sources.wind) return Response.json(data.wind);
    assert.equal(url, sources.waves);
    return requests > 2 ? new Response("", { status: 503 }) : Response.json(data.waves);
  }, () => now);
  assert.equal(requests, 0);
  const button = panel.querySelector("button")!;
  button.click();
  assert.equal(button.disabled, true);
  await setImmediate();
  assert.equal(requests, 2);
  assert.match(panel.textContent!, /Downloaded and stored/);
  assert.match(panel.textContent!, /12-14 00:00/);
  const previous = raw;
  now += hour;
  button.click();
  await setImmediate();
  assert.equal(raw, previous);
  assert.match(panel.textContent!, /Previous download retained/);
  const offline = () => forecastView(document, storage, async () => assert.fail(), () => now);
  assert.ok(offline().querySelector("table"));
  now = start + cacheAge;
  assert.match(offline().textContent!, /expired/);
  assert.equal(offline().querySelector("table"), null);
  now = start - 1;
  assert.match(offline().textContent!, /future/);
  raw = "{";
  assert.match(offline().textContent!, /Could not read/);
});

const marine = [
  { latitude: 39.27, longitude: 20.33 },
  { latitude: 38, longitude: 19 },
  { latitude: 39, longitude: 7 },
];
const probeStart = Date.UTC(2026, 11, 19);

function directionalCell(point: { latitude: number; longitude: number }, hours: number, gusts?: (number | null)[], extra: Record<string, unknown> = {}) {
  const time = Array.from({ length: hours }, (_, i) => (probeStart + i * hour) / 1000);
  return {
    ...point, utc_offset_seconds: 0, generationtime_ms: 12.3, ...extra,
    hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°", wave_height: "m",
      wave_direction: "°", wave_period: "s", ...(gusts ? { wind_gusts_10m: "kn" } : {}) },
    hourly: { time, wind_speed_10m: time.map(() => 12), wind_direction_10m: time.map(() => 170),
      wave_height: time.map(() => 0.6), wave_direction: time.map(() => 180), wave_period: time.map(() => 6),
      ...(gusts ? { wind_gusts_10m: gusts } : {}) },
  };
}

test("live ICON Global URLs stay sustained-only while the candidate request adds wind_gusts_10m", () => {
  for (const days of [2, 3, 5] as const) {
    const live = forecastSources(marine, true, days);
    const candidate = candidateGustSources(marine, days);
    assert.equal(live.wind.includes("wind_gusts_10m"), false);
    assert.match(live.wind, /hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kn&models=icon_global/);
    assert.match(candidate.wind, /hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&models=icon_global/);
    assert.equal(candidate.waves, live.waves);
    assert.match(candidate.wind, new RegExp(`forecast_days=${days}&`));
    assert.match(candidate.wind, /cell_selection=sea/);
    assert.match(candidate.wind, /timeformat=unixtime/);
  }
  assert.equal(forecastSources([marine[0]]).wind.includes("wind_direction_10m"), false);
});

test("candidate gust fixtures parse independently and never treat generationtime_ms as issue time", async () => {
  const hours = 48;
  const gusts = Array.from({ length: hours }, (_, i) => i === 47 ? 21 : 18);
  const request: typeof fetch = async url => {
    assert.equal(String(url).includes("open-meteo.com"), true);
    if (String(url) === candidateGustSources(marine, 2).wind) {
      return Response.json(marine.map((point, location_id) => ({ ...directionalCell(point, hours, gusts, location_id ? { location_id } : {}),
        latitude: point.latitude, longitude: point.longitude })));
    }
    assert.equal(String(url), candidateGustSources(marine, 2).waves);
    return Response.json(marine.map((point, location_id) => ({ ...directionalCell(point, hours, undefined, location_id ? { location_id } : {}),
      latitude: point.latitude, longitude: point.longitude })));
  };
  const { forecasts } = await downloadCandidateGustBatch(marine, request, () => probeStart, 2);
  const gust = forecasts[1].gust!;
  assert.equal(gust.quality, "known");
  assert.equal(gust.interval, "preceding-hour-maximum");
  assert.equal(gust.unit, "kn");
  assert.equal(gust.values.get(probeStart + 47 * hour), 21);
  assert.equal(gust.retrieved, probeStart);
  assert.equal(gust.modelIssueTime, "unknown");
  assert.equal(gust.nativeResolution, "unknown");
  assert.equal(gust.runId, undefined);
  assert.equal(forecasts[1].wind.values.get(probeStart + 47 * hour), 12);
});

test("missing, partial and malformed gusts leave usable sustained wind and never coerce to zero", () => {
  const hours = 48;
  const live = forecastSources(marine, true, 2);
  const candidate = candidateGustSources(marine, 2);
  const waves = marine.map((point, location_id) => directionalCell(point, hours, undefined, location_id ? { location_id } : {}));
  const baseWind = marine.map((point, location_id) => directionalCell(point, hours, Array.from({ length: hours }, () => 20), location_id ? { location_id } : {}));
  const parse = (wind: unknown, windSource = candidate.wind) => parseFixtureGustBatch({
    retrieved: probeStart, windSource, waveSource: candidate.waves, wind, waves,
  }, marine, 2);

  assert.throws(() => parseBatch({
    retrieved: probeStart, windSource: candidate.wind, waveSource: candidate.waves, wind: baseWind, waves,
  }, marine, true, 2), /Unknown forecast source/);

  const known = parse(baseWind);
  assert.equal(known[0].gust?.quality, "known");

  const missing = parse(marine.map((point, location_id) => directionalCell(point, hours, undefined, location_id ? { location_id } : {})));
  assert.equal(missing[0].gust?.quality, "unknown");
  assert.equal(missing[0].wind.values.get(probeStart), 12);
  assert.equal(missing[0].gust?.values.size, 0);

  const partialGusts = Array.from({ length: hours }, (_, i) => i === 3 ? null : 16);
  const partial = parse(marine.map((point, location_id) => directionalCell(point, hours, partialGusts, location_id ? { location_id } : {})));
  assert.equal(partial[0].gust?.quality, "partial");
  assert.equal(partial[0].gust?.values.get(probeStart + 3 * hour), null);

  const badLength = baseWind.map(cell => ({ ...cell, hourly: { ...cell.hourly, wind_gusts_10m: [1, 2] } }));
  const malformed = parse(badLength);
  assert.equal(malformed[0].gust?.quality, "invalid");
  assert.equal(malformed[0].wind.values.get(probeStart), 12);
  assert.equal(malformed[0].waves.values.get(probeStart), 0.6);

  const negative = baseWind.map(cell => ({ ...cell, hourly: { ...cell.hourly, wind_gusts_10m: cell.hourly.time.map(() => -1) } }));
  assert.equal(parse(negative)[0].gust?.quality, "invalid");
  const wrongUnit = baseWind.map(cell => ({ ...cell, hourly_units: { ...cell.hourly_units, wind_gusts_10m: "km/h" } }));
  assert.equal(parse(wrongUnit)[0].gust?.quality, "invalid");

  const legacy = parseBatch({
    retrieved: probeStart, windSource: live.wind, waveSource: live.waves,
    wind: baseWind, waves,
  }, marine, true, 2);
  assert.equal(legacy[0].gust?.quality, "unknown");
  assert.equal(legacy[0].wind.values.get(probeStart), 12);
});

test("live downloadBatch still requests the sustained-only ICON Global URL", async () => {
  const seen: string[] = [];
  const request: typeof fetch = async url => {
    seen.push(String(url));
    const hours = 48;
    return Response.json(directionalCell(marine[0], hours));
  };
  await downloadBatch([marine[0]], request, () => probeStart, true, false, false, 2);
  assert.deepEqual(seen, [forecastSources([marine[0]], true, 2).wind, forecastSources([marine[0]], true, 2).waves]);
  assert.equal(seen[0].includes("wind_gusts_10m"), false);
});

function providerShapedCell(point: { latitude: number; longitude: number }, slots: number, gusts: (number | null)[], extra: Record<string, unknown> = {}) {
  const time = Array.from({ length: slots }, (_, i) => (probeStart + i * hour) / 1000);
  return {
    ...point, utc_offset_seconds: 0, generationtime_ms: 12.3, ...extra,
    hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°", wave_height: "m",
      wave_direction: "°", wave_period: "s", wind_gusts_10m: "kn" },
    hourly: { time, wind_speed_10m: time.map(() => 12), wind_direction_10m: time.map(() => 170),
      wave_height: time.map(() => 0.6), wave_direction: time.map(() => 180), wave_period: time.map(() => 6),
      wind_gusts_10m: gusts },
  };
}

test("provider-shaped candidate fixtures keep midnight timestamps, independent gusts and fail-closed horizons", async () => {
  for (const days of [2, 3, 5] as const) {
    const slots = days * 24;
    const gusts = Array.from({ length: slots }, (_, i) => i === 0 ? 55 : i === slots - 1 ? 21 : 18);
    const request: typeof fetch = async url => {
      assert.equal(String(url).includes("open-meteo.com"), true);
      if (String(url) === candidateGustSources(marine, days).wind) {
        return Response.json(marine.map((point, location_id) => ({
          ...providerShapedCell(point, slots, gusts, location_id ? { location_id } : {}),
          latitude: point.latitude, longitude: point.longitude,
        })));
      }
      assert.equal(String(url), candidateGustSources(marine, days).waves);
      return Response.json(marine.map((point, location_id) => ({
        ...providerShapedCell(point, slots, gusts, location_id ? { location_id } : {}),
        latitude: point.latitude, longitude: point.longitude,
      })));
    };
    const { forecasts } = await downloadCandidateGustBatch(marine, request, () => probeStart, days);
    const gust = forecasts[0].gust!;
    assert.equal(gust.values.size, slots);
    assert.equal(gust.values.get(probeStart), 55);
    assert.equal(gust.values.get(probeStart + (slots - 1) * hour), 21);
    assert.equal(gust.values.has(probeStart + slots * hour), false);
    assert.equal(forecasts[0].wind.values.get(probeStart), 12);
    assert.equal(forecasts[0].waves.values.get(probeStart + (slots - 1) * hour), 0.6);
    assert.equal(candidateGustHorizonPolicy(candidateGustSources(marine, days).wind).readiness,
      days === 5 ? "research-fixture" : "qualified-candidate");
    assert.equal(forecastDaysFromWindSource(candidateGustSources(marine, days).wind), days);
  }
  assert.equal(forecastDaysFromWindSource(forecastSources(marine, true, 5).wind), 5);
  assert.equal(candidateGustHorizonPolicy(forecastSources(marine, true, 3).wind).readiness, "fail-closed");
  assert.equal(candidateGustHorizonPolicy("https://api.open-meteo.com/v1/forecast?forecast_days=4&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&models=icon_global&timeformat=unixtime").readiness, "fail-closed");
  assert.equal(candidateGustHorizonPolicy(undefined).readiness, "fail-closed");
  const valid = candidateGustSources(marine, 3).wind;
  assert.equal(candidateGustHorizonPolicy(valid.replace("api.open-meteo.com", "example.invalid")).readiness, "fail-closed");
  assert.equal(candidateGustHorizonPolicy(valid.replace("/v1/forecast", "/v1/archive")).readiness, "fail-closed");
  assert.equal(candidateGustHorizonPolicy(valid.replace("models=icon_global", "models=icon_global_extra")).readiness, "fail-closed");
  assert.equal(candidateGustHorizonPolicy(valid.replace("wind_speed_unit=kn", "wind_speed_unit=km/h")).readiness, "fail-closed");
  assert.equal(candidateGustHorizonPolicy(valid + "&forecast_days=5").readiness, "fail-closed");
  assert.equal(forecastDaysFromWindSource(valid + "&forecast_days=2"), undefined);
  assert.equal(batchGustHorizonPolicy([{ gust: { source: valid } }, { gust: { source: candidateGustSources(marine, 5).wind } }]).readiness, "fail-closed");
  assert.equal(batchGustHorizonPolicy([{ gust: { source: valid } }, { gust: { source: valid } }]).readiness, "qualified-candidate");
});

test("converted gust timestamp overflow isolates gusts and keeps usable sustained wind and waves", () => {
  const overflowSeconds = 8640000003600;
  const hours = [0, 1, 2];
  const wind = marine.map((point, location_id) => {
    const cell = directionalCell(point, 48, Array.from({ length: 48 }, () => 18), location_id ? { location_id } : {});
    cell.hourly.time = hours.map(i => (probeStart + i * hour) / 1000);
    cell.hourly.time[2] = overflowSeconds;
    cell.hourly.wind_speed_10m = [12, 12, 12];
    cell.hourly.wind_direction_10m = [170, 170, 170];
    cell.hourly.wind_gusts_10m = [18, 19, 20];
    return cell;
  });
  const waves = marine.map((point, location_id) => {
    const cell = directionalCell(point, 48, undefined, location_id ? { location_id } : {});
    cell.hourly.time = hours.map(i => (probeStart + i * hour) / 1000);
    cell.hourly.time[2] = overflowSeconds;
    cell.hourly.wave_height = [0.6, 0.6, 0.6];
    cell.hourly.wave_direction = [180, 180, 180];
    cell.hourly.wave_period = [6, 6, 6];
    return cell;
  });
  const parsed = parseFixtureGustBatch({
    retrieved: probeStart, windSource: candidateGustSources(marine, 2).wind,
    waveSource: candidateGustSources(marine, 2).waves, wind, waves,
  }, marine, 2);
  assert.equal(parsed[0].gust?.quality, "invalid");
  assert.equal(parsed[0].gust?.values.size, 0);
  assert.equal(parsed[0].wind.values.get(probeStart), 12);
  assert.equal(parsed[0].waves.values.get(probeStart), 0.6);
  assert.equal(parsed[0].wind.values.get(overflowSeconds * 1000), 12);
});

test("fixture gust runtime binding requires the exact expected candidate source, retrieval and quality identity", async () => {
  const days = 2 as const;
  const expected = candidateGustSources(marine, days).wind;
  const gusts = Array.from({ length: 48 }, () => 18);
  const request: typeof fetch = async url => {
    if (String(url) === expected) {
      return Response.json(marine.map((point, location_id) => ({
        ...providerShapedCell(point, 48, gusts, location_id ? { location_id } : {}),
        latitude: point.latitude, longitude: point.longitude,
      })));
    }
    assert.equal(String(url), candidateGustSources(marine, days).waves);
    return Response.json(marine.map((point, location_id) => ({
      ...providerShapedCell(point, 48, gusts, location_id ? { location_id } : {}),
      latitude: point.latitude, longitude: point.longitude,
    })));
  };
  const { forecasts } = await downloadCandidateGustBatch(marine, request, () => probeStart, days);
  const bound = bindExpectedGustBatch(forecasts, expected);
  assert.equal(bound.ok, true);
  assert.equal(bound.readiness, "qualified-candidate");
  assert.equal(bound.days, 2);
  assert.equal(exactCandidateGustSource(expected), true);
  assert.equal(exactCandidateGustSource(expected + "&timezone=UTC"), false);
  assert.equal(exactCandidateGustSource(expected.replace("https://", "https://user@")), false);
  assert.equal(exactCandidateGustSource(expected.replace("api.open-meteo.com", "api.open-meteo.com:444")), false);
  assert.equal(bindExpectedGustBatch(forecasts, expected + "&timezone=UTC").ok, false);
  assert.equal(bindExpectedGustBatch(forecasts, candidateGustSources(marine, 3).wind).ok, false);
  const mixed = forecasts.map((forecast, index) => index ? forecast : { ...forecast, retrieved: forecast.retrieved + hour });
  assert.equal(bindExpectedGustBatch(mixed, expected).ok, false);
  const ordinary = parseForecast(fixture());
  assert.equal(ordinary.gust?.quality, "unknown");
  assert.equal(ordinary.wind.values.get(start), 0);
});
