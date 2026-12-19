import assert from "node:assert/strict";
import { test } from "node:test";
import { hour, type Forecast, type GustQuality } from "../src/ionian-forecast.ts";
import { assessRouteGustExposure } from "../src/voyage-gust-exposure.ts";
import { position, type Route } from "../src/voyage-planner.ts";

const midnight = Date.UTC(2026, 11, 14);
const retrieved = midnight - 2 * hour;

function series(point: { latitude: number; longitude: number }, hours: number, value: number | null) {
  const values = new Map<number, number | null>();
  for (let i = 0; i <= hours; i++) values.set(midnight + i * hour, value);
  return { latitude: point.latitude, longitude: point.longitude, values };
}

function forecastAt(row: number, lane: number, gust: number | null, quality: GustQuality = gust == null ? "unknown" : "known", hours = 48): Forecast {
  const point = position(row, lane);
  const wind = series(point, hours, 10);
  const waves = series(point, hours, 0.5);
  return {
    retrieved, wind, waves,
    gust: {
      ...point, values: series(point, hours, gust).values, quality, interval: "preceding-hour-maximum",
      unit: "kn", retrieved, source: "fixture", modelIssueTime: "unknown", nativeResolution: "unknown",
    },
  };
}

function demoBatch(gust: number | null = 18, quality?: GustQuality, hours = 48) {
  const batch: Forecast[] = [];
  for (let row = 0; row <= 12; row += 2) for (const lane of [1, 4, 7])
    batch.push(forecastAt(row, lane, gust, quality, hours));
  return batch;
}

function route(legs: { start: number; end: number; row: number; lane?: number }[]): Route {
  return {
    stretch: { longest: 0, total: 0, end: 0 },
    legs: legs.map(leg => ({
      start: leg.start, end: leg.end, wave: 0.5, wind: 10, course: 0, heading: 0, finalHeading: 0,
      waterSpeed: 5, speed: 5, motorHours: 0, endPoint: { row: leg.row, lane: leg.lane ?? 4 },
      endsUnderSail: false, propulsion: "fixed" as const,
    })),
    manoeuvres: 0, motorHours: 0, headwind: 0, sailingHeadwind: 0,
    departure: legs[0]?.start ?? 0, arrival: legs.at(-1)?.end ?? 0, miles: 10, dose: 1, turns: 0,
    peakWind: 10, peakWave: 0.5, path: [4],
  };
}

test("exact UTC interval boundaries use preceding-hour ends and skip zero-duration legs", () => {
  const batch = demoBatch(24);
  const hourLeg = assessRouteGustExposure(route([{ start: 10, end: 11, row: 1 }]), batch, midnight);
  assert.equal(hourLeg.status, "known");
  assert.equal(hourLeg.peakKn, 24);
  assert.equal(hourLeg.required, hourLeg.covered);
  assert.ok(hourLeg.required >= 1);
  assert.equal(hourLeg.interval, "preceding-hour-maximum");

  const startsOnHour = assessRouteGustExposure(route([{ start: 11, end: 12, row: 1 }]), batch, midnight);
  assert.equal(startsOnHour.required, hourLeg.required);

  const zero = assessRouteGustExposure(route([{ start: 11, end: 11, row: 1 }, { start: 11, end: 12, row: 2 }]), batch, midnight);
  assert.equal(zero.status, "known");
  assert.equal(zero.peakKn, 24);

  const partialHour = assessRouteGustExposure(route([{ start: 10.25, end: 10.75, row: 1 }]), batch, midnight);
  assert.equal(partialHour.peakKn, 24);
  assert.ok(partialHour.required >= 1);
});

test("multiple cells, missing values, invalid gusts and midnight rollover stay explicit", () => {
  const multi = assessRouteGustExposure(route([{ start: 8, end: 10, row: 2, lane: 7 }]), demoBatch(20), midnight);
  assert.ok(multi.required >= 1);
  assert.equal(multi.peakKn, 20);

  const missing = demoBatch(18);
  for (const cell of missing) cell.gust!.values.set(midnight + 9 * hour, null);
  const gap = assessRouteGustExposure(route([{ start: 8, end: 10, row: 1 }]), missing, midnight);
  assert.equal(gap.status, "partial");
  assert.ok(gap.covered < gap.required);
  assert.equal(gap.peakKn, 18);

  const unknown = assessRouteGustExposure(route([{ start: 8, end: 10, row: 1 }]), demoBatch(null, "unknown"), midnight);
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.peakKn, undefined);

  const invalid = assessRouteGustExposure(route([{ start: 8, end: 10, row: 1 }]), demoBatch(-1, "invalid"), midnight);
  assert.equal(invalid.status, "invalid");
  assert.equal(invalid.peakKn, undefined);

  const rollover = assessRouteGustExposure(route([{ start: 23.5, end: 24.5, row: 1 }]), demoBatch(27), midnight);
  assert.equal(rollover.status, "known");
  assert.equal(rollover.peakKn, 27);
  assert.ok(rollover.required >= 2);
});

test("unmapped samples, nonprogress, excessive input and synthetic 2/3/5-day horizons stay bounded", () => {
  const sparse = [forecastAt(0, 4, 16)];
  const unmapped = assessRouteGustExposure(route([{ start: 6, end: 8, row: 12 }]), sparse, midnight);
  assert.equal(unmapped.spatial, "partial");
  assert.ok(unmapped.unmapped > 0);
  assert.notEqual(unmapped.status, "known");
  assert.match(unmapped.note, /incomplete/);

  const backwards = assessRouteGustExposure(route([{ start: 8, end: 7, row: 1 }]), demoBatch(), midnight);
  assert.equal(backwards.status, "invalid");

  const stalled = route([{ start: 8, end: 9, row: 1 }, { start: 8.5, end: 10, row: 2 }]);
  assert.equal(assessRouteGustExposure(stalled, demoBatch(), midnight).status, "invalid");

  const tooMany = route(Array.from({ length: 241 }, (_, i) => ({ start: 6 + i * 0.01, end: 6.01 + i * 0.01, row: 1 })));
  assert.equal(assessRouteGustExposure(tooMany, demoBatch(), midnight).status, "invalid");

  for (const days of [2, 3, 5] as const) {
    const hours = days * 24;
    const long = assessRouteGustExposure(route([{ start: 6, end: 6 + days * 8, row: 1 }]), demoBatch(19, "known", hours), midnight);
    assert.equal(long.status, "known");
    assert.equal(long.peakKn, 19);
    assert.equal(long.nativeResolution, "unknown");
    assert.equal(long.modelIssueTime, "unknown");
  }
  const beyond = assessRouteGustExposure(route([{ start: 6, end: 6 + 5 * 24 + 1, row: 1 }]), demoBatch(19, "known", 144), midnight);
  assert.equal(beyond.status, "invalid");
});
