import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { DEFAULT_AIS_STALE_S, DEFAULT_GPS_MAX_AGE_S, DEFAULT_STREAM_MAX_AGE_S, defaultRules, ruleFor } from "@sailboat/data-quality";
import { dataQualityReport, envelopeFor, boatRules, subsystemDefs } from "../src/data-quality.ts";
import type { Reading } from "../src/engine.ts";
import { maxReadingAgeMs } from "../src/sensors.ts";
import { LocalNotifier } from "../src/notifiers.ts";
import { AlarmRunner } from "../src/runner.ts";
import { createApp } from "../src/server.ts";

const raw = JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8"));
const config = parseBoatConfig(raw);
const NOW = Date.UTC(2026, 11, 14, 10, 0, 0);
const live = (value: unknown, ageMs = 500, source = "fake-boat"): Reading => ({ value, receivedAt: NOW - ageMs, observedAt: NOW - ageMs - 50, origin: "stream", source, timestampStatus: "present" });

test("the shared stale limits agree with the alarm engine's own for every configured path", () => {
  const rules = boatRules(config);
  for (const path of Object.values(config.signalk.paths)) {
    if (!path) continue;
    const limit = maxReadingAgeMs(config, path);
    const fresh = envelopeFor(config, rules, path, { value: 1, receivedAt: NOW - limit, origin: "stream" }, NOW);
    const old = envelopeFor(config, rules, path, { value: 1, receivedAt: NOW - limit - 1, origin: "stream" }, NOW);
    assert.notEqual(fresh.quality, "stale", path + " at the limit");
    assert.equal(old.quality, "stale", path + " past the limit");
  }
});

test("snapshots age from observation and stream deltas from receipt, as readingTime does", () => {
  const rules = boatRules(config);
  const snapshot: Reading = { value: 3, receivedAt: NOW, observedAt: NOW - 25_000, origin: "snapshot" };
  assert.equal(envelopeFor(config, rules, "navigation.speedOverGround", snapshot, NOW).quality, "stale");
  assert.equal(envelopeFor(config, rules, "navigation.speedOverGround", { ...snapshot, origin: "stream" }, NOW).quality, "valid");
});

test("one rulebook: the alarm engine's limits equal the shared table for every configured path, and the HR38 file matches the shared defaults", () => {
  assert.equal(config.alarms.stale.gpsMaxAgeS, DEFAULT_GPS_MAX_AGE_S);
  assert.equal(config.alarms.stale.streamMaxAgeS, DEFAULT_STREAM_MAX_AGE_S);
  assert.equal(config.alarms.ais.staleAfterS, DEFAULT_AIS_STALE_S);
  assert.deepEqual(defaultRules(), defaultRules(config.alarms.stale));
  const rules = boatRules(config);
  let compared = 0;
  for (const path of Object.values(config.signalk.paths)) {
    const rule = path ? ruleFor(path, rules) : undefined;
    if (!path || !rule) continue;
    assert.equal(maxReadingAgeMs(config, path), rule.staleAfterMs, path);
    compared += 1;
  }
  assert.ok(compared >= 8, "compared " + compared + " configured paths");
});

test("HR38 subsystems follow the boat file: planned autopilot current, no barometer entry, GPS not recorded", () => {
  const defs = Object.fromEntries(subsystemDefs(config).map((d) => [d.id, d]));
  assert.deepEqual(Object.keys(defs), ["position", "heading", "wind", "depth", "stw", "steering", "house", "starter", "solar", "environment"]);
  assert.deepEqual(defs.steering.notFitted, [{ path: "electrical.dcload.autopilot.current", fitted: "planned", note: "Autopilot current sensor (Victron SmartShunt IP65 300 A), planned" }]);
  assert.equal(defs.environment.fitted, "unknown");
  assert.equal(defs.position.fitted, "unknown");
  assert.equal(defs.position.expected, true);
  assert.equal(defs.solar.fitted, "present");
  assert.deepEqual(defs.house.required, ["electrical.batteries.house.capacity.stateOfCharge", "electrical.batteries.house.voltage", "electrical.batteries.house.current"]);
  assert.match(defs.house.equipment, /SmartShunt/);
});

