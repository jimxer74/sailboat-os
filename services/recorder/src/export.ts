import { FORMAT, SCHEMA_VERSION, type ImportRecord, type RecorderStore, type StoredGap, type StoredSample } from "./store.js";
import { hasValue, type Quality } from "./sampler.js";

export type RangeQuery = { from: number; to: number; include: (path: string) => boolean; patterns?: readonly string[] };

const iso = (ms: number | null) => (ms == null ? "" : new Date(ms).toISOString());

/** JSON Lines: a meta line, the sessions, then samples and gaps in time order. */
export function* exportJsonl(store: RecorderStore, query: RangeQuery): Generator<string> {
  const sessions = store.sessions(query.from, query.to);
  yield JSON.stringify({
    type: "meta", format: FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: Date.now(), from: query.from, to: query.to,
    paths: query.patterns ?? [], boatIds: [...new Set(sessions.map((s) => s.boatId))], simulated: sessions.some((s) => s.simulated),
    units: "SI, as delivered by Signal K",
  });
  for (const session of sessions) yield JSON.stringify({ type: "session", ...session });
  const gaps = store.gaps(query.from, query.to, query.include);
  let g = 0;
  for (const sample of store.iterateSamples(query.from, query.to, query.include)) {
    while (g < gaps.length && gaps[g].start <= sample.t) yield gapLine(gaps[g++]);
    yield JSON.stringify({ type: "sample", ...sample });
  }
  while (g < gaps.length) yield gapLine(gaps[g++]);
}

function gapLine(gap: StoredGap): string {
  const { id: _id, ...rest } = gap;
  return JSON.stringify({ type: "gap", ...rest });
}

const CSV_HEADER = "record,path,t_ms,time_utc,quality,value,observed_ms,received_ms,source,session,gap_end_ms,gap_reason";

function csvField(value: unknown): string {
  if (value == null) return "";
  const text = typeof value === "string" ? value : typeof value === "number" ? String(value) : JSON.stringify(value);
  return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** CSV: one row per sample, and one row per gap with record=gap. Empty value means no value, never 0. */
export function* exportCsv(store: RecorderStore, query: RangeQuery): Generator<string> {
  yield CSV_HEADER;
  const gaps = store.gaps(query.from, query.to, query.include);
  let g = 0;
  const gapRow = (gap: StoredGap) =>
    ["gap", gap.path ?? "*", gap.start, iso(gap.start), "", "", "", "", "", gap.session, gap.end ?? "", gap.reason].map(csvField).join(",");
  for (const s of store.iterateSamples(query.from, query.to, query.include)) {
    while (g < gaps.length && gaps[g].start <= s.t) yield gapRow(gaps[g++]);
    yield ["sample", s.path, s.t, iso(s.t), s.quality, s.value, s.observedAt ?? "", s.receivedAt ?? "", s.source ?? "", s.session, "", ""].map(csvField).join(",");
  }
  while (g < gaps.length) yield gapRow(gaps[g++]);
}

export function parseJsonl(text: string): ImportRecord[] {
  const out: ImportRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const record = JSON.parse(line) as ImportRecord & { format?: string; schemaVersion?: number };
    if (record.type === "meta") {
      if (record.format !== FORMAT || Number(record.schemaVersion) > SCHEMA_VERSION) throw new Error("Not a recorder export this build can read");
      continue;
    }
    if (record.type !== "sample" && record.type !== "gap" && record.type !== "session") throw new Error("Unknown record type");
    out.push(record);
  }
  return out;
}

/**
 * A multiplexed Signal K log for scripts/playback-serve.mjs (PLAYBACK_LOG). A value that was
 * valid is repeated every repeatMs until the next stored row, because the recorder stores unchanged
 * values sparsely. Stale, missing and invalid time and gaps send nothing for that path, so the
 * consumers see the same silence the recorder saw. Steps with nothing to send carry an empty update
 * so the feeder keeps the original timing (it shortens holes longer than one second).
 */
