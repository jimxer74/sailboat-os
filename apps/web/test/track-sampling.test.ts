import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { parseHTML } from "linkedom";
import { forecastView } from "../src/forecast-view.ts";
import { cacheAge, forecastSources, hour, parseBatch } from "../src/ionian-forecast.ts";
import { sampleTrack, stations, tracks, trackRows } from "../src/track-sampling.ts";
import { defaults } from "../src/voyage-scenarios.ts";
import { sampleCoverage } from "../src/voyage-coverage.ts";
import { departureWindows, departureTable } from "../src/voyage-departures.ts";

const midnight = Date.UTC(2026, 11, 13);
const urls = forecastSources(stations);
function fixture() {
  function batch(field: string, unit: string) {
    return stations.map((point, index) => ({
      ...point, location_id: index || undefined, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", [field]: unit },
      hourly: { time: Array.from({ length: 48 }, (_, h) => (midnight + h * hour) / 1000),
        [field]: Array.from({ length: 48 }, (_, h) => field === "wave_height" ? index / 2 : h) },
    }));
  }
  return { retrieved: midnight + 8 * hour, windSource: urls.wind, waveSource: urls.waves,
    wind: batch("wind_speed_10m", "kn"), waves: batch("wave_height", "m").reverse() };
}

test("stations follow cumulative distance through unequal legs with shared endpoints", () => {
  const line = sampleTrack([0, 0.1, 0.8].map(latitude => ({ latitude, longitude: 20 })));
  assert.deepEqual(line.map(p => p.latitude), [0, 0.2, 0.4, 0.6, 0.8]);
  line.forEach((point, i) => assert.ok(Math.abs(point.nm - i * 12) < 1e-9));
  assert.throws(() => sampleTrack([stations[0], stations[0]]));
  assert.equal(stations.length, 8);
  for (const track of tracks) {
    assert.deepEqual(track.samples.map(({ latitude, longitude }) => ({ latitude, longitude })), track.ids.map(i => stations[i]));
  }
});

test("location IDs align unordered responses and reject missing, duplicate and foreign points", () => {
  const raw = fixture();
  const batch = parseBatch(raw, stations);
  assert.equal(batch[5].waves.values.get(midnight), 2.5);
  assert.throws(() => parseBatch({ ...raw, wind: raw.wind.slice(1) }, stations));
  assert.throws(() => parseBatch({ ...raw, waveSource: "other" }, stations));
  raw.wind[2].location_id = 1;
  assert.throws(() => parseBatch(raw, stations));
});

test("next UTC departure, nearest hour, gaps and expiry stay explicit", () => {
  const raw = fixture();
  const batch = parseBatch(raw, stations);
  const rows = trackRows(tracks[0], batch, defaults, raw.retrieved);
  assert.equal(rows[0].eta, midnight + 30 * hour);
  assert.equal(rows[1].wind, 33);
  assert.equal(rows[1].windOver, true);
  assert.equal(rows[1].waves, 0.5);
  assert.equal(rows[3].wavesOver, false);
  assert.deepEqual(sampleCoverage(rows), { complete: 5, total: 5, wind: 41, waves: 2 });
  batch[1].wind.values.delete(rows[1].valid);
  const partial = trackRows(tracks[0], batch, defaults, raw.retrieved);
  assert.equal(partial[1].wind, null);
  assert.deepEqual(sampleCoverage(partial), { complete: 4, total: 5, wind: null, waves: 2 });
  assert.deepEqual(sampleCoverage([]), { complete: 0, total: 0, wind: null, waves: null });
  assert.deepEqual(trackRows(tracks[0], batch, defaults, raw.retrieved + cacheAge), []);
  const late = trackRows(tracks[1], batch, { ...defaults, departure: 900, speedKn: 4 }, raw.retrieved);
  assert.equal(late[4].valid, midnight + 32 * hour);
});

test("track refresh, offline reload and input changes leave the one-point cache independent", async () => {
  const { document } = parseHTML("<html></html>");
  const raw = fixture();
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  let calls = 0;
  const plan = { ...defaults };
  const view = () => forecastView(document, storage, async url => {
    calls++;
    return Response.json(url === urls.wind ? raw.wind : raw.waves);
  }, () => raw.retrieved, () => plan);
  const panel = view();
  panel.querySelector("button")!.click();
  await setImmediate();
  assert.equal(panel.querySelectorAll(".track-samples tbody tr").length, 10);
  const offline = view();
  assert.match(offline.textContent!, /2026-12-14 06:00 UTC/);
  assert.match(offline.textContent!, /5\/5 stations have both variables/);
  assert.match(offline.textContent!, /Wind grid 38.9300° N, 20.6800° E/);
  plan.departure = 900;
  plan.speedKn = 4;
  offline.repaint();
  assert.match(offline.textContent!, /08:00\+1/);
  assert.equal(calls, 2);
  assert.equal(forecastView(document, storage).querySelector("table"), null);
});

test("departure windows are chronological, use one forecast and expose partial coverage", () => {
  const raw = fixture();
  const batch = parseBatch(raw, stations);
  const windows = departureWindows(batch, defaults, raw.retrieved);
  assert.equal(windows.length, 20);
  assert.equal(windows[0].departure, midnight + 8 * hour);
  assert.equal(windows[windows.length - 1].departure, midnight + 31 * hour);
  assert.equal(windows.filter(w => w.selected).length, 2);
  assert.ok(windows.every(w => w.arrival > w.departure));
  const slower = departureWindows(batch, { ...defaults, speedKn: 4 }, raw.retrieved);
  assert.ok(slower.every((w, i) => w.arrival > windows[i].arrival));
  const selected = windows.find(w => w.selected && w.track === "East")!;
  const sample = trackRows(tracks[0], batch, defaults, raw.retrieved)[1];
  batch[1].wind.values.delete(sample.valid);
  const partial = departureWindows(batch, defaults, raw.retrieved).find(w => w.selected && w.track === "East")!;
  assert.equal(partial.arrival, selected.arrival);
  assert.equal(partial.coverage.complete, 4);
  assert.equal(partial.coverage.wind, null);
  assert.match(departureTable(batch, defaults, raw.retrieved), /≥ /);
  assert.deepEqual(departureWindows(batch, defaults, raw.retrieved + cacheAge), []);
});
