import { hour, type Forecast } from "../../ionian-forecast";
import type { Route } from "../../voyage-planner";
import { buildTwoDayFixture, fixtureMidnightUtcMs, fixtureRetrievedUtcMs } from "../mvp-003b/fixture";
import { cloneBatch, fingerprintRoute } from "./snapshot";
import type { ComparisonContext, ForecastSnapshot, MaterialThresholds, PointFix, ReplayWeather, SyntheticLimits } from "./types";

export const fixtureMidnightUtc = fixtureMidnightUtcMs;
export const originalRetrievedUtcMs = fixtureRetrievedUtcMs;

export const originalReplayWeather: ReplayWeather = {
  windBeforeKn: 14, windAfterKn: 16, waveBeforeM: 1.25, waveAfterM: 1.5,
  changeAtHours: 9, gapAtHours: 10.5, windFromDeg: 270, waveFromDeg: 270, periodS: 5,
};

export const fixtureLimits: SyntheticLimits = {
  sustainedWindKn: 20, gustKn: 40, hsM: 2, arrivalH: 12, requireIntervalCoverage: false,
};

export const fixtureThresholds: MaterialThresholds = {
  sustainedWindKn: 1, gustKn: 1, hsM: 0.2, arrivalH: 0.25, coverageIntervals: 1,
};

function withRetrieved(batch: Forecast[], retrieved: number): Forecast[] {
  return cloneBatch(batch).map(forecast => ({
    ...forecast, retrieved,
    gust: forecast.gust ? { ...forecast.gust, retrieved } : undefined,
  }));
}

function mapGusts(batch: Forecast[], map: (value: number | null, time: number, cell: number) => number | null,
    quality?: Forecast["gust"] extends infer G ? G extends { quality: infer Q } ? Q : never : never): Forecast[] {
  return cloneBatch(batch).map((forecast, cell) => {
    if (!forecast.gust) return forecast;
    const values = new Map<number, number | null>();
    let known = 0, missing = 0;
    for (const [time, value] of forecast.gust.values) {
      const next = map(value, time, cell);
      values.set(time, next);
      if (next == null) missing++;
      else known++;
    }
    const nextQuality = quality ?? (known === 0 ? "unknown" : missing ? "partial" : "known");
    return { ...forecast, gust: { ...forecast.gust, values, quality: nextQuality } };
  });
}

export function makeSnapshot(args: {
  snapshotId: string;
  revisionId: string;
  revisionSeq: number;
  retrievedUtcMs: number;
  route: Route;
  binding: Pick<ComparisonContext, "replay" | "locate">;
  fix: PointFix;
  pointsBatch: Forecast[];
  replayWeather?: ReplayWeather;
  gustBatch?: Forecast[];
  modelIssueTime?: "unknown" | number;
}): ForecastSnapshot {
  const retrieved = args.retrievedUtcMs;
  return {
    snapshotId: args.snapshotId,
    revisionId: args.revisionId,
    revisionSeq: args.revisionSeq,
    retrievedUtcMs: retrieved,
    midnightUtcMs: fixtureMidnightUtcMs,
    validity: { startUtcMs: fixtureMidnightUtcMs, endUtcMs: fixtureMidnightUtcMs + 48 * hour },
    provenance: {
      source: "synthetic-fixture",
      replayWeather: "synthetic-replay-field",
      gustFixture: "synthetic-parsed-gust-fixture",
      modelIssueTime: args.modelIssueTime ?? "unknown",
      nativeResolution: "unknown",
      retrievalIsNotIssueTime: true,
    },
    units: { wind: "kn", gust: "kn", hs: "m", arrival: "h", coverage: "intervals" },
    frames: { time: "utc-hours-from-midnight", geometry: "corridor-row-lane" },
    routeFingerprint: fingerprintRoute(args.route, args.binding),
    remainingRouteFrom: "caller-confirmed-fix",
    fix: { ...args.fix },
    departureHours: args.route.departure,
    replayWeather: { ...(args.replayWeather ?? originalReplayWeather) },
    gustBatch: withRetrieved(args.gustBatch ?? args.pointsBatch, retrieved),
  };
}

export function buildFixtureSnapshots(route: Route, fix: PointFix, points: { latitude: number; longitude: number }[],
    binding: Pick<ComparisonContext, "replay" | "locate">) {
  const built = buildTwoDayFixture(points);
  const original = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-1", revisionSeq: 2,
    retrievedUtcMs: originalRetrievedUtcMs, route, binding, fix, pointsBatch: built.forecasts,
  });
  const worsened = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-2", revisionSeq: 3,
    retrievedUtcMs: originalRetrievedUtcMs + hour, route, binding, fix, pointsBatch: built.forecasts,
    replayWeather: { ...originalReplayWeather, windBeforeKn: 24, windAfterKn: 26 },
  });
  const coverageLost = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-3", revisionSeq: 4,
    retrievedUtcMs: originalRetrievedUtcMs + 2 * hour, route, binding, fix, pointsBatch: built.forecasts,
    gustBatch: mapGusts(built.forecasts, () => null, "unknown"),
  });
  const nonmaterial = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-2b", revisionSeq: 3,
    retrievedUtcMs: originalRetrievedUtcMs + hour, route, binding, fix, pointsBatch: built.forecasts,
    replayWeather: { ...originalReplayWeather, windBeforeKn: 14.2, windAfterKn: 16.2 },
  });
  const duplicate = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-1", revisionSeq: 2,
    retrievedUtcMs: originalRetrievedUtcMs, route, binding, fix, pointsBatch: built.forecasts,
  });
  const older = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-0", revisionSeq: 1,
    retrievedUtcMs: originalRetrievedUtcMs - hour, route, binding, fix, pointsBatch: built.forecasts,
  });
  const movedFix = { ...fix, latitude: fix.latitude + 0.01 };
  const moved = makeSnapshot({
    snapshotId: "syn-wx-a", revisionId: "rev-2-moved", revisionSeq: 3,
    retrievedUtcMs: originalRetrievedUtcMs + hour, route, binding, fix: movedFix, pointsBatch: built.forecasts,
  });
  return { built, original, worsened, coverageLost, nonmaterial, duplicate, older, moved, movedFix };
}

export function addGust(batch: Forecast[], addedKn: number) {
  return mapGusts(batch, value => value == null ? null : value + addedKn);
}