export function* replayLog(store: RecorderStore, query: RangeQuery & { repeatMs?: number; keepalive?: boolean }): Generator<string> {
  const step = Math.max(100, query.repeatMs ?? 1000);
  const keepalive = query.keepalive ?? true;
  const samples = store.iterateSamples(query.from, query.to, query.include);
  const globalGaps = store.gaps(query.from, query.to).filter((gap) => gap.path == null);
  const pathGaps = store.gaps(query.from, query.to, query.include).filter((gap) => gap.path != null);
  const current = new Map<string, StoredSample>();
  let next = samples.next();
  if (next.done) return;
  let t = Math.max(query.from, next.value.t);
  // Past the end of the recorded sessions nothing is known, so nothing is repeated.
  const covered = store.sessions(query.from, query.to).map((s) => s.endedMs ?? s.heartbeatMs);
  const end = Math.min(query.to, covered.length ? Math.max(...covered) + 1 : t + 1);
  const inGap = (path: string, at: number) =>
    globalGaps.some((gap) => gap.start <= at && (gap.end == null || at < gap.end))
    || pathGaps.some((gap) => gap.path === path && gap.start <= at && (gap.end == null || at < gap.end));
  for (; t < end; t += step) {
    while (!next.done && next.value.t <= t) {
      current.set(next.value.path, next.value);
      next = samples.next();
    }
    const bySource = new Map<string, Array<{ path: string; value: unknown }>>();
    for (const [path, sample] of current) {
      const sends = hasValue(sample.quality) || (sample.quality === "invalid" && sample.value != null);
      if (!sends || inGap(path, t) && sample.quality !== "invalid") continue;
      const source = "replay." + (sample.source ?? "unknown");
      if (!bySource.has(source)) bySource.set(source, []);
      bySource.get(source)!.push({ path, value: sample.value });
    }
    const updates = [...bySource].map(([source, values]) => ({ $source: source, timestamp: new Date(t).toISOString(), values }));
    if (updates.length === 0 && !keepalive) continue;
    yield t + ";I;" + JSON.stringify({ context: "vessels.self", updates });
  }
}

export type Bucket = {
  t: number;
  count: number;
  qualities: Partial<Record<Quality, number>>;
  min: number | null;
  max: number | null;
  mean: number | null;
  last: unknown;
  lastQuality: Quality | null;
};

export type SeriesResult =
  | { path: string; from: number; to: number; resolutionMs: null; samples: StoredSample[]; before: StoredSample | null; truncated: boolean; gaps: StoredGap[] }
  | { path: string; from: number; to: number; resolutionMs: number; buckets: Bucket[]; truncated: boolean; gaps: StoredGap[] };

/**
 * Raw rows, or buckets of resolutionMs. A bucket's min, max and mean use only valid and estimated
 * numbers (a plain mean of stored rows, not time-weighted). An empty bucket is reported with count 0
 * and null figures, never as zero.
 */
export function series(store: RecorderStore, input: { path: string; from: number; to: number; resolutionMs?: number | null; limit: number }): SeriesResult {
  const gaps = store.gaps(input.from, input.to, (p) => p === input.path);
  const raw = store.samples(input.path, input.from, input.to, input.resolutionMs ? input.limit * 50 : input.limit);
  if (!input.resolutionMs) {
    return { path: input.path, from: input.from, to: input.to, resolutionMs: null, samples: raw.rows, before: raw.before, truncated: raw.truncated, gaps };
  }
  const res = input.resolutionMs;
  const count = Math.ceil((input.to - input.from) / res);
  const buckets: Bucket[] = [];
  for (let i = 0; i < count; i++) buckets.push({ t: input.from + i * res, count: 0, qualities: {}, min: null, max: null, mean: null, last: null, lastQuality: null });
  const sums = new Array<number>(count).fill(0);
  const nums = new Array<number>(count).fill(0);
  for (const row of raw.rows) {
    const i = Math.floor((row.t - input.from) / res);
    const bucket = buckets[i];
    if (!bucket) continue;
    bucket.count++;
    bucket.qualities[row.quality] = (bucket.qualities[row.quality] ?? 0) + 1;
    bucket.last = row.value;
    bucket.lastQuality = row.quality;
    if (hasValue(row.quality) && typeof row.value === "number") {
      bucket.min = bucket.min == null ? row.value : Math.min(bucket.min, row.value);
      bucket.max = bucket.max == null ? row.value : Math.max(bucket.max, row.value);
      sums[i] += row.value;
      nums[i]++;
    }
  }
  buckets.forEach((bucket, i) => {
    if (nums[i] > 0) bucket.mean = sums[i] / nums[i];
  });
  return { path: input.path, from: input.from, to: input.to, resolutionMs: res, buckets, truncated: raw.truncated, gaps };
}
