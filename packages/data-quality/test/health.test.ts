import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  aisSubsystem,
  overallHealth,
  processHealth,
  rollupSubsystem,
  systemHealth,
  type Envelope,
  type ProcessHealth,
  type SubsystemDef,
  type SubsystemHealth,
} from "../src/index.ts";

const env = (path: string, quality: Envelope["quality"], ageMs: number | null = 1000, source: string | null = "src"): Envelope => ({
  path, value: quality === "valid" || quality === "estimated" ? 1 : null, observedAt: null, receivedAt: null, source, quality,
  reason: quality === "valid" ? "ok" : quality === "estimated" ? "estimated-source" : quality === "stale" ? "too-old" : quality === "missing" ? "no-reading" : "out-of-range", ageMs,
});
const lookupOf = (list: Envelope[]) => (pattern: string) => list.filter((e) => e.path === pattern || (pattern.includes("*") && new RegExp("^" + pattern.split("*").join("[^.]+") + "$").test(e.path)));
const on = { signalkConnected: true };
const wind: SubsystemDef = { id: "wind", label: "Wind", equipment: "Wind instrument", fitted: "present", required: ["awa", "aws"], optional: ["twd"] };

test("ok when every required reading is valid; a never-published optional path is only noted", () => {
  const s = rollupSubsystem(wind, lookupOf([env("awa", "valid", 800, "a"), env("aws", "valid", 300, "b")]), on);
  assert.equal(s.state, "ok");
  assert.match(s.reason, /Not published: twd/);
  assert.equal(s.lastUpdateAgeMs, 300, "freshest usable required reading");
  assert.equal(s.source, "b");
  assert.deepEqual(s.paths.map((p) => [p.path, p.role, p.quality]), [["awa", "required", "valid"], ["aws", "required", "valid"], ["twd", "optional", "missing"]]);
});

test("degraded when part of it is missing, an optional path went stale, or values are only estimated", () => {
  assert.equal(rollupSubsystem(wind, lookupOf([env("awa", "valid")]), on).state, "degraded");
  const optionalStale = rollupSubsystem(wind, lookupOf([env("awa", "valid"), env("aws", "valid"), env("twd", "stale", 30_000)]), on);
  assert.equal(optionalStale.state, "degraded");
  assert.match(optionalStale.reason, /twd: no update for 30 s/);
  const estimated = rollupSubsystem(wind, lookupOf([env("awa", "estimated"), env("aws", "valid")]), on);
  assert.equal(estimated.state, "degraded");
  assert.match(estimated.reason, /Estimated/);
});

test("down when no required reading is usable, with the reason per path", () => {
  const s = rollupSubsystem(wind, lookupOf([env("awa", "stale", 45_000), env("aws", "invalid")]), on);
  assert.equal(s.state, "down");
  assert.match(s.reason, /awa: no update for 45 s; aws: invalid, outside the plausible range/);
  const never = rollupSubsystem(wind, lookupOf([]), on);
  assert.equal(never.state, "down", "fitted gear that sends nothing is down");
  assert.match(never.reason, /awa: no data/);
  assert.equal(never.lastUpdateAgeMs, null);
});

test("not-fitted for planned and absent gear, unless data arrives anyway", () => {
  const planned = rollupSubsystem({ ...wind, fitted: "planned" }, lookupOf([]), on);
  assert.equal(planned.state, "not-fitted");
  assert.equal(planned.reason, "Planned, not fitted yet.");
  const absent = rollupSubsystem({ ...wind, fitted: "absent" }, lookupOf([]), on);
  assert.equal(absent.state, "not-fitted");
  assert.equal(absent.reason, "Not fitted on this boat.");
  assert.equal(rollupSubsystem({ ...wind, fitted: "absent" }, lookupOf([]), { signalkConnected: false }).state, "not-fitted", "not-fitted does not depend on the connection");
  assert.equal(rollupSubsystem({ ...wind, fitted: "planned" }, lookupOf([env("awa", "valid"), env("aws", "valid")]), on).state, "ok");
});

