import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { collectSystemHealth, readSupervisorStatus } from "./system-health.mjs";

const NOW = Date.UTC(2026, 11, 14, 10, 0, 0);
const health = { ok: true, simulated: true, signalk: "connected", components: { signalk: { status: "up" }, feed: { status: "fresh", ageS: 0.3 }, notifier: { status: "up", pending: 0 } } };
const quality = { generatedAt: NOW, simulated: true, signalkConnected: true, subsystems: [{ id: "position", label: "Position", equipment: "GPS", fitted: "unknown", state: "ok", reason: "Valid.", lastUpdateAgeMs: 400, source: "fake-boat", paths: [] }], paths: [] };

function fakes(routes) {
  const calls = [];
  return {
    calls,
    getJson: async (url, timeoutMs) => {
      calls.push([url, timeoutMs]);
      const key = Object.keys(routes).find((k) => url.endsWith(k));
      return key ? routes[key] : null;
    },
  };
}

test("collects the alarm engine, the recorder and the supervisor file into one report", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sh-"));
  const file = path.join(dir, "supervisor-status.json");
  writeFileSync(file, JSON.stringify({ startedAt: "2026-12-14T09:00:00.000Z", children: { alarm: { state: "running", pid: 7, restarts: 0 }, playback: { state: "running", pid: 8, restarts: 0 } } }));
  const f = fakes({ "/api/health": health, "/api/data-quality": quality, "/api/recorder/status": { enabled: true, state: "recording" } });
  const report = await collectSystemHealth({ apiPort: 8787, recorderPort: 8790, recorderEnabled: true, statusFile: file, now: () => NOW, getJson: f.getJson });
  assert.deepEqual(f.calls.map(([url]) => url), ["http://127.0.0.1:8787/api/health", "http://127.0.0.1:8787/api/data-quality", "http://127.0.0.1:8790/api/recorder/status"]);
  assert.ok(f.calls.every(([, timeout]) => timeout <= 2000), "short timeouts so a hung process cannot hang the page");
  assert.equal(report.overall.state, "ok");
  assert.equal(report.dataLabel, "Simulated data from the playback log");
  assert.equal(report.processes.find((p) => p.id === "alarm").pid, 7);
  assert.equal(report.subsystems[0].id, "position");
});

test("the recorder switched off is not called and not counted as a fault", async () => {
  const f = fakes({ "/api/health": health, "/api/data-quality": quality });
  const report = await collectSystemHealth({ apiPort: 1, recorderPort: 2, recorderEnabled: false, statusFile: "", now: () => NOW, getJson: f.getJson });
  assert.equal(f.calls.length, 2);
  assert.equal(report.processes.find((p) => p.id === "recorder").state, "off");
  assert.equal(report.overall.state, "ok", "an unknown supervisor (for example npm run dev) is not a fault");
  assert.equal(report.processes.find((p) => p.id === "supervisor").state, "unknown");
});

test("everything down still answers, with the alarm engine named", async () => {
  const report = await collectSystemHealth({ apiPort: 1, recorderPort: 2, recorderEnabled: true, statusFile: "", now: () => NOW, getJson: async () => null });
  assert.equal(report.overall.state, "down");
  assert.match(report.overall.headline, /Signal K is disconnected|alarm engine/);
  assert.equal(report.processes.find((p) => p.id === "alarm").state, "down");
  assert.equal(report.processes.find((p) => p.id === "recorder").state, "down");
});

test("an unreadable status file is null, not an error", async () => {
  assert.equal(await readSupervisorStatus(path.join(tmpdir(), "does-not-exist-" + Date.now() + ".json")), null);
});
