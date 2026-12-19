import { hour } from "../../ionian-forecast";

// These bounds apply only to the 19 December synthetic fixture.
const fixtureStart = Date.UTC(2026, 11, 19);
const fixtureEnd = fixtureStart + 24 * hour;
const maxSegments = 64;
const maxIntervalVisits = 256;
const maxReadings = 256;
const maxCellIdLength = 64;

function fixtureTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) &&
    value >= fixtureStart && value <= fixtureEnd;
}

function validCellId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxCellIdLength;
}

type Segment = {
  startUtcMs: number;
  endUtcMs: number;
  cellId?: string;
};

type Exposure = {
  status: "complete" | "partial" | "unknown" | "invalid";
  peakKn?: number;
  covered: number;
  required: number;
  unmapped: number;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function intervalKey(cellId: string, endUtcMs: number) {
  return JSON.stringify([cellId, endUtcMs]);
}

function readSidecar(sidecar: unknown) {
  if (!record(sidecar) || sidecar.unit !== "kn" || sidecar.timeBasis !== "UTC" ||
      sidecar.interval !== "preceding-hour-maximum" || sidecar.provenance !== "synthetic-fixture" ||
      !Array.isArray(sidecar.readings) || sidecar.readings.length > maxReadings) return undefined;

  const values = new Map<string, number | null>();
  for (const reading of sidecar.readings) {
    if (!record(reading)) return undefined;
    const { cellId, endUtcMs, gustKn } = reading;
    if (!validCellId(cellId) || !fixtureTimestamp(endUtcMs) ||
        endUtcMs <= fixtureStart || endUtcMs % hour !== 0 ||
        (gustKn !== null && (typeof gustKn !== "number" || !Number.isFinite(gustKn) || gustKn < 0)))
      return undefined;
    const key = intervalKey(cellId, endUtcMs);
    if (values.has(key)) return undefined;
    values.set(key, gustKn);
  }
  return values;
}

/** Summarize explicitly mapped synthetic segments. No spatial inference or weather interpolation. */
export function assessGustExposure(segments: readonly Segment[], sidecar?: unknown): Exposure {
  const invalid = { status: "invalid", covered: 0, required: 0, unmapped: 0 } as const;
  if (!Array.isArray(segments) || segments.length > maxSegments) return invalid;
  const ranges: { cellId: string; first: number; stop: number }[] = [];
  let visits = 0;
  let unmapped = 0;
  for (const segment of segments) {
    if (!record(segment)) return invalid;
    const { startUtcMs, endUtcMs, cellId } = segment;
    if (!fixtureTimestamp(startUtcMs) || !fixtureTimestamp(endUtcMs) || endUtcMs < startUtcMs ||
        (cellId !== undefined && !validCellId(cellId))) return invalid;
    if (startUtcMs === endUtcMs) continue;
    if (cellId === undefined) {
      unmapped++;
      continue;
    }
    // Count positive-duration overlap using bounded hour indices. Budget
    // every visit before deduplication so repeated ranges cannot hide work.
    const first = Math.floor((startUtcMs - fixtureStart) / hour);
    const stop = Math.ceil((endUtcMs - fixtureStart) / hour);
    visits += stop - first;
    if (visits > maxIntervalVisits) return invalid;
    ranges.push({ cellId, first, stop });
  }

  const values = sidecar === undefined ? undefined : readSidecar(sidecar);
  if (sidecar !== undefined && !values) return invalid;

  const keys = new Set<string>();
  for (const { cellId, first, stop } of ranges) {
    for (let index = first; index < stop; index++)
      keys.add(intervalKey(cellId, fixtureStart + (index + 1) * hour));
  }
  const coverage = { covered: 0, required: keys.size, unmapped };
  if (!values) return { ...coverage, status: "unknown" };

  let peakKn: number | undefined;
  for (const key of keys) {
    const value = values.get(key);
    if (value == null) continue;
    coverage.covered++;
    peakKn = peakKn === undefined ? value : Math.max(peakKn, value);
  }
  const status = !coverage.covered ? "unknown" :
    coverage.covered === coverage.required && !unmapped ? "complete" : "partial";
  return { ...coverage, status, peakKn };
}
