import assert from "node:assert/strict";
import { test } from "node:test";
import { hour, type Forecast, type GustQuality } from "../src/ionian-forecast.ts";
import { assessRouteGustExposure, gustProcessingLimits } from "../src/voyage-gust-exposure.ts";
import { nearestGustSeries, nearestWindCell, nearestWindForecast } from "../src/voyage-weather.ts";
import { position, type Route } from "../src/voyage-planner.ts";

const midnight = Date.UTC(2026, 11, 14);
const retrieved = midnight - 2 * hour;

function series(point: { latitude: number; longitude: number }, hours: number, value: number | null | ((i: number) => number | null)) {
  const values = new Map<number, number | null>();
  for (let i = 0; i < hours; i++) values.set(midnight + (i + 1) * hour, typeof value === "function" ? value(i) : value);
  return { latitude: point.latitude, longitude: point.longitude, values };
}

function forecastAt(row: number, lane: number, gust: number | null | ((i: number) => number | null), quality?: GustQuality, hours = 48): Forecast {
  const point = position(row, lane);
  const wind = series(point, hours, 10);
  const waves = series(point, hours, 0.5);
  const resolved = quality ?? (gust == null ? "unknown" : "known");
  return {
    retrieved, wind, waves,
    gust: {
      ...point, values: series(point, hours, gust).values, quality: resolved, interval: "preceding-hour-maximum",
      unit: "kn", retrieved, source: "synthetic-fixture", modelIssueTime: "unknown", nativeResolution: "unknown",
    },
  };
}

function demoBatch(gust: number | null | ((row: number, lane: number, i: number) => number | null) = 18, quality?: GustQuality, hours = 48) {
  const batch: Forecast[] = [];
  for (let row = 0; row <= 12; row += 2) for (const lane of [1, 4, 7])
    batch.push(forecastAt(row, lane, typeof gust === "function" ? i => gust(row, lane, i) : gust, quality, hours));
  return batch;
}

/** Provider-shaped timestamps: midnight + i hours, first slot Day 1 00:00Z, last slot Day N 23:00Z. */
function providerSeries(point: { latitude: number; longitude: number }, hours: number, value: number | null | ((i: number) => number | null)) {
  const values = new Map<number, number | null>();
  for (let i = 0; i < hours; i++) values.set(midnight + i * hour, typeof value === "function" ? value(i) : value);
  return { latitude: point.latitude, longitude: point.longitude, values };
}

function providerForecastAt(row: number, lane: number, gust: number | null | ((i: number) => number | null), hours: number, quality?: GustQuality): Forecast {
  const point = position(row, lane);
  const resolved = quality ?? (gust == null ? "unknown" : "known");
  return {
    retrieved, wind: providerSeries(point, hours, 10), waves: providerSeries(point, hours, 0.5),
    gust: {
      ...point, values: providerSeries(point, hours, gust).values, quality: resolved, interval: "preceding-hour-maximum",
      unit: "kn", retrieved, source: "synthetic-provider-shaped-fixture", modelIssueTime: "unknown", nativeResolution: "unknown",
    },
  };
}

function providerBatch(gust: number | ((row: number, lane: number, i: number) => number | null) = 18, hours = 48) {
  const batch: Forecast[] = [];
  for (let row = 0; row <= 12; row += 2) for (const lane of [1, 4, 7])
    batch.push(providerForecastAt(row, lane, typeof gust === "function" ? i => gust(row, lane, i) : gust, hours));
  return batch;
}

function route(legs: { start: number; end: number; row: number; lane?: number }[], departure = legs[0]?.start ?? 0): Route {
  return {
    stretch: { longest: 0, total: 0, end: 0 },
    legs: legs.map(leg => ({
      start: leg.start, end: leg.end, wave: 0.5, wind: 10, course: 0, heading: 0, finalHeading: 0,
      waterSpeed: 5, speed: 5, motorHours: 0, endPoint: { row: leg.row, lane: leg.lane ?? 4 },
      endsUnderSail: false, propulsion: "fixed" as const,
    })),
    manoeuvres: 0, motorHours: 0, headwind: 0, sailingHeadwind: 0,
    departure, arrival: legs.at(-1)?.end ?? 0, miles: 10, dose: 1, turns: 0,
    peakWind: 10, peakWave: 0.5, path: [4],
  };
}

