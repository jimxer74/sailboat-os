import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { defaultRecorderConfig, loadRecorderFile, recorderConfigSchema } from "../src/config.ts";
import { Recorder, type SignalKSource } from "../src/recorder.ts";
import type { LiveReading } from "../src/sampler.ts";
import { createRecorderApp } from "../src/server.ts";
import { RecorderStore } from "../src/store.ts";

const boat = parseBoatConfig(JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")));
const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);

class FakeSignalK implements SignalKSource {
  readings = new Map<string, LiveReading>();
  connected = true;
  started: string[] | null = null;
  start(paths: readonly string[]) { this.started = [...paths]; }
  stop() { this.started = null; }
}

function setup(configText?: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "recorder-api-"));
  const configFile = path.join(dir, "recorder.json");
  if (configText) writeFileSync(configFile, configText);
  let now = T0;
  const client = new FakeSignalK();
  const recorder = new Recorder({ boat, dbFile: path.join(dir, "rec.sqlite"), configFile, simulated: true, client, now: () => now, timers: false });
  return { recorder, client, configFile, advance: (s: number) => { now += s * 1000; return now; } };
}

test("defaults come from the HR38 boat file and cover the requested groups", () => {
  const config = defaultRecorderConfig(boat);
  assert.ok(recorderConfigSchema.safeParse(config).success);
  const paths = config.paths.map((p) => p.path);
  for (const p of [
    "navigation.position", "navigation.courseOverGroundTrue", "navigation.speedOverGround", "navigation.headingTrue",
    "navigation.speedThroughWater", "environment.depth.belowTransducer", "environment.wind.angleApparent",
    "environment.wind.speedApparent", "environment.wind.angleTrueWater", "environment.wind.speedTrue",
    "environment.wind.directionTrue", "environment.outside.pressure", "steering.rudderAngle", "steering.autopilot.state",
    "electrical.batteries.house.voltage", "electrical.batteries.house.current", "electrical.batteries.house.capacity.stateOfCharge",
    "electrical.dcload.autopilot.current", "electrical.solar.*.panelPower", "navigation.attitude",
  ]) assert.ok(paths.includes(p), p);
  assert.equal(config.enabled, true);
});

test("config validation rejects bad paths, duplicates, short heartbeats and tiny retention", () => {
  const base = defaultRecorderConfig(boat);
  const bad = (change: (c: any) => void) => {
    const copy = structuredClone(base) as any;
    change(copy);
    return recorderConfigSchema.safeParse(copy).success;
  };
  assert.equal(bad((c) => { c.paths[0].path = "navigation..position"; }), false);
  assert.equal(bad((c) => { c.paths.push({ ...c.paths[0] }); }), false);
  assert.equal(bad((c) => { c.paths[0].heartbeatS = 1; c.paths[0].intervalS = 5; }), false);
  assert.equal(bad((c) => { c.retention.maxSizeMB = 0; }), false);
  assert.equal(bad((c) => { c.paths[0].deadband = -1; }), false);
  assert.equal(bad(() => {}), true);
});

test("a corrupt config file falls back to the defaults with a warning", () => {
  const loaded = loadRecorderFile(path.join(mkdtempSync(path.join(tmpdir(), "rc-")), "none.json"), boat);
  assert.equal(loaded.warning, null);
  const { recorder } = setup("{ not json");
  assert.match(recorder.configWarning ?? "", /not JSON/);
});

