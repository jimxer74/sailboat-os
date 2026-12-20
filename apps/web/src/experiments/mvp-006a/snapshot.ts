import { hour, type Forecast } from "../../ionian-forecast";
import type { Route } from "../../voyage-planner";
import { mvp006aLimits } from "./limits";
import type { ForecastSnapshot, PointFix, ReplayWeather } from "./types";

const maxEpoch = 8640000000000000;

export function reject(message: string): never {
  throw new RangeError(message);
}

export function safeEpoch(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maxEpoch;
}

export function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function cloneBatch(batch: Forecast[]): Forecast[] {
  return batch.map(forecast => ({
    retrieved: forecast.retrieved,
    wind: { ...forecast.wind, values: new Map(forecast.wind.values),
      direction: forecast.wind.direction ? new Map(forecast.wind.direction) : undefined },
    waves: { ...forecast.waves, values: new Map(forecast.waves.values),
      direction: forecast.waves.direction ? new Map(forecast.waves.direction) : undefined,
      period: forecast.waves.period ? new Map(forecast.waves.period) : undefined },
    current: forecast.current ? { ...forecast.current, values: new Map(forecast.current.values),
      direction: forecast.current.direction ? new Map(forecast.current.direction) : undefined } : undefined,
    members: forecast.members?.map(member => ({ ...member, values: new Map(member.values),
      direction: member.direction ? new Map(member.direction) : undefined })),
    gust: forecast.gust ? { ...forecast.gust, values: new Map(forecast.gust.values) } : undefined,
  }));
}

export function cloneSnapshot(snapshot: ForecastSnapshot): ForecastSnapshot {
  return {
    ...snapshot,
    validity: { ...snapshot.validity },
    provenance: { ...snapshot.provenance },
    units: { ...snapshot.units },
    frames: { ...snapshot.frames },
    fix: { ...snapshot.fix },
    replayWeather: { ...snapshot.replayWeather },
    gustBatch: cloneBatch(snapshot.gustBatch),
  };
}

export function fingerprintRoute(route: Route): string {
  if (!route || !Array.isArray(route.legs)) reject("Route geometry is invalid");
  return JSON.stringify({
    departure: route.departure,
    arrival: route.arrival,
    manoeuvres: route.manoeuvres,
    miles: route.miles,
    legs: route.legs.map(leg => [leg.start, leg.end, leg.endPoint?.row, leg.endPoint?.lane, leg.propulsion]),
  });
}

export function fingerprintFix(fix: PointFix): string {
  return JSON.stringify([fix.latitude, fix.longitude, fix.utcMs]);
}

export function fieldFromWeather(weather: ReplayWeather) {
  return (_row: number, _lane: number, time: number) => {
    if (weather.gapAtHours != null && time >= weather.gapAtHours) return null;
    const after = time >= weather.changeAtHours;
    return Object.freeze({
      wind: after ? weather.windAfterKn : weather.windBeforeKn,
      windFrom: weather.windFromDeg,
      wave: after ? weather.waveAfterM : weather.waveBeforeM,
      waveFrom: weather.waveFromDeg,
      period: weather.periodS,
    });
  };
}

function validWeather(weather: ReplayWeather | undefined) {
  return !!weather && finiteNumber(weather.windBeforeKn) && weather.windBeforeKn >= 0 &&
    finiteNumber(weather.windAfterKn) && weather.windAfterKn >= 0 &&
    finiteNumber(weather.waveBeforeM) && weather.waveBeforeM >= 0 &&
    finiteNumber(weather.waveAfterM) && weather.waveAfterM >= 0 &&
    finiteNumber(weather.changeAtHours) && weather.changeAtHours >= 0 &&
    weather.changeAtHours <= mvp006aLimits.maxHorizonHours &&
    (weather.gapAtHours == null || (finiteNumber(weather.gapAtHours) && weather.gapAtHours >= 0 &&
      weather.gapAtHours <= mvp006aLimits.maxHorizonHours)) &&
    finiteNumber(weather.windFromDeg) && finiteNumber(weather.waveFromDeg) &&
    finiteNumber(weather.periodS) && weather.periodS >= 0;
}

function countSeries(values: Map<number, number | null> | undefined, work: { ops: number }) {
  if (!(values instanceof Map) || values.size > mvp006aLimits.maxSeriesEntries) return false;
  for (const [time, value] of values) {
    work.ops++;
    if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
    if (!safeEpoch(time) || time % hour) return false;
    if (value !== null && (!finiteNumber(value) || value < 0)) return false;
  }
  return true;
}