test("exact UTC interval boundaries use preceding-hour ends and skip zero-duration legs", () => {
  const batch = demoBatch((_row, _lane, i) => 20 + i);
  const hourLeg = assessRouteGustExposure(route([{ start: 10, end: 11, row: 1 }]), batch, midnight);
  assert.equal(hourLeg.status, "partial");
  assert.equal(hourLeg.spatial, "sampled");
  assert.equal(hourLeg.peakKn, 30);
  assert.equal(Math.max(...hourLeg.hours!.map(h => h.kn)), hourLeg.peakKn);
  assert.ok(hourLeg.hours!.every(h => h.end % 3600000 === 0));
  assert.equal(hourLeg.required, hourLeg.covered);
  assert.equal(hourLeg.required, 1);
  assert.equal(hourLeg.unprovenLegs, 1);
  assert.match(hourLeg.note, /between samples is unknown/);

  const startsOnHour = assessRouteGustExposure(route([{ start: 11, end: 12, row: 1 }]), batch, midnight);
  assert.equal(startsOnHour.required, 1);
  assert.equal(startsOnHour.peakKn, 31);

  const zero = assessRouteGustExposure(route([{ start: 11, end: 11, row: 1 }, { start: 11, end: 12, row: 2 }]), batch, midnight);
  assert.equal(zero.unprovenLegs, 1);
  assert.equal(zero.peakKn, 31);

  const partialHour = assessRouteGustExposure(route([{ start: 10.25, end: 10.75, row: 1 }]), batch, midnight);
  assert.equal(partialHour.required, 1);
  assert.equal(partialHour.peakKn, 30);
});

test("all three samples mapped still leaves intersample coverage unproven", () => {
  const batch = demoBatch((row, lane, i) => 10 + row + lane + i);
  const exposure = assessRouteGustExposure(route([{ start: 8, end: 10, row: 2, lane: 7 }]), batch, midnight);
  assert.equal(exposure.spatial, "sampled");
  assert.equal(exposure.status, "partial");
  assert.equal(exposure.unprovenLegs, 1);
  assert.equal(exposure.required, 4);
  assert.equal(exposure.covered, 4);
  assert.equal(exposure.peakKn, 28);
  assert.match(exposure.note, /Sampled-cell\/time-envelope maximum only/);
});

test("multiple cells, missing values, invalid gusts and midnight rollover stay explicit", () => {
  const multi = assessRouteGustExposure(route([{ start: 8, end: 10, row: 2, lane: 7 }]), demoBatch(20), midnight);
  assert.equal(multi.required, 4);
  assert.equal(multi.covered, 4);
  assert.equal(multi.peakKn, 20);
  assert.equal(multi.status, "partial");

  const missing = demoBatch(18, "partial");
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

  const rollover = assessRouteGustExposure(route([{ start: 23.5, end: 24.5, row: 1 }]), demoBatch((_r, _l, i) => 20 + i, "known", 48), midnight);
  assert.equal(rollover.status, "partial");
  assert.equal(rollover.required, 2);
  assert.equal(rollover.peakKn, 44);
});

test("alternative +1h sidecar fixtures keep the previous synthetic 2/3/5-day interval ends", () => {
  for (const days of [2, 3, 5] as const) {
    const hours = days * 24;
    const last = hours;
    const batch = demoBatch((_r, _l, i) => i === hours - 1 ? 25 : 19, "known", hours);
    const nearEnd = assessRouteGustExposure(route([{ start: last - 1, end: last, row: 1 }]), batch, midnight);
    assert.equal(nearEnd.status, "partial");
    assert.equal(nearEnd.peakKn, 25);
    assert.equal(nearEnd.required, 1);
  }
});

