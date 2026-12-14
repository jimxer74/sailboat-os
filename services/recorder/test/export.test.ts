import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { exportCsv, exportJsonl, parseJsonl, replayLog, series } from "../src/export.ts";
import { patternRegex, Sampler, type LiveReading } from "../src/sampler.ts";
import { RecorderStore } from "../src/store.ts";
import type { PathRule } from "../src/config.ts";
// The existing playback feeder. Replay output must be something it can play.
import { parsePlayback } from "../../../scripts/playback-feed.mjs";

const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
const at = (s: number) => T0 + s * 1000;
const dbFile = () => path.join(mkdtempSync(path.join(tmpdir(), "recorder-export-")), "rec.sqlite");
const rules: PathRule[] = [
  { path: "navigation.speedOverGround", kind: "number", group: "navigation", intervalS: 5, deadband: 0.1, heartbeatS: 30, staleAfterS: 10 },
  { path: "navigation.position", kind: "position", group: "navigation", intervalS: 5, deadband: 2, heartbeatS: 30, staleAfterS: 10 },
  { path: "steering.autopilot.state", kind: "text", group: "steering", intervalS: 1, heartbeatS: 600, staleAfterS: 120 },
];

/** Two minutes: SOG and position for 60 s, then SOG stops for 30 s, then returns. Autopilot state never arrives. */
function recordFixture(file: string) {
  const { store } = RecorderStore.open(file, { now: at(0) });
  store.startSession({ now: at(0), boatId: "hr38", simulated: true, configHash: "fixture" });
  const sampler = new Sampler(rules, { estimatedSources: [], clockToleranceMs: 5000 });
  const readings = new Map<string, LiveReading>();
  for (let s = 0; s <= 120; s++) {
    if (s < 60 || s >= 90) readings.set("navigation.speedOverGround", { value: 2 + Math.floor(s / 20) * 0.5, source: "fake-boat", observedAt: at(s), receivedAt: at(s) });
    readings.set("navigation.position", { value: { latitude: 38.95 + s * 1e-5, longitude: 20.74 }, source: "fake-boat.GP", observedAt: at(s), receivedAt: at(s) });
    const out = sampler.step(at(s), readings, true);
    store.write(out.rows, out.gaps, at(s));
  }
  store.write([], sampler.closeAll(at(121)), at(121));
  store.endSession(at(121), true);
  return store;
}

test("JSONL export, import into a new database and export again gives the same records", () => {
  const store = recordFixture(dbFile());
  const query = { from: at(0), to: at(200), include: patternRegex([]) };
  const first = [...exportJsonl(store, query)];
  store.close();
  const records = parseJsonl(first.join("\n"));
  assert.ok(records.some((r) => r.type === "gap" && r.path === "navigation.speedOverGround" && r.reason === "stale"));
  assert.ok(records.some((r) => r.type === "gap" && r.path === "steering.autopilot.state" && r.reason === "missing"));
  const copy = RecorderStore.open(dbFile(), { now: at(0) }).store;
  copy.importRecords(records);
  const second = [...exportJsonl(copy, query)];
  const strip = (lines: string[]) => lines.map((line) => {
    const record = JSON.parse(line);
    if (record.type === "meta") delete record.exportedAt;
    return record;
  });
  assert.deepEqual(strip(second), strip(first));
  copy.close();
});

test("export filters by path pattern and time range", () => {
  const store = recordFixture(dbFile());
  const lines = [...exportJsonl(store, { from: at(30), to: at(70), include: patternRegex(["navigation.*"]), patterns: ["navigation.*"] })].map((l) => JSON.parse(l));
  const samples = lines.filter((r) => r.type === "sample");
  assert.ok(samples.length > 0);
  assert.ok(samples.every((r) => r.path.startsWith("navigation.") && r.t >= at(30) && r.t < at(70)));
  store.close();
});

test("CSV has a header, empty cells for no value (never 0), and gap rows", () => {
  const store = recordFixture(dbFile());
  const lines = [...exportCsv(store, { from: at(0), to: at(200), include: patternRegex([]) })];
  assert.equal(lines[0], "record,path,t_ms,time_utc,quality,value,observed_ms,received_ms,source,session,gap_end_ms,gap_reason");
  const stale = lines.find((l) => l.startsWith("sample,navigation.speedOverGround,") && l.includes(",stale,"))!;
  assert.match(stale, /,stale,,/, "no value");
  assert.ok(lines.some((l) => l.startsWith("gap,navigation.speedOverGround,") && l.endsWith(",stale")));
  const position = lines.find((l) => l.startsWith("sample,navigation.position,"))!;
  assert.match(position, /"\{""latitude"":38\.95,""longitude"":20\.74\}"/, "objects are quoted JSON");
  store.close();
});

test("replay log plays through the existing playback feeder and keeps the silence of the gap", () => {
  const store = recordFixture(dbFile());
  const lines = [...replayLog(store, { from: at(0), to: at(500), include: patternRegex([]), repeatMs: 1000 })];
  store.close();
  const playback = parsePlayback(lines.join("\n"));
  assert.equal(playback.stepMs, 1000);
  assert.ok(playback.loopMs >= 120_000 && playback.loopMs <= 123_000, "original timing kept, not past the session end: " + playback.loopMs);
  const sogAt = (s: number) => {
    const line = lines.find((l) => l.startsWith(at(s) + ";"));
    assert.ok(line, "a line at " + s + " s");
    const delta = JSON.parse(line.slice(line.indexOf(";I;") + 3));
    const values = delta.updates.flatMap((u: { values: Array<{ path: string; value: unknown }> }) => u.values);
    return values.find((v: { path: string }) => v.path === "navigation.speedOverGround")?.value;
  };
  assert.equal(sogAt(3), 2, "a sparse value is repeated every second");
  assert.equal(sogAt(45), 3);
  assert.equal(sogAt(80), undefined, "stale time sends nothing");
  assert.equal(sogAt(100), 4.5);
  const first = JSON.parse(lines[0].slice(lines[0].indexOf(";I;") + 3));
  assert.ok(first.updates.every((u: { $source: string }) => u.$source.startsWith("replay.")), "replayed data is labelled");
  assert.ok(!lines.some((l) => l.includes("steering.autopilot.state")), "a path that never had data is never invented");
});

test("history series: raw rows, and buckets that never turn an empty bucket into 0", () => {
  const store = recordFixture(dbFile());
  const raw = series(store, { path: "navigation.speedOverGround", from: at(0), to: at(130), resolutionMs: null, limit: 1000 });
  assert.equal(raw.resolutionMs, null);
  if (raw.resolutionMs === null) assert.ok(raw.samples.length >= 5);
  const buckets = series(store, { path: "navigation.speedOverGround", from: at(0), to: at(120), resolutionMs: 10_000, limit: 1000 });
  if (buckets.resolutionMs === null) throw new Error("expected buckets");
  assert.equal(buckets.buckets.length, 12);
  const gapBucket = buckets.buckets[7];
  assert.equal(gapBucket.mean, null);
  assert.equal(gapBucket.min, null);
  assert.equal(buckets.buckets[0].mean, 2);
  assert.ok(buckets.gaps.some((g) => g.reason === "stale"));
  store.close();
});