test("the API serves status, history with downsampling, export, and validated config changes", async () => {
  const { recorder, client, configFile, advance } = setup();
  recorder.start();
  assert.ok(client.started?.includes("navigation.speedOverGround"));
  for (let s = 0; s < 120; s++) {
    const now = advance(1);
    client.readings.set("navigation.speedOverGround", { value: 2 + (s % 30) / 10, source: "fake-boat", observedAt: now, receivedAt: now });
    recorder.tick();
    if (s % 5 === 4) recorder.flush();
  }
  const server = createRecorderApp(recorder);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  try {
    const status = await (await fetch(base + "/api/recorder/status")).json();
    assert.equal(status.enabled, true);
    assert.equal(status.state, "recording");
    assert.ok(status.database.diskBytes > 0);
    const sog = status.paths.find((p: any) => p.path === "navigation.speedOverGround");
    assert.equal(sog.quality, "valid");
    const depth = status.paths.find((p: any) => p.path === "environment.depth.belowTransducer");
    assert.equal(depth.quality, "missing");
    assert.ok(depth.gapSinceMs != null);
    assert.ok(status.paths.some((p: any) => p.path === "electrical.solar.*.panelPower" && p.note));

    const raw = await (await fetch(base + "/api/history?path=navigation.speedOverGround&from=" + T0 + "&to=" + (T0 + 200_000))).json();
    assert.ok(raw.samples.length >= 10);
    assert.ok(raw.samples.every((s: any) => s.quality === "valid" && typeof s.value === "number"));
    const minute = await (await fetch(base + "/api/history?path=navigation.speedOverGround&from=" + new Date(T0).toISOString() + "&to=" + (T0 + 120_000) + "&resolution=60")).json();
    assert.equal(minute.buckets.length, 2);
    assert.ok(minute.buckets[0].mean > 2 && minute.buckets[0].max <= 4.9);
    const missing = await (await fetch(base + "/api/history?path=environment.depth.belowTransducer&from=" + T0 + "&to=" + (T0 + 200_000))).json();
    assert.equal(missing.samples[0].quality, "missing");
    assert.equal(missing.samples[0].value, null);
    assert.equal(missing.gaps[0].reason, "missing");

    assert.equal((await fetch(base + "/api/history")).status, 400);
    assert.equal((await fetch(base + "/api/history?path=a&from=10&to=5")).status, 400);
    assert.equal((await fetch(base + "/api/history?path=a&from=0&to=999999999999&resolution=1")).status, 400, "too many buckets");

    const csv = await (await fetch(base + "/api/history/export?format=csv&paths=navigation.*&from=" + T0 + "&to=" + (T0 + 200_000))).text();
    assert.ok(csv.startsWith("record,path,"));
    assert.ok(csv.split("\n").slice(1).filter(Boolean).every((line) => line.includes("navigation.")));
    const jsonl = await (await fetch(base + "/api/history/export?from=" + T0 + "&to=" + (T0 + 200_000))).text();
    assert.equal(JSON.parse(jsonl.split("\n")[0]).type, "meta");

    const invalid = await fetch(base + "/api/recorder/config", { method: "PUT", body: JSON.stringify({ enabled: true }) });
    assert.equal(invalid.status, 400);
    const next = { ...recorder.config, enabled: false };
    const saved = await fetch(base + "/api/recorder/config", { method: "PUT", body: JSON.stringify(next) });
    assert.equal(saved.status, 200);
    assert.equal(JSON.parse(readFileSync(configFile, "utf8")).enabled, false, "saved to the file");
    const off = await (await fetch(base + "/api/recorder/status")).json();
    assert.equal(off.state, "disabled");
    assert.equal(client.started, null, "switched off, the Signal K connection is closed");
    const history = await (await fetch(base + "/api/history?path=navigation.speedOverGround&from=" + T0 + "&to=" + (T0 + 200_000))).json();
    assert.ok(history.samples.length >= 10, "history stays readable while off");
  } finally {
    server.close();
    recorder.close();
  }
});

test("a write failure does not throw out of the recorder; rows wait and are written when the disk recovers", () => {
  const { recorder, client, advance } = setup();
  recorder.start();
  const store = recorder.database;
  const original = store.write.bind(store);
  let fail = true;
  store.write = (...args) => {
    if (fail) throw new Error("SQLITE_FULL: database or disk is full");
    return original(...args);
  };
  const now = advance(1);
  client.readings.set("navigation.speedOverGround", { value: 3, source: "x", observedAt: now, receivedAt: now });
  recorder.tick();
  assert.doesNotThrow(() => recorder.flush());
  assert.equal(recorder.state, "error");
  assert.match(recorder.lastError ?? "", /disk is full/);
  assert.ok(recorder.status().rowsPending > 0);
  fail = false;
  recorder.flush();
  assert.equal(recorder.state, "recording");
  assert.equal(recorder.status().rowsPending, 0);
  recorder.close();
});

test("a clean stop closes the session and its gaps", () => {
  const { recorder, advance } = setup();
  recorder.start();
  advance(1);
  recorder.tick();
  recorder.flush();
  const file = recorder.status().database.file;
  recorder.close();
  const { recovery, store } = awaitOpen(file);
  assert.equal(recovery.uncleanSessions, 0);
  assert.ok(store.gaps(0, 1e15).every((g) => g.end != null));
  store.close();
});

function awaitOpen(file: string) {
  return RecorderStore.open(file, { now: T0 + 10_000 });
}
