import { candidateGustSources, hour, type Forecast } from "../../ionian-forecast";
import { samplingPoints } from "../../voyage-weather";
import { position, type Route } from "../../voyage-planner";
import { mvp006aLimits } from "./limits";
import type { ComparisonContext, ForecastSnapshot, PointFix, ReplayWeather } from "./types";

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

// Project only supported fields. Neither replay entrypoint needs a snapshot copy.
function copyBatch(batch: Forecast[]) {
  function series(s: Forecast["wind"]) {
    return { latitude: s.latitude, longitude: s.longitude, values: new Map(s.values),
      direction: s.direction && new Map(s.direction), period: s.period && new Map(s.period) };
  }
  return batch.map(cell => ({ retrieved: cell.retrieved, wind: series(cell.wind), waves: series(cell.waves),
    gust: { ...cell.gust!, values: new Map(cell.gust!.values) } }));
}

export function cloneBatch(batch: Forecast[]): Forecast[] {
  validateBatch(batch, batch?.[0]?.retrieved, undefined, { ops: 0 });
  return copyBatch(batch);
}

export function cloneSnapshot(snapshot: ForecastSnapshot): ForecastSnapshot {
  validateSnapshot(snapshot, { ops: 0 });
  const { snapshotId, revisionId, revisionSeq, retrievedUtcMs, midnightUtcMs, validity, provenance, units,
    frames, routeFingerprint, remainingRouteFrom, fix, departureHours, replayWeather, gustBatch } = snapshot;
  return { snapshotId, revisionId, revisionSeq, retrievedUtcMs, midnightUtcMs, routeFingerprint,
    remainingRouteFrom, departureHours, validity: { ...validity }, provenance: { ...provenance },
    units: { ...units }, frames: { ...frames }, fix: { ...fix }, replayWeather: { ...replayWeather },
    gustBatch: copyBatch(gustBatch) };
}

function point(p: { latitude: number; longitude: number }) {
  if (!p || !finiteNumber(p.latitude) || !finiteNumber(p.longitude) ||
      Math.abs(p.latitude) > 90 || Math.abs(p.longitude) > 180) reject("Invalid fixture coordinates");
  return [p.latitude, p.longitude];
}