test("provider-shaped 48/72/120-slot horizons use midnight timestamps and leave the final calendar hour unknown", () => {
  for (const days of [2, 3, 5] as const) {
    const slots = days * 24;
    const lastSupportedStart = slots - 2;
    const lastSupportedEnd = slots - 1;
    const batch = providerBatch((row, lane, i) => {
      if (i === 0) return 55;
      if (i === slots - 1) return 20 + row + lane;
      return 12 + i;
    }, slots);
    assert.equal(batch[0].gust!.values.has(midnight), true);
    assert.equal(batch[0].gust!.values.has(midnight + (slots - 1) * hour), true);
    assert.equal(batch[0].gust!.values.has(midnight + slots * hour), false);

    const firstHour = assessRouteGustExposure(route([{ start: 0, end: 1, row: 1 }]), batch, midnight);
    assert.equal(firstHour.required, 1);
    assert.equal(firstHour.covered, 1);
    assert.equal(firstHour.peakKn, 13);
    assert.notEqual(firstHour.peakKn, 55);

    const lastSupported = assessRouteGustExposure(route([{ start: lastSupportedStart, end: lastSupportedEnd, row: 1 }]), batch, midnight);
    assert.equal(lastSupported.status, "partial");
    assert.equal(lastSupported.required, 1);
    assert.equal(lastSupported.covered, 1);
    assert.equal(lastSupported.peakKn, 24);

    const unsupported = assessRouteGustExposure(route([{ start: lastSupportedEnd, end: lastSupportedEnd + 1, row: 1 }]), batch, midnight);
    assert.equal(unsupported.status, "unknown");
    assert.equal(unsupported.covered, 0);
    assert.equal(unsupported.required, 1);
    assert.equal(unsupported.peakKn, undefined);

    const straddle = assessRouteGustExposure(route([{ start: lastSupportedStart + 0.5, end: lastSupportedEnd + 0.5, row: 1 }]), batch, midnight);
    assert.equal(straddle.status, "partial");
    assert.equal(straddle.covered, 1);
    assert.equal(straddle.required, 2);
    assert.equal(straddle.peakKn, 24);

    const trailing = providerBatch((_r, _l, i) => i === slots - 1 ? null : 18, slots);
    for (const cell of trailing) cell.gust!.quality = "partial";
    const trailingLast = assessRouteGustExposure(route([{ start: lastSupportedStart, end: lastSupportedEnd, row: 1 }]), trailing, midnight);
    assert.equal(trailingLast.status, "unknown");
    assert.equal(trailingLast.peakKn, undefined);
    assert.equal(trailing[0].wind.values.get(midnight + lastSupportedEnd * hour), 10);

    const gapped = providerBatch((_r, _l, i) => i === 10 ? null : 18, slots);
    for (const cell of gapped) cell.gust!.quality = "partial";
    const gap = assessRouteGustExposure(route([{ start: 9, end: 11, row: 1 }]), gapped, midnight);
    assert.equal(gap.status, "partial");
    assert.ok(gap.covered < gap.required);
    assert.equal(gap.peakKn, 18);

    const distinct = providerBatch((row, lane, i) => 10 + row + lane + i, slots);
    const multi = assessRouteGustExposure(route([{ start: 8, end: 10, row: 2, lane: 7 }]), distinct, midnight);
    assert.equal(multi.required, 4);
    assert.equal(multi.covered, 4);
    assert.equal(multi.peakKn, 29);
    assert.equal(multi.status, "partial");
    assert.ok(multi.work.nearestComparisons > 0);
    assert.ok(multi.work.remapReuses > 0);
    assert.ok(multi.work.gustLookups > 0);
  }
});