test("planned paths inside a fitted subsystem are shown and never counted", () => {
  const steering: SubsystemDef = { id: "steering", label: "Steering", equipment: "Autopilot", fitted: "present", required: ["rudder"], notFitted: [{ path: "apcurrent", fitted: "planned" }] };
  const s = rollupSubsystem(steering, lookupOf([env("rudder", "valid")]), on);
  assert.equal(s.state, "ok");
  const planned = s.paths.find((p) => p.path === "apcurrent")!;
  assert.equal(planned.role, "not-fitted");
  assert.equal(planned.quality, "missing");
  assert.equal(planned.note, "Planned, not fitted");
});

test("unknown when Signal K is down, or the gear is not recorded and nothing arrives", () => {
  assert.equal(rollupSubsystem(wind, lookupOf([env("awa", "valid"), env("aws", "valid")]), { signalkConnected: false }).state, "unknown");
  const baro: SubsystemDef = { id: "environment", label: "Pressure", equipment: "Barometer", fitted: "unknown", required: ["p"] };
  assert.equal(rollupSubsystem(baro, lookupOf([]), on).state, "unknown");
  assert.equal(rollupSubsystem(baro, lookupOf([env("p", "valid")]), on).state, "ok");
  assert.equal(rollupSubsystem(baro, lookupOf([env("p", "stale", 900_000)]), on).state, "down", "it was there and stopped");
  assert.equal(rollupSubsystem({ ...baro, expected: true }, lookupOf([]), on).state, "down", "expected data, such as the position, is down when absent");
});

test("wildcards expand to every matching path; no match is one missing row", () => {
  const solar: SubsystemDef = { id: "solar", label: "Solar", equipment: "2 chargers", fitted: "present", required: ["electrical.solar.*.panelPower"] };
  const none = rollupSubsystem(solar, lookupOf([]), on);
  assert.equal(none.state, "down");
  assert.equal(none.paths[0].path, "electrical.solar.*.panelPower");
  const two = rollupSubsystem(solar, lookupOf([env("electrical.solar.a.panelPower", "valid"), env("electrical.solar.b.panelPower", "stale", 200_000)]), on);
  assert.equal(two.state, "degraded");
  assert.equal(two.paths.length, 2);
});

test("AIS: silence is never clear water", () => {
  const base = { fitted: "present" as const, equipment: "AIS", signalkConnected: true, subscribed: true, staleAfterMs: 180_000 };
  assert.equal(aisSubsystem({ ...base, targetAgesMs: [10_000, 400_000] }).state, "ok");
  assert.match(aisSubsystem({ ...base, targetAgesMs: [10_000, 400_000] }).reason, /1 target heard within 3 min, 1 stale/);
  assert.equal(aisSubsystem({ ...base, targetAgesMs: [400_000] }).state, "degraded");
  const silent = aisSubsystem({ ...base, targetAgesMs: [] });
  assert.equal(silent.state, "unknown");
  assert.match(silent.reason, /empty sea/);
  assert.equal(aisSubsystem({ ...base, subscribed: false, targetAgesMs: [] }).state, "unknown");
  assert.equal(aisSubsystem({ ...base, fitted: "absent", targetAgesMs: [] }).state, "not-fitted");
});

const sub = (id: string, state: SubsystemHealth["state"]): SubsystemHealth => ({ id, label: id, equipment: "", fitted: "present", state, reason: "r", lastUpdateAgeMs: null, source: null, paths: [] });
const proc = (id: string, state: ProcessHealth["state"]): ProcessHealth => ({ id, label: id, state, detail: "d" });

test("overall: down for Signal K, the alarm engine or the position; degraded for anything else; not-fitted and off do not count", () => {
  assert.equal(overallHealth([sub("position", "ok"), sub("solar", "not-fitted")], [proc("alarm", "up"), proc("recorder", "off")], on).state, "ok");
  assert.equal(overallHealth([sub("position", "ok")], [proc("alarm", "up")], { signalkConnected: false }).state, "down");
  assert.equal(overallHealth([sub("position", "ok")], [proc("alarm", "down")], on).state, "down");
  assert.equal(overallHealth([sub("position", "down")], [proc("alarm", "up")], on).state, "down");
  const d = overallHealth([sub("position", "ok"), sub("wind", "degraded"), sub("baro", "unknown")], [proc("alarm", "up"), proc("recorder", "down")], on);
  assert.equal(d.state, "degraded");
  assert.equal(d.reasons.length, 3);
  assert.equal(d.headline, "3 items need attention");
});