export function fingerprintRoute(route: Route, binding: Pick<ComparisonContext, "locate" | "replay">): string {
  if (!route || !Array.isArray(route.legs) || !route.legs.length || route.legs.length > mvp006aLimits.maxLegs ||
      ![route.departure, route.arrival, route.miles, route.manoeuvres].every(finiteNumber) ||
      route.departure < 0 || route.arrival > 48 || route.arrival <= route.departure)
    reject("Invalid bounded route");
  const { replay, locate } = binding;
  const levels = locate?.levels ?? 12;
  if (!replay?.trip || typeof locate !== "function" || !Number.isInteger(levels) ||
      levels < 2 || levels > mvp006aLimits.maxLocateLevels || levels % 2 ||
      (replay.grid && (replay.grid.levels !== levels || typeof replay.grid.position !== "function")) ||
      replay.currents !== undefined || typeof replay.manoeuvres !== "boolean")
    reject("Unsupported replay context");
  const { trip, model, comfort } = replay;
  const assumptions = [trip.earliest, trip.latest, trip.speed, trip.arriveBy, trip.windLimit, trip.waveLimit];
  if (comfort) assumptions.push(comfort.height, comfort.steepness, comfort.seconds, comfort.opposing);
  if (!assumptions.every(finiteNumber) || [model?.motorKn, model?.minSailingKn].some(v => v !== undefined && !finiteNumber(v)))
    reject("Invalid replay assumptions");
  const rules = trip.rules;
  if (rules !== undefined && (!rules || !safeEpoch(rules.midnight) || rules.midnight % (24 * hour) ||
      !finiteNumber(rules.referenceHeight) || rules.referenceHeight < 0 ||
      (rules.minWavePeriodS !== undefined && (!finiteNumber(rules.minWavePeriodS) || rules.minWavePeriodS <= 0)) ||
      [rules.noNightSailing, rules.noNightArrival].some(v => v !== undefined && typeof v !== "boolean")))
    reject("Invalid replay rules");
  const restrictions = rules && [rules.midnight, rules.referenceHeight, rules.minWavePeriodS,
    rules.noNightSailing, rules.noNightArrival];
  const polar = model?.polar;
  function vector(values: readonly number[]) {
    if (!Array.isArray(values) || !values.length || values.length > 64) reject("Invalid polar vector");
    for (const v of values) if (!finiteNumber(v)) reject("Invalid polar entry");
    return values;
  }
  const performance = [];
  if (polar) {
    const winds = vector(polar.winds);
    performance.push(winds);
    if (!Array.isArray(polar.rows) || !polar.rows.length || polar.rows.length > 64) reject("Invalid polar rows");
    for (const row of polar.rows) {
      if (!row || !finiteNumber(row.angle) || vector(row.speeds).length !== winds.length) reject("Invalid polar row");
      performance.push([row.angle, ...row.speeds]);
    }
  }
  function coordinates(row: number, lane: number) {
    const actual = point((replay.grid?.position ?? position)(row, lane));
    const sampled = point(locate(row, lane));
    if (actual[0] !== sampled[0] || actual[1] !== sampled[1]) reject("Replay and sampling geometry differ");
    return actual;
  }
  const legs = [];
  let row = 0, lane = 4;
  for (const leg of route.legs) {
    if (!leg?.endPoint || ![leg.start, leg.end, leg.endPoint.row, leg.endPoint.lane].every(finiteNumber) ||
        leg.start < 0 || leg.end > 48 || leg.end < leg.start || leg.endPoint.row < 0 || leg.endPoint.row > levels ||
        leg.endPoint.lane < 0 || leg.endPoint.lane > 8 || !["fixed", "sail", "fallback"].includes(leg.propulsion))
      reject("Invalid route leg");
    const end = leg.endPoint;
    legs.push([leg.start, leg.end, end.row, end.lane, leg.propulsion,
      coordinates((row + end.row) / 2, (lane + end.lane) / 2), coordinates(end.row, end.lane)]);
    row = end.row;
    lane = end.lane;
  }
  return JSON.stringify([route.departure, route.arrival, route.manoeuvres, route.miles, levels,
    coordinates(0, 4), legs, assumptions, replay.manoeuvres, !!replay.grid?.ocean,
    model?.motorKn, model?.minSailingKn, performance, restrictions]);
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

function countSeries(values: Map<number, number | null> | undefined, work: { ops: number }, midnight?: number) {
  if (!(values instanceof Map) || values.size > mvp006aLimits.maxSeriesEntries) return false;
  for (const [time, value] of values) {
    work.ops++;
    if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
    if (!safeEpoch(time) || time % hour || (midnight !== undefined && (time < midnight || time >= midnight + 48 * hour))) return false;
    if (value !== null && (!finiteNumber(value) || value < 0)) return false;
  }
  return true;
}

// The parent perturbation copies cell and gust records with object spread.
function onlyKeys(record: object, allowed: string[]) {
  for (const key in record) if (!allowed.includes(key)) reject("Unsupported fixture field");
}

export function validateSnapshot(snapshot: ForecastSnapshot, work: { ops: number }) {
  if (!snapshot || typeof snapshot !== "object") reject("Forecast snapshot is missing");
  work.ops += 16;
  if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
  if (typeof snapshot.snapshotId !== "string" || snapshot.snapshotId.length > 128 || !snapshot.snapshotId.trim() ||
      typeof snapshot.revisionId !== "string" || snapshot.revisionId.length > 128 || !snapshot.revisionId.trim() ||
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
    if (snapshot.provenance.modelIssueTime > snapshot.retrievedUtcMs) reject("Model issue after retrieval");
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
  if (typeof snapshot.routeFingerprint !== "string" || !snapshot.routeFingerprint || snapshot.routeFingerprint.length > 150000)
    reject("Route fingerprint is missing");
  if (!validWeather(snapshot.replayWeather)) reject("Synthetic replay weather is invalid");
  onlyKeys(snapshot.validity, ["startUtcMs", "endUtcMs"]);
  onlyKeys(snapshot.provenance, ["source", "replayWeather", "gustFixture", "modelIssueTime", "nativeResolution", "retrievalIsNotIssueTime"]);
  onlyKeys(snapshot.units, ["wind", "gust", "hs", "arrival", "coverage"]);
  onlyKeys(snapshot.frames, ["time", "geometry"]);
  onlyKeys(snapshot.fix, ["latitude", "longitude", "utcMs"]);
  onlyKeys(snapshot.replayWeather, ["windBeforeKn", "windAfterKn", "waveBeforeM", "waveAfterM", "changeAtHours",
    "gapAtHours", "windFromDeg", "waveFromDeg", "periodS"]);
  validateBatch(snapshot.gustBatch, snapshot.retrievedUtcMs, snapshot.midnightUtcMs, work);
}

function validateBatch(batch: Forecast[], retrieved: number, midnight: number | undefined, work: { ops: number }) {
  if (!Array.isArray(batch) || batch.length < 2 || batch.length > mvp006aLimits.maxBatchCells || !safeEpoch(retrieved))
    reject("Invalid bounded gust batch");
  for (const cell of batch) {
    if (!cell?.gust || cell.retrieved !== retrieved || cell.current !== undefined || cell.members !== undefined)
      reject("Unsupported forecast cell or collections");
    const g = cell.gust;
    onlyKeys(cell, ["wind", "waves", "retrieved", "gust", "current", "members"]);
    onlyKeys(g, ["latitude", "longitude", "values", "quality", "interval", "unit", "retrieved", "source",
      "modelIssueTime", "nativeResolution", "runId"]);
    if (g.retrieved !== retrieved || g.nativeResolution !== "unknown" || g.modelIssueTime !== "unknown" ||
        g.unit !== "kn" || g.interval !== "preceding-hour-maximum" || typeof g.source !== "string" ||
        !g.source || g.source.length > 16384 || (g.runId !== undefined && (typeof g.runId !== "string" || g.runId.length > 16384)))
      reject("Invalid gust metadata");
    for (const series of [cell.wind, cell.waves, g]) {
      point(series);
      if (!countSeries(series.values, work, midnight)) reject("Invalid series or timestamp");
    }
    for (const values of [cell.wind.direction, cell.wind.period, cell.waves.direction, cell.waves.period])
      if (values !== undefined && !countSeries(values, work, midnight)) reject("Invalid optional series");
    work.ops += g.values.size;
    if (work.ops > mvp006aLimits.maxComparisonOps) reject("Comparison validation budget exceeded");
    let known = 0;
    for (const value of g.values.values()) if (value !== null) known++;
    if (g.quality !== (!known ? "unknown" : known === g.values.size ? "known" : "partial"))
      reject("Inconsistent gust quality");
  }
}

export function verifySource(snapshot: ForecastSnapshot, locate: ComparisonContext["locate"]) {
  const points = samplingPoints(locate);
  const expected = candidateGustSources(points, 2).wind;
  if (snapshot.gustBatch.length !== points.length) reject("Unexpected fixture cell count");
  for (const [i, cell] of snapshot.gustBatch.entries()) {
    if (cell.gust!.source !== expected) reject("Unexpected fixture source");
    for (const series of [cell.wind, cell.waves, cell.gust!])
      if (series.latitude !== points[i].latitude || series.longitude !== points[i].longitude)
        reject("Unexpected fixture cell coordinates");
  }
}

export function sameFix(a: PointFix, b: PointFix) {
  return a.latitude === b.latitude && a.longitude === b.longitude && a.utcMs === b.utcMs;
}