test("unmapped samples, nonprogress, excessive input and synthetic 2/3/5-day horizons stay bounded", () => {
  const sparse = [forecastAt(0, 4, 16)];
  const unmapped = assessRouteGustExposure(route([{ start: 6, end: 8, row: 12 }]), sparse, midnight);
  assert.equal(unmapped.spatial, "partial");
  assert.ok(unmapped.unmapped > 0);
  assert.equal(unmapped.status, "partial");
  assert.match(unmapped.note, /between samples is unknown/);

  const backwards = assessRouteGustExposure(route([{ start: 8, end: 7, row: 1 }]), demoBatch(), midnight);
  assert.equal(backwards.status, "invalid");

  const stalled = route([{ start: 8, end: 9, row: 1 }, { start: 8.5, end: 10, row: 2 }]);
  assert.equal(assessRouteGustExposure(stalled, demoBatch(), midnight).status, "invalid");

  const gapped = route([{ start: 8, end: 9, row: 1 }, { start: 9.5, end: 10, row: 2 }]);
  assert.equal(assessRouteGustExposure(gapped, demoBatch(), midnight).status, "invalid");

  const mismatch = route([{ start: 8, end: 9, row: 1 }], 7);
  assert.equal(assessRouteGustExposure(mismatch, demoBatch(), midnight).status, "invalid");

  const tooMany = route(Array.from({ length: 241 }, (_, i) => ({ start: 6 + i * 0.01, end: 6.01 + i * 0.01, row: 1 })));
  assert.equal(assessRouteGustExposure(tooMany, demoBatch(), midnight).status, "invalid");

  const badGeometry = route([{ start: 6, end: 8, row: 1 }]);
  badGeometry.legs[0].endPoint.row = Number.NaN;
  assert.equal(assessRouteGustExposure(badGeometry, demoBatch(), midnight).status, "invalid");
  assert.equal(assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), demoBatch(), midnight,
    () => ({ latitude: Number.NaN, longitude: 20.33 })).status, "invalid");
  assert.equal(assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), demoBatch(), midnight,
    () => ({ latitude: 91, longitude: 20.33 })).status, "invalid");

  const oversized = Array.from({ length: 121 }, () => forecastAt(0, 4, 16));
  assert.equal(assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), oversized, midnight).status, "invalid");

  assert.equal(assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), demoBatch(), midnight + 1).status, "invalid");
  assert.equal(assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), demoBatch(), Number.MAX_SAFE_INTEGER).status, "invalid");

  for (const days of [2, 3, 5] as const) {
    const hours = days * 24;
    const last = hours;
    const batch = demoBatch((_r, _l, i) => i === hours - 1 ? 25 : 19, "known", hours);
    const nearEnd = assessRouteGustExposure(route([{ start: last - 1, end: last, row: 1 }]), batch, midnight);
    assert.equal(nearEnd.status, "partial");
    assert.equal(nearEnd.peakKn, 25);
    assert.equal(nearEnd.required, 1);
    const beyond = assessRouteGustExposure(route([{ start: last, end: last + 1, row: 1 }]), batch, midnight);
    if (days < 5) {
      assert.equal(beyond.status, "unknown");
      assert.equal(beyond.peakKn, undefined);
    } else {
      assert.equal(beyond.status, "invalid");
    }
    assert.equal(nearEnd.nativeResolution, "unknown");
    assert.equal(nearEnd.modelIssueTime, "unknown");
  }
  const overflow = assessRouteGustExposure(route([{ start: 6, end: 6 + 5 * 24 + 1, row: 1 }]), demoBatch(19, "known", 120), midnight);
  assert.equal(overflow.status, "invalid");
});