const NOW = Date.UTC(2026, 11, 14, 10, 0, 0);
const supervisor = {
  startedAt: new Date(NOW - 3_600_000).toISOString(),
  children: {
    signalk: { state: "running", pid: 11, restarts: 0, startedAt: new Date(NOW - 3_600_000).toISOString() },
    alarm: { state: "running", pid: 12, restarts: 2, startedAt: new Date(NOW - 60_000).toISOString() },
    ntfy: { state: "running", pid: 13, restarts: 0 },
    playback: { state: "running", pid: 14, restarts: 0 },
    recorder: { state: "stopped", pid: null, restarts: 4 },
    web: { state: "running", pid: 15, restarts: 0 },
  },
};
const alarmHealth = { ok: true, simulated: true, signalk: "connected", components: { signalk: { status: "up" }, feed: { status: "fresh", ageS: 0.4 }, notifier: { status: "queued", pending: 3 } } };

test("process rows come from the supervisor, the alarm engine's health and the recorder", () => {
  const rows = processHealth({ now: NOW, supervisor, alarmHealth, dataQuality: null, recorder: null });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.supervisor.state, "up");
  assert.equal(by.signalk.state, "up");
  assert.equal(by.feed.state, "up");
  assert.equal(by.alarm.state, "degraded", "restarted a minute ago");
  assert.match(by.alarm.detail, /Restarted 2 times/);
  assert.equal(by.alarm.pid, 12);
  assert.equal(by.ntfy.state, "degraded");
  assert.match(by.ntfy.detail, /3 notifications waiting/);
  assert.equal(by.recorder.state, "down");
  assert.equal(by.playback.state, "up");
  const off = processHealth({ now: NOW, supervisor, alarmHealth, dataQuality: null, recorder: "off" });
  assert.equal(off.find((r) => r.id === "recorder")!.state, "off");
  const recording = processHealth({ now: NOW, supervisor: null, alarmHealth, dataQuality: null, recorder: { enabled: true, state: "recording" } });
  assert.equal(recording.find((r) => r.id === "recorder")!.state, "up");
  assert.equal(recording.find((r) => r.id === "supervisor")!.state, "unknown");
  assert.equal(processHealth({ now: NOW, supervisor: null, alarmHealth, dataQuality: null, recorder: { enabled: true, state: "error", lastError: "SQLITE_FULL" } }).find((r) => r.id === "recorder")!.detail, "Cannot write: SQLITE_FULL");
});

test("system health with the alarm engine down: top line down, Signal K unknown, simulated label unknown", () => {
  const report = systemHealth({ now: NOW, supervisor, alarmHealth: null, dataQuality: null, recorder: { enabled: true, state: "recording" } });
  assert.equal(report.overall.state, "down");
  assert.equal(report.processes.find((p) => p.id === "alarm")!.state, "down");
  assert.equal(report.processes.find((p) => p.id === "signalk")!.state, "unknown");
  assert.equal(report.simulated, null);
  assert.equal(report.dataLabel, "Data source unknown");
  assert.deepEqual(report.subsystems, []);
});

test("simulated playback is labelled", () => {
  const report = systemHealth({ now: NOW, supervisor, alarmHealth, dataQuality: { generatedAt: NOW, simulated: true, signalkConnected: true, subsystems: [sub("position", "ok")] }, recorder: { enabled: true, state: "recording" } });
  assert.equal(report.simulated, true);
  assert.equal(report.playback, true);
  assert.equal(report.dataLabel, "Simulated data from the playback log");
});

test("the package is pure: no imports beyond node built-ins, and no dependencies", () => {
  const dir = fileURLToPath(new URL("../src/", import.meta.url));
  let checked = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
    const text = readFileSync(path.join(dir, file), "utf8");
    for (const line of text.split("\n").filter((l) => /^(import|export) .* from "/.test(l) || /\bimport\(/.test(l) || /\brequire\(/.test(l))) {
      const spec = line.slice(line.lastIndexOf(" from ") + 7, line.lastIndexOf('"'));
      assert.match(spec, /^(node:|\.\/)/, file + " imports " + spec);
      checked += 1;
    }
    assert.doesNotMatch(text, /\b(fetch|WebSocket|document|window|process\.env)\b/, file + " has no network, UI or environment access");
  }
  assert.ok(checked >= 5);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
