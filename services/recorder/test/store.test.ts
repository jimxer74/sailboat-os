import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { RecorderStore } from "../src/store.ts";
import type { SampleRow } from "../src/sampler.ts";

const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
const DAY = 86_400_000;
const dbFile = () => path.join(mkdtempSync(path.join(tmpdir(), "recorder-store-")), "rec.sqlite");
const row = (p: string, t: number, value: unknown, quality: SampleRow["quality"] = "valid"): SampleRow =>
  ({ path: p, t, quality, value, observedAt: t - 50, receivedAt: t - 10, source: "fake-boat" });

test("a new database is WAL, incremental auto-vacuum, schema 1, and samples read back exactly", () => {
  const file = dbFile();
  const { store, recovery } = RecorderStore.open(file, { now: T0 });
  assert.equal(recovery.integrity, "new");
  assert.equal(store.db.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
  assert.equal(Number(store.db.prepare("PRAGMA auto_vacuum").get()?.auto_vacuum), 2);
  store.startSession({ now: T0, boatId: "hr38", simulated: true, configHash: "abc" });
  store.write([
    row("navigation.speedOverGround", T0, 2.5),
    row("navigation.position", T0, { latitude: 38.95, longitude: 20.74 }),
    row("steering.autopilot.state", T0, "auto"),
    row("environment.outside.pressure", T0, null, "missing"),
  ], [{ op: "open", key: "environment.outside.pressure", path: "environment.outside.pressure", start: T0, reason: "missing" }], T0);
  const sog = store.samples("navigation.speedOverGround", T0 - 1, T0 + 1).rows[0];
  assert.deepEqual(sog, { path: "navigation.speedOverGround", t: T0, quality: "valid", value: 2.5, observedAt: T0 - 50, receivedAt: T0 - 10, source: "fake-boat", session: 1 });
  assert.deepEqual(store.samples("navigation.position", T0 - 1, T0 + 1).rows[0].value, { latitude: 38.95, longitude: 20.74 });
  assert.equal(store.samples("steering.autopilot.state", T0 - 1, T0 + 1).rows[0].value, "auto");
  const missing = store.samples("environment.outside.pressure", T0 - 1, T0 + 1).rows[0];
  assert.equal(missing.quality, "missing");
  assert.equal(missing.value, null, "missing is stored as no value, not 0");
  assert.equal(store.gaps(T0 - 1, T0 + 1)[0].end, null);
  const view = store.db.prepare("SELECT path, quality, observed_ms, received_ms, source FROM samples_v WHERE path = 'navigation.speedOverGround'").get();
  assert.deepEqual({ ...view }, { path: "navigation.speedOverGround", quality: "valid", observed_ms: T0 - 50, received_ms: T0 - 10, source: "fake-boat" });
  store.endSession(T0 + 1000, true);
  assert.equal(store.gaps(T0 - 1, T0 + 2000)[0].end, T0 + 1000, "a clean stop closes open gaps");
  store.close();
});

test("restart recovery: open gaps end at the last heartbeat and the downtime becomes a recorder-offline gap", () => {
  const file = dbFile();
  const first = RecorderStore.open(file, { now: T0 }).store;
  first.startSession({ now: T0, boatId: "hr38", simulated: true, configHash: "abc" });
  first.write([row("navigation.depth", T0, null, "stale")], [{ op: "open", key: "navigation.depth", path: "navigation.depth", start: T0, reason: "stale" }], T0 + 5000);
  first.close(); // no endSession: like a crash
  const { store, recovery } = RecorderStore.open(file, { now: T0 + 60_000 });
  assert.equal(recovery.integrity, "ok");
  assert.equal(recovery.uncleanSessions, 1);
  assert.equal(recovery.closedGaps, 1);
  assert.deepEqual(recovery.offlineGap, { start: T0 + 5000, end: T0 + 60_000 });
  const gaps = store.gaps(T0 - 1, T0 + 70_000);
  assert.deepEqual(gaps.map((g) => [g.path, g.start, g.end, g.reason]), [
    ["navigation.depth", T0, T0 + 5000, "stale"],
    [null, T0 + 5000, T0 + 60_000, "recorder-offline"],
  ]);
  assert.equal(store.sessions()[0].clean, false);
  store.close();
});

test("retention by age deletes old samples and closed gaps, keeps newer ones", () => {
  const { store } = RecorderStore.open(dbFile(), { now: T0 });
  store.startSession({ now: T0 - 10 * DAY, boatId: "hr38", simulated: true, configHash: "x" });
  const rows: SampleRow[] = [];
  for (let d = 10; d >= 0; d--) rows.push(row("navigation.speedOverGround", T0 - d * DAY, d));
  store.write(rows, [], T0);
  store.write([], [{ op: "open", key: "a", path: "navigation.speedOverGround", start: T0 - 9 * DAY, reason: "stale" }, { op: "close", key: "a", end: T0 - 9 * DAY + 1000 }], T0);
  const result = store.prune(T0, { maxAgeMs: 5 * DAY, maxBytes: 1e12 });
  assert.equal(result.deletedSamples, 5);
  assert.equal(result.deletedGaps, 1);
  assert.equal(store.oldestSampleMs(), T0 - 5 * DAY);
  store.close();
});

test("retention by size removes the oldest data first until the database fits", () => {
  const { store } = RecorderStore.open(dbFile(), { now: T0 });
  store.startSession({ now: T0 - DAY, boatId: "hr38", simulated: true, configHash: "x" });
  for (let batch = 0; batch < 24; batch++) {
    const rows: SampleRow[] = [];
    for (let i = 0; i < 720; i++) {
      const t = T0 - DAY + batch * 3_600_000 + i * 5000;
      rows.push(row("navigation.speedOverGround", t, Math.sin(i)), row("environment.wind.speedApparent", t, Math.cos(i)));
    }
    store.write(rows, [], T0);
  }
  const before = store.usedBytes();
  const cap = Math.floor(before / 3);
  const result = store.prune(T0, { maxAgeMs: 365 * DAY, maxBytes: cap });
  assert.ok(result.bytesAfter <= cap, result.bytesAfter + " <= " + cap);
  assert.ok(result.deletedSamples > 0);
  const oldest = store.oldestSampleMs()!;
  assert.ok(oldest > T0 - DAY + 3_600_000, "the oldest hours went first");
  assert.equal(store.lastSampleMs(), T0 - DAY + 23 * 3_600_000 + 719 * 5000, "the newest data stays");
  store.close();
});

test("a corrupt file is set aside, not deleted, and a fresh database starts", () => {
  const file = dbFile();
  writeFileSync(file, "this is not a database ".repeat(400));
  const { store, recovery } = RecorderStore.open(file, { now: T0 });
  assert.equal(recovery.integrity, "replaced-corrupt");
  assert.ok(recovery.corruptCopy && readdirSync(path.dirname(file)).includes(path.basename(recovery.corruptCopy)));
  store.startSession({ now: T0, boatId: "hr38", simulated: true, configHash: "x" });
  store.write([row("navigation.speedOverGround", T0, 1)], [], T0);
  store.close();
});

test("a database from a newer schema is refused rather than rewritten", () => {
  const file = dbFile();
  RecorderStore.open(file, { now: T0 }).store.close();
  const raw = new DatabaseSync(file);
  raw.exec("UPDATE meta SET value = '99' WHERE key = 'schema_version'");
  raw.close();
  assert.throws(() => RecorderStore.open(file, { now: T0 }), /newer than this build/);
});

test("a stored sample takes well under 40 bytes on disk", () => {
  const { store } = RecorderStore.open(dbFile(), { now: T0 });
  store.startSession({ now: T0, boatId: "hr38", simulated: true, configHash: "x" });
  const paths = Array.from({ length: 20 }, (_, i) => "p.path" + i);
  const empty = store.usedBytes();
  let count = 0;
  for (let batch = 0; batch < 100; batch++) {
    const rows: SampleRow[] = [];
    for (let i = 0; i < 10; i++) {
      const t = T0 + (batch * 10 + i) * 5000;
      for (const p of paths) {
        rows.push({ path: p, t, quality: "valid", value: 1000 * Math.random(), observedAt: t - 3, receivedAt: t - 400, source: "fake-boat" });
        count++;
      }
    }
    store.write(rows, [], T0);
  }
  const perRow = (store.usedBytes() - empty) / count;
  assert.ok(perRow > 5 && perRow < 40, perRow.toFixed(1) + " bytes per row");
  store.close();
});