test("a boat with the autopilot current sensor fitted counts it, and absent solar is not-fitted", () => {
  const copy = structuredClone(raw);
  copy.equipment.autopilot.currentSensor.status = "present";
  copy.equipment.mppts = copy.equipment.mppts.map((m: Record<string, unknown>) => ({ ...m, status: "absent" }));
  const other = parseBoatConfig(copy);
  const defs = Object.fromEntries(subsystemDefs(other).map((d) => [d.id, d]));
  assert.deepEqual(defs.steering.notFitted, []);
  assert.ok(defs.steering.optional!.includes("electrical.dcload.autopilot.current"));
  const report = dataQualityReport(other, { readings: {}, now: NOW, simulated: true, signalkConnected: true, aisSubscribed: true, aisTargets: [] });
  assert.equal(report.subsystems.find((s) => s.id === "solar")!.state, "not-fitted");
});

test("the report rolls up live readings and never turns a missing reading into a number", () => {
  const readings: Record<string, Reading> = {
    "navigation.position": live({ latitude: 38.95, longitude: 20.74 }),
    "navigation.headingTrue": live(1.2),
    "environment.wind.angleApparent": live(0.7),
    "environment.wind.speedApparent": live(Number.NaN),
    "environment.depth.belowTransducer": live(6.2, 60_000),
    "electrical.solar.mppt1.panelPower": live(120),
  };
  const report = dataQualityReport(config, { readings, now: NOW, simulated: true, signalkConnected: true, aisSubscribed: true, aisTargets: [] });
  const s = Object.fromEntries(report.subsystems.map((x) => [x.id, x]));
  assert.equal(report.subsystems[5].id, "ais", "AIS sits after speed through water");
  assert.equal(s.position.state, "ok");
  assert.equal(s.heading.state, "ok");
  assert.equal(s.wind.state, "degraded");
  assert.match(s.wind.reason, /speedApparent: invalid, not a finite number/);
  assert.equal(s.depth.state, "down");
  assert.equal(s.stw.state, "down");
  assert.equal(s.steering.state, "down");
  assert.equal(s.solar.state, "ok");
  assert.equal(s.environment.state, "unknown");
  assert.equal(s.ais.state, "unknown");
  const depth = report.paths.find((p) => p.path === "environment.depth.belowTransducer")!;
  assert.equal(depth.quality, "stale");
  assert.equal(depth.value, null);
  assert.equal(s.steering.paths.find((p) => p.path === "electrical.dcload.autopilot.current")!.role, "not-fitted");
  const off = dataQualityReport(config, { readings, now: NOW, simulated: true, signalkConnected: false, aisSubscribed: false, aisTargets: [] });
  assert.ok(off.subsystems.every((x) => x.state === "unknown"));
});

test("GET /api/data-quality serves the report and the other alarm APIs are unchanged", async () => {
  const runner = new AlarmRunner(config, () => {});
  runner.ingest({ now: NOW, readings: { "navigation.position": { value: { latitude: 38.95, longitude: 20.74 }, receivedAt: Date.now(), origin: "stream", source: "fake-boat" } }, streamReceivedAt: Date.now(), aisTargets: [], aisSubscribed: true });
  const server = createApp({ config, runner, local: new LocalNotifier(), simulated: true, signalkConnected: () => true });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  try {
    const response = await fetch(base + "/api/data-quality");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.simulated, true);
    assert.equal(body.signalkConnected, true);
    assert.equal(body.subsystems.length, 11);
    assert.equal(body.subsystems[0].state, "ok");
    assert.equal(body.paths[0].path, "navigation.position");
    assert.equal((await fetch(base + "/api/health")).status, 200);
    assert.equal((await fetch(base + "/api/sensors")).status, 200);
  } finally {
    server.close();
  }
});
