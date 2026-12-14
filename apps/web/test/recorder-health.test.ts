import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { formatAge, formatBytes, loadRecorderHealth, renderRecorderHealth, summarizeRecorder, type RecorderStatus } from "../src/recorder-health.ts";

const { document } = parseHTML("<!doctype html><html><body></body></html>");
(globalThis as { document?: unknown }).document = document;

const NOW = Date.UTC(2026, 11, 14, 10, 0, 0);
const status = (change: Partial<RecorderStatus> = {}): RecorderStatus => ({
  enabled: true,
  state: "recording",
  now: NOW,
  simulated: true,
  signalkConnected: true,
  lastError: null,
  configWarning: null,
  database: { diskBytes: 3_500_000, freeBytes: 50 * 1024 ** 3, oldestSampleMs: NOW - 86_400_000 },
  retention: { maxAgeDays: 60, maxSizeMB: 1024 },
  lastWriteAt: NOW - 4000,
  lastFlushAt: NOW - 4000,
  rowsPerHour: 9000,
  rowsDropped: 0,
  recovery: { integrity: "ok", uncleanSessions: 0, offlineGap: null },
  paths: [
    { path: "navigation.speedOverGround", quality: "valid", lastSampleMs: NOW - 3000, ageS: 3, gapSinceMs: null },
    { path: "environment.outside.pressure", quality: "missing", lastSampleMs: NOW - 600_000, ageS: 600, gapSinceMs: NOW - 600_000 },
  ],
  recentGaps: [],
  ...change,
});

test("formatting helpers", () => {
  assert.equal(formatBytes(null), "--");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(3_500_000), "3.3 MB");
  assert.equal(formatAge(4), "4 s ago");
  assert.equal(formatAge(600), "10 min ago");
  assert.equal(formatAge(null), "--");
});

test("summary says what the recorder is doing, per path, without inventing values", () => {
  const ok = summarizeRecorder(status());
  assert.equal(ok.headline, "Recording");
  assert.equal(ok.tone, "ok");
  assert.ok(ok.lines.some((l) => l.includes("Keeps 60 days, at most 1024 MB")));
  assert.ok(ok.lines.includes("Paths: 1 valid, 1 missing"));
  assert.ok(ok.paths.includes("environment.outside.pressure: missing, no data since 10 min ago"));
  assert.equal(summarizeRecorder(status({ enabled: false, state: "disabled" })).tone, "off");
  const error = summarizeRecorder(status({ state: "error", lastError: "SQLITE_FULL", rowsDropped: 12 }));
  assert.equal(error.headline, "Recorder cannot write");
  assert.ok(error.lines.includes("Error: SQLITE_FULL"));
  assert.ok(error.lines.some((l) => l.startsWith("12 rows were dropped")));
  assert.equal(summarizeRecorder(status({ signalkConnected: false })).headline, "Recording, Signal K disconnected");
  assert.ok(summarizeRecorder(status({ recovery: { integrity: "ok", uncleanSessions: 1, offlineGap: { start: 1, end: 2 } } })).lines.some((l) => l.includes("not clean")));
  const down = summarizeRecorder(null);
  assert.equal(down.headline, "Recorder not running");
  assert.match(down.lines[0], /Alarms are not affected/);
});

test("the card loads read-only status and survives a recorder that is down", async () => {
  const urls: string[] = [];
  const card = renderRecorderHealth({
    autoload: false,
    fetchImpl: async (url) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => status() };
    },
  });
  assert.equal(card.id, "recorder-health");
  assert.equal(card.querySelectorAll("input, select, textarea").length, 0, "read only");
  assert.equal(await loadRecorderHealth(card, async () => ({ ok: true, status: 200, json: async () => status() })), "loaded");
  assert.equal(card.querySelector("[data-recorder-headline]")!.textContent, "Recording");
  assert.equal(card.querySelectorAll("[data-recorder-paths] li").length, 2);
  assert.equal(await loadRecorderHealth(card, async () => { throw new Error("ECONNREFUSED"); }), "down");
  assert.equal(card.querySelector("[data-recorder-headline]")!.textContent, "Recorder not running");
  assert.equal(await loadRecorderHealth(card, async () => ({ ok: false, status: 502, json: async () => ({}) })), "down");
  assert.match(card.querySelector("[data-recorder-lines]")!.textContent ?? "", /answered 502/);
  assert.deepEqual(urls, [], "autoload off makes no request");
});