test("processing instrumentation bounds reused identity work and rejects malformed or oversized input before iteration", () => {
  const batch = demoBatch((row, lane, i) => 10 + row + lane + i);
  const exposure = assessRouteGustExposure(route([{ start: 8, end: 10, row: 2, lane: 7 }]), batch, midnight);
  assert.equal(exposure.required, 4);
  assert.ok(exposure.work.nearestComparisons > 0);
  assert.ok(exposure.work.nearestComparisons <= gustProcessingLimits.maxNearestComparisons);
  assert.ok(exposure.work.identityFinds > 0);
  assert.ok(exposure.work.identityFinds <= gustProcessingLimits.maxIdentityFinds);
  assert.equal(exposure.work.remapReuses > 0, true);
  assert.equal(exposure.work.gustLookups, exposure.required);
  assert.ok(exposure.work.visits > 0);
  assert.ok(exposure.work.visits <= gustProcessingLimits.maxVisits);
  assert.equal(nearestWindForecast(batch, position(2, 7))?.wind, nearestWindCell(batch, position(2, 7)));
  assert.equal(nearestGustSeries(batch, position(2, 7)), nearestWindForecast(batch, position(2, 7))?.gust);

  const oversized = Array.from({ length: 121 }, () => forecastAt(0, 4, 16));
  const rejected = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), oversized, midnight);
  assert.equal(rejected.status, "invalid");
  assert.equal(rejected.work.nearestComparisons, 0);
  assert.equal(rejected.work.visits, 0);

  const badCoords = demoBatch();
  badCoords[0].wind.latitude = 91;
  const coords = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), badCoords, midnight);
  assert.equal(coords.status, "invalid");
  assert.equal(coords.work.nearestComparisons, 0);

  const badArrival = route([{ start: 6, end: 8, row: 1 }]);
  badArrival.arrival = 9;
  assert.equal(assessRouteGustExposure(badArrival, demoBatch(), midnight).status, "invalid");

  const badGust = demoBatch();
  badGust[0].gust!.values.set(midnight + 1.5 * hour, 12);
  const gust = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), badGust, midnight);
  assert.equal(gust.status, "invalid");
  assert.equal(gust.work.visits, 0);

  const longLegs = Array.from({ length: 31 }, (_, i) => ({
    start: i * 3 + 0.25, end: i * 3 + 3.25, row: i % 2 ? 2 : 12, lane: i % 2 ? 7 : 1,
  }));
  const supported = assessRouteGustExposure(route(longLegs, 0.25), demoBatch(18, "known", 120), midnight);
  assert.equal(supported.status, "partial");
  assert.ok(supported.peakKn !== undefined);
  assert.ok(supported.work.visits > 360);
  assert.ok(supported.work.visits <= gustProcessingLimits.maxVisits);
  assert.equal(supported.work.visits, supported.work.visitAttempts);
  assert.ok(supported.work.validationChecks > 0);
  assert.equal(supported.work.nearestComparisons > 0, true);
  assert.equal(gustProcessingLimits.maxVisits, 960);
  assert.equal("sequentialVisitWorstCase" in gustProcessingLimits, false);
  assert.equal(gustProcessingLimits.maxComparisons, 172800);
  assert.ok(supported.work.seriesEntryChecks > 0);
  assert.ok(supported.work.seriesEntryChecks <= gustProcessingLimits.maxSeriesEntryChecks);

  const malformedLast = route([{ start: 6, end: 8, row: 1 }]);
  (malformedLast.legs as unknown as unknown[])[0] = null;
  assert.equal(assessRouteGustExposure(malformedLast, demoBatch(), midnight).status, "invalid");
  const missingEnd = route([{ start: 6, end: 7, row: 1 }, { start: 7, end: 8, row: 2 }]);
  delete (missingEnd.legs[1] as { endPoint?: unknown }).endPoint;
  assert.equal(assessRouteGustExposure(missingEnd, demoBatch(), midnight).status, "invalid");
  const arrayLike = route([{ start: 6, end: 8, row: 1 }]);
  (arrayLike as { legs: unknown }).legs = { length: 1, 0: arrayLike.legs[0] };
  assert.equal(assessRouteGustExposure(arrayLike, demoBatch(), midnight).status, "invalid");
  assert.equal(assessRouteGustExposure(arrayLike, demoBatch(), midnight).work.nearestComparisons, 0);

  const matching = demoBatch(18);
  const sampledOwner = nearestWindForecast(matching, position(0, 4));
  const sampledIndex = matching.findIndex(cell => cell === sampledOwner);
  assert.ok(sampledIndex >= 0);
  const positive = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), matching, midnight);
  assert.equal(positive.status, "partial");
  assert.equal(positive.peakKn, 18);
  assert.ok(positive.sampledCells.includes(sampledIndex));

  const mismatched = demoBatch(18);
  mismatched[sampledIndex].gust!.latitude = mismatched[sampledIndex].wind.latitude + 0.2;
  mismatched[sampledIndex].gust!.values.set(midnight + 7 * hour, 99);
  const mismatch = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), mismatched, midnight);
  assert.equal(mismatch.status, "invalid");
  assert.equal(mismatch.peakKn, undefined);
  assert.ok(mismatch.sampledCells.includes(sampledIndex));
  assert.equal(mismatched[sampledIndex].wind.values.get(midnight + 7 * hour), 10);
  assert.equal(mismatched[sampledIndex].waves.values.get(midnight + 7 * hour), 0.5);

  const origin = position(0, 4);
  const nearbyPoint = { latitude: origin.latitude + 0.00004, longitude: origin.longitude };
  assert.equal(origin.latitude.toFixed(4), nearbyPoint.latitude.toFixed(4));
  assert.notEqual(origin.latitude, nearbyPoint.latitude);
  const cellA = forecastAt(0, 4, 22);
  const cellB = forecastAt(0, 4, 44);
  cellB.wind = { ...cellB.wind, ...nearbyPoint };
  cellB.waves = { ...cellB.waves, ...nearbyPoint };
  cellB.gust = { ...cellB.gust!, ...nearbyPoint };
  const nearby = [cellA, cellB];
  const locateNearby = Object.assign((row: number) => row < 0.5 ? origin : nearbyPoint, { levels: 12 });
  const distinct = assessRouteGustExposure(route([{ start: 8, end: 10, row: 1 }]), nearby, midnight, locateNearby);
  assert.deepEqual(distinct.sampledCells, [0, 1]);
  assert.equal(distinct.status, "partial");
  assert.equal(distinct.peakKn, 44);
  assert.ok(distinct.required >= 2);
  const locateTie = Object.assign(() => ({
    latitude: (origin.latitude + nearbyPoint.latitude) / 2, longitude: origin.longitude,
  }), { levels: 12 });
  const tied = assessRouteGustExposure(route([{ start: 8, end: 9, row: 1 }]), nearby, midnight, locateTie);
  assert.deepEqual(tied.sampledCells, [1]);
  assert.equal(tied.peakKn, 44);

  const lateHorizon = route([{ start: 6, end: 8, row: 1 }, { start: 8, end: 5 * 24 + 1, row: 2 }]);
  const horizon = assessRouteGustExposure(lateHorizon, demoBatch(), midnight);
  assert.equal(horizon.status, "invalid");
  assert.equal(horizon.work.nearestComparisons, 0);
  assert.equal(horizon.work.identityFinds, 0);
  assert.equal(horizon.work.visits, 0);

  const retrievalMismatch = demoBatch();
  retrievalMismatch[0].gust!.retrieved = retrieved + hour;
  const retrieval = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), retrievalMismatch, midnight);
  assert.equal(retrieval.status, "invalid");
  assert.equal(retrieval.work.nearestComparisons, 0);

  const inconsistent = demoBatch(18, "known");
  inconsistent[0].gust!.values.set(midnight + 7 * hour, null);
  assert.equal(assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), inconsistent, midnight).status, "invalid");

  const dense = Array.from({ length: 21 }, () => forecastAt(0, 4, 16));
  const counted = assessRouteGustExposure(route([{ start: 6, end: 8, row: 1 }]), dense, midnight);
  assert.equal(counted.work.nearestComparisons, 3 * dense.length);
  assert.ok(counted.work.identityFinds > 0);
  assert.ok(counted.work.identityFinds <= 3 * dense.length);

  const boundaryLegs = Array.from({ length: 213 }, (_, i) => ({
    start: 0.25 + i * 0.5, end: 0.75 + i * 0.5, row: i % 2 ? 2 : 12, lane: i % 2 ? 7 : 1,
  }));
  const exact = assessRouteGustExposure(route([...boundaryLegs, { start: 106.75, end: 107, row: 1 }], 0.25), demoBatch(18, "known", 120), midnight);
  assert.equal(exact.status, "partial");
  assert.equal(exact.work.visits, 960);
  assert.equal(exact.work.visitAttempts, 960);
  const overflowVisit = assessRouteGustExposure(route([...boundaryLegs, { start: 106.75, end: 107.1, row: 1 }], 0.25), demoBatch(18, "known", 120), midnight);
  assert.equal(overflowVisit.status, "invalid");
  assert.match(overflowVisit.note, /Interval visits exceed/);
  assert.equal(overflowVisit.work.visits, 960);
  assert.equal(overflowVisit.work.visitAttempts, 961);
  assert.ok(overflowVisit.work.validationChecks > 0);
  assert.ok(overflowVisit.work.nearestComparisons > 0);
});