export function validateSnapshot(snapshot: ForecastSnapshot, work: { ops: number }) {
  if (!snapshot || typeof snapshot !== "object") reject("Forecast snapshot is missing");
  work.ops += 16;
  if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
  if (typeof snapshot.snapshotId !== "string" || !snapshot.snapshotId ||
      typeof snapshot.revisionId !== "string" || !snapshot.revisionId ||
      !Number.isSafeInteger(snapshot.revisionSeq) || snapshot.revisionSeq < 1)
    reject("Snapshot identity or revision is invalid");
  if (!safeEpoch(snapshot.retrievedUtcMs) || !safeEpoch(snapshot.midnightUtcMs) ||
      snapshot.midnightUtcMs % (24 * hour))
    reject("Snapshot retrieval timestamp or UTC midnight epoch is invalid");
  if (!snapshot.validity || !safeEpoch(snapshot.validity.startUtcMs) || !safeEpoch(snapshot.validity.endUtcMs) ||
      snapshot.validity.endUtcMs <= snapshot.validity.startUtcMs)
    reject("Snapshot validity window is invalid");
  if (snapshot.validity.startUtcMs !== snapshot.midnightUtcMs ||
      snapshot.validity.endUtcMs !== snapshot.midnightUtcMs + mvp006aLimits.maxHorizonHours * hour)
    reject("Snapshot validity window must match the 48-hour fixture horizon");
  if (!snapshot.provenance || snapshot.provenance.source !== "synthetic-fixture" ||
      snapshot.provenance.replayWeather !== "synthetic-replay-field" ||
      snapshot.provenance.gustFixture !== "synthetic-parsed-gust-fixture" ||
      snapshot.provenance.nativeResolution !== "unknown" ||
      snapshot.provenance.retrievalIsNotIssueTime !== true)
    reject("Snapshot provenance is invalid");
  if (snapshot.provenance.modelIssueTime !== "unknown") {
    if (!safeEpoch(snapshot.provenance.modelIssueTime))
      reject("Model issue time is invalid");
    if (snapshot.provenance.modelIssueTime === snapshot.retrievedUtcMs)
      reject("Retrieval time must not be equated with model issue time");
  }
  if (!snapshot.units || snapshot.units.wind !== "kn" || snapshot.units.gust !== "kn" ||
      snapshot.units.hs !== "m" || snapshot.units.arrival !== "h" || snapshot.units.coverage !== "intervals")
    reject("Snapshot units are incompatible");
  if (!snapshot.frames || snapshot.frames.time !== "utc-hours-from-midnight" ||
      snapshot.frames.geometry !== "corridor-row-lane")
    reject("Snapshot frames are incompatible");
  if (snapshot.remainingRouteFrom !== "caller-confirmed-fix")
    reject("Comparison must start from a caller-confirmed fixture fix");
  if (!snapshot.fix || !finiteNumber(snapshot.fix.latitude) || !finiteNumber(snapshot.fix.longitude) ||
      Math.abs(snapshot.fix.latitude) > 90 || Math.abs(snapshot.fix.longitude) > 180 ||
      !safeEpoch(snapshot.fix.utcMs))
    reject("Caller-confirmed fixture fix is invalid");
  if (!finiteNumber(snapshot.departureHours) || snapshot.departureHours < 0 ||
      snapshot.departureHours > mvp006aLimits.maxHorizonHours)
    reject("Snapshot departure is outside the 48-hour fixture horizon");
  if (typeof snapshot.routeFingerprint !== "string" || !snapshot.routeFingerprint)
    reject("Route fingerprint is missing");
  if (!validWeather(snapshot.replayWeather)) reject("Synthetic replay weather is invalid");
  if (!Array.isArray(snapshot.gustBatch) || snapshot.gustBatch.length < 2 ||
      snapshot.gustBatch.length > mvp006aLimits.maxBatchCells)
    reject("Gust batch exceeds the bounded cell budget");
  const retrieved = snapshot.gustBatch[0]?.retrieved;
  if (retrieved !== snapshot.retrievedUtcMs) reject("Gust batch retrieval must match the snapshot retrieval timestamp");
  for (const forecast of snapshot.gustBatch) {
    work.ops++;
    if (!forecast || forecast.retrieved !== retrieved || !countSeries(forecast.wind?.values, work) ||
        !countSeries(forecast.waves?.values, work) || !forecast.gust || !countSeries(forecast.gust.values, work))
      reject("Gust batch cell structure, timestamps or series are invalid");
  }
}

export function sameFix(a: PointFix, b: PointFix) {
  return a.latitude === b.latitude && a.longitude === b.longitude && a.utcMs === b.utcMs;
}
