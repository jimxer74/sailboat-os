import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { parseHTML } from "linkedom";
import { forecastView } from "../src/forecast-view.ts";
import { cacheAge, forecastKey, hour, parseForecast, rowsAt, sources } from "../src/ionian-forecast.ts";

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
