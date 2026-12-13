import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { WebSocketServer } from "ws";
import { parseBoatConfig } from "@sailboat/boat-config";
import {
  AIS_ALARM_PRESETS,
  aisAlarmConfigSchema,
  DEFAULT_AIS_ALARM_CONFIG,
  loadAisAlarmFile,
  matchAisAlarmPreset,
  saveAisAlarmFile,
  type AisAlarmConfig,
} from "../src/ais-alarm-config.ts";
import { applyAisValue, isOwnContext, pruneAisTargets, type AisTarget, type AisTargets } from "../src/ais-targets.ts";
import {
  evaluateAisCpa,
  IDLE_AIS_CPA_LATCH,
  ownShipFromWorld,
  type AisCpaLatch,
  type OwnShip,
  type World,
} from "../src/engine.ts";
import { cpaTcpa, METERS_PER_NM } from "../src/geo.ts";
import { LocalNotifier, NtfyNotifier } from "../src/notifiers.ts";
import { AlarmRunner, type Notification } from "../src/runner.ts";
import { createApp } from "../src/server.ts";
import { SignalKClient } from "../src/signalk.ts";

const config = parseBoatConfig(
  JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")),
);
const paths = config.signalk.paths;
const KN = METERS_PER_NM / 3600;
const OWN = { latitude: 38.9, longitude: 20.5 };
const MAX_AGE = 180_000;
const armed: AisAlarmConfig = { enabled: true, ...AIS_ALARM_PRESETS.offshore };

function offset(northNm: number, eastNm: number) {
  return {
    latitude: OWN.latitude + northNm / 60,
    longitude: OWN.longitude + eastNm / (60 * Math.cos((OWN.latitude * Math.PI) / 180)),
  };
}

function target(id: string, at: number, opts: { northNm?: number; eastNm?: number; cogDeg?: number; sogKn?: number; navState?: string; name?: string } = {}): AisTarget {
  const t: AisTarget = {
    id: "vessels.urn:mrn:imo:mmsi:" + id,
    mmsi: id,
    name: opts.name,
    position: { value: offset(opts.northNm ?? 3, opts.eastNm ?? 0.3), at },
    cogRad: { value: ((opts.cogDeg ?? 180) * Math.PI) / 180, at },
    sogMps: { value: (opts.sogKn ?? 10) * KN, at },
    updatedAt: at,
  };
  if (opts.navState) t.navState = { value: opts.navState, at };
  return t;
}

const own: OwnShip = { fix: { ...OWN, cogRad: 0, sogMps: 6 * KN }, missing: [] };

function step(latch: AisCpaLatch, now: number, targets: AisTarget[], cfg = armed, ship = own) {
  return evaluateAisCpa({ config: cfg, own: ship, targets, now, targetMaxAgeMs: MAX_AGE, latch });
}

test("config defaults are off with offshore limits, and presets match the spec", () => {
  assert.equal(DEFAULT_AIS_ALARM_CONFIG.enabled, false);
  assert.deepEqual(AIS_ALARM_PRESETS.offshore, { warnCpaNm: 1, alarmCpaNm: 0.5, tcpaMin: 30, minTargetSogKn: 0.5, ignoreMooredOrAnchored: true, delayS: 10, hysteresisNm: 0.1 });
  assert.deepEqual(AIS_ALARM_PRESETS.coastal, { warnCpaNm: 0.5, alarmCpaNm: 0.25, tcpaMin: 15, minTargetSogKn: 0.5, ignoreMooredOrAnchored: true, delayS: 10, hysteresisNm: 0.05 });
  assert.equal(matchAisAlarmPreset(AIS_ALARM_PRESETS.coastal), "coastal");
  assert.equal(matchAisAlarmPreset({ ...AIS_ALARM_PRESETS.coastal, tcpaMin: 16 }), "custom");
});

test("config validation rejects inverted, zero and out-of-range limits and fills defaults", () => {
  assert.equal(aisAlarmConfigSchema.safeParse({ ...armed, alarmCpaNm: 1.5 }).success, false);
  assert.equal(aisAlarmConfigSchema.safeParse({ ...armed, alarmCpaNm: 0 }).success, false);
  assert.equal(aisAlarmConfigSchema.safeParse({ ...armed, tcpaMin: 0 }).success, false);
  assert.equal(aisAlarmConfigSchema.safeParse({ ...armed, delayS: -1 }).success, false);
  assert.equal(aisAlarmConfigSchema.safeParse({ ...armed, warnCpaNm: "1" }).success, false);
  assert.equal(aisAlarmConfigSchema.safeParse({ ...armed, alarmCpaNm: 1 }).success, true);
  const filled = aisAlarmConfigSchema.parse({ enabled: true, warnCpaNm: 1, alarmCpaNm: 0.5, tcpaMin: 20 });
  assert.equal(filled.minTargetSogKn, 0.5);
  assert.equal(filled.ignoreMooredOrAnchored, true);
  assert.equal(filled.delayS, 10);
  assert.equal(filled.hysteresisNm, 0.1);
});

test("config persists atomically and a missing or corrupt file falls back to the default", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ais-alarm-"));
  const file = path.join(dir, "nested", "ais-alarm.json");
  assert.deepEqual(loadAisAlarmFile(file), DEFAULT_AIS_ALARM_CONFIG);
  saveAisAlarmFile(file, armed);
  assert.deepEqual(loadAisAlarmFile(file), armed);
  assert.deepEqual(readdirSync(path.dirname(file)), ["ais-alarm.json"]);
  assert.equal(readFileSync(file, "utf8").includes("\r"), false);
  saveAisAlarmFile(file, { ...armed, alarmCpaNm: 3 } as AisAlarmConfig);
  assert.deepEqual(loadAisAlarmFile(file), DEFAULT_AIS_ALARM_CONFIG);
});

test("CPA math: head-on target offset 0.3 NM passes at 0.3 NM in 11.25 minutes", () => {
  const t = target("240000001", 0);
  const result = cpaTcpa(own.fix!, { ...t.position!.value, cogRad: t.cogRad!.value, sogMps: t.sogMps!.value });
  assert.ok(Math.abs(result.cpaM / METERS_PER_NM - 0.3) < 0.005);
  assert.ok(Math.abs((result.tcpaS ?? 0) / 60 - 11.25) < 0.05);
});

test("an alarm-level target waits for the delay, then raises with actionable details", () => {
  const t0 = 1_000_000;
  const first = step(IDLE_AIS_CPA_LATCH, t0, [target("240000001", t0, { name: "Aegean Star" })]);
  assert.equal(first.alarm, null);
  assert.equal(first.threats.length, 1);
  const still = step(first.latch, t0 + 9_999, [target("240000001", t0 + 9_999, { name: "Aegean Star" })]);
  assert.equal(still.alarm, null);
  const raised = step(still.latch, t0 + 10_000, [target("240000001", t0 + 10_000, { name: "Aegean Star" })]);
  assert.equal(raised.alarm?.id, "ais-cpa");
  assert.equal(raised.alarm?.severity, "alarm");
  assert.match(raised.alarm!.message, /^AIS CPA alarm: Aegean Star \(MMSI 240000001\) CPA 0\.30 NM in 11\.\d min, bearing 00\d° at 3\.0\d NM\.$/);
  assert.equal(raised.alarm?.details.mmsi, "240000001");
  assert.equal(raised.alarm?.details.cpa_nm, 0.3);
});

test("a warning escalates to alarm only after the alarm level holds for the delay", () => {
  const t0 = 0;
  let latch = IDLE_AIS_CPA_LATCH;
  // 0.8 NM CPA: warning band.
  latch = step(latch, t0, [target("1", t0, { eastNm: 0.8 })]).latch;
  const warn = step(latch, t0 + 10_000, [target("1", t0 + 10_000, { eastNm: 0.8 })]);
  assert.equal(warn.alarm?.severity, "warning");
  // Moves to 0.4 NM: alarm level, still warning until its own delay passes.
  const pending = step(warn.latch, t0 + 11_000, [target("1", t0 + 11_000, { eastNm: 0.4 })]);
  assert.equal(pending.alarm?.severity, "warning");
  const escalated = step(pending.latch, t0 + 21_000, [target("1", t0 + 21_000, { eastNm: 0.4 })]);
  assert.equal(escalated.alarm?.severity, "alarm");
});

test("hysteresis holds the alarm and the warning near their boundaries, then clears", () => {
  const latch: AisCpaLatch = { threatSince: 0, alarmSince: 0, raised: "alarm", last: null };
  const edge = step(latch, 50_000, [target("1", 50_000, { eastNm: 0.55 })]);
  assert.equal(edge.alarm?.severity, "alarm");
  const down = step(edge.latch, 51_000, [target("1", 51_000, { eastNm: 0.65 })]);
  assert.equal(down.alarm?.severity, "warning");
  const nearWarn = step(down.latch, 52_000, [target("1", 52_000, { eastNm: 1.05 })]);
  assert.equal(nearWarn.alarm?.severity, "warning");
  const cleared = step(nearWarn.latch, 53_000, [target("1", 53_000, { eastNm: 1.15 })]);
  assert.equal(cleared.alarm, null);
  assert.deepEqual(cleared.latch, IDLE_AIS_CPA_LATCH);
  // Not raised, 1.05 NM is outside the warning limit.
  assert.equal(step(IDLE_AIS_CPA_LATCH, 0, [target("1", 0, { eastNm: 1.05 })]).threats.length, 0);
});

test("stationary, moored, anchored, aground, diverging and distant-TCPA targets are filtered", () => {
  const now = 0;
  const filtered = [
    target("1", now, { sogKn: 0.3 }),
    target("2", now, { navState: "moored" }),
    target("3", now, { navState: "anchored" }),
    target("4", now, { navState: "aground" }),
    target("5", now, { northNm: -3, cogDeg: 180 }),
    target("6", now, { northNm: 12 }),
  ];
  assert.equal(step(IDLE_AIS_CPA_LATCH, now, filtered).threats.length, 0);
  const keepMoored = step(IDLE_AIS_CPA_LATCH, now, [target("2", now, { navState: "moored" })], { ...armed, ignoreMooredOrAnchored: false });
  assert.equal(keepMoored.threats.length, 1);
  const fishing = step(IDLE_AIS_CPA_LATCH, now, [target("7", now, { navState: "fishing" })]);
  assert.equal(fishing.threats.length, 1);
});

test("the worst target is reported: highest severity, then lowest CPA", () => {
  const now = 0;
  const latch: AisCpaLatch = { threatSince: -20_000, alarmSince: -20_000, raised: "alarm", last: null };
  const result = step(latch, now, [
    target("1", now, { eastNm: 0.8, name: "Far" }),
    target("2", now, { eastNm: 0.2, name: "Close" }),
    target("3", now, { eastNm: 0.4, name: "Middle" }),
  ]);
  assert.equal(result.alarm?.details.target, "Close (MMSI 2)");
  assert.equal(result.alarm?.details.threats, 3);
});

test("stale AIS fields and missing target data never count as a threat", () => {
  const now = 1_000_000;
  const old = target("1", now - MAX_AGE - 1);
  assert.equal(step(IDLE_AIS_CPA_LATCH, now, [old]).threats.length, 0);
  const partial = target("2", now);
  delete partial.cogRad;
  assert.equal(step(IDLE_AIS_CPA_LATCH, now, [partial]).threats.length, 0);
  assert.equal(step(IDLE_AIS_CPA_LATCH, now, []).alarm, null);
});

test("disabled clears; missing own data never fabricates a CPA but holds a raised alarm", () => {
  const now = 100_000;
  const t = target("1", now);
  const off = step({ threatSince: 0, alarmSince: 0, raised: "alarm", last: null }, now, [t], { ...armed, enabled: false });
  assert.equal(off.alarm, null);
  const lost: OwnShip = { fix: null, missing: ["GPS position"] };
  const idle = step(IDLE_AIS_CPA_LATCH, now, [t], armed, lost);
  assert.equal(idle.alarm, null);
  assert.equal(idle.threats.length, 0);
  const raised = step({ threatSince: 0, alarmSince: 0, raised: "alarm", last: null }, now, [t]);
  assert.equal(raised.alarm?.severity, "alarm");
  const held = step(raised.latch, now + 1_000, [t], armed, lost);
  assert.equal(held.alarm?.severity, "alarm");
  assert.match(held.alarm!.message, /own GPS position unavailable; cannot re-check/);
  assert.equal(held.alarm?.details.held, true);
  const back = step(held.latch, now + 2_000, [target("1", now + 2_000, { eastNm: 2 })]);
  assert.equal(back.alarm, null);
});

test("a raised alarm is held when the threatening target's AIS goes stale", () => {
  const t0 = 0;
  const raised = step({ threatSince: -20_000, alarmSince: -20_000, raised: "alarm", last: null }, t0, [target("1", t0, { name: "Ghost" })]);
  const later = t0 + MAX_AGE + 1_000;
  const held = step(raised.latch, later, [target("1", t0, { name: "Ghost" })]);
  assert.equal(held.alarm?.severity, "alarm");
  assert.match(held.alarm!.message, /AIS from Ghost \(MMSI 1\) lost/);
  const dropped = step(held.latch, later + 1_000, []);
  assert.equal(dropped.alarm, null);
});

function world(now: number, targets: AisTarget[], ownPatch: Partial<Record<"position" | "sog" | "cog", unknown>> = {}): Omit<World, "anchor"> {
  const values = { position: OWN, sog: 6 * KN, cog: 0, ...ownPatch };
  const readings: World["readings"] = {};
  if (values.position !== undefined) readings[paths.position] = { value: values.position, receivedAt: now, origin: "stream" };
  if (values.sog !== undefined) readings[paths.sog] = { value: values.sog, receivedAt: now, origin: "stream" };
  if (values.cog !== undefined) readings[paths.cog] = { value: values.cog, receivedAt: now, origin: "stream" };
  return { now, streamReceivedAt: now, readings, aisTargets: targets, aisSubscribed: true };
}

test("own ship needs fresh position, SOG and COG; a stopped boat does not need COG", () => {
  const now = 10_000;
  const full = ownShipFromWorld(config, { ...world(now, []), anchor: null });
  assert.ok(full.fix);
  const noCog = ownShipFromWorld(config, { ...world(now, [], { cog: undefined }), anchor: null });
  assert.deepEqual(noCog.missing, ["COG"]);
  const stopped = ownShipFromWorld(config, { ...world(now, [], { cog: undefined, sog: 0.05 }), anchor: null });
  assert.equal(stopped.fix?.sogMps, 0);
  const noGps = ownShipFromWorld(config, { ...world(now, [], { position: undefined }), anchor: null });
  assert.deepEqual(noGps.missing, ["GPS position"]);
  const stale = { ...world(now, []), anchor: null, now: now + 60_000 };
  assert.equal(ownShipFromWorld(config, stale).fix, null);
});

test("the runner raises and clears ais-cpa through the notification pipeline and ntfy", async () => {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  runner.setAisAlarm(armed);
  const t0 = Date.parse("2026-12-13T20:00:00Z");
  runner.ingest(world(t0, [target("240000001", t0, { name: "Aegean Star" })]));
  assert.equal(runner.alarms().some((a) => a.id === "ais-cpa"), false);
  runner.ingest(world(t0 + 10_000, [target("240000001", t0 + 10_000, { name: "Aegean Star" })]));
  const alarm = runner.alarms().find((a) => a.id === "ais-cpa");
  assert.equal(alarm?.severity, "alarm");
  const raised = notes.find((n) => n.id === "ais-cpa" && n.kind === "raised");
  assert.ok(raised);
  assert.equal(runner.aisAlarmStatus().targetsTracked, 1);
  assert.equal(runner.aisAlarmStatus().ownShip, "valid");
  const posts: { headers: Record<string, string>; body: string }[] = [];
  const ntfy = new NtfyNotifier("http://ntfy.local/topic", async (_url, init) => {
    posts.push({ headers: init?.headers as Record<string, string>, body: String(init?.body) });
    return new Response("", { status: 200 });
  });
  await ntfy.send(raised!);
  assert.equal(posts[0]?.headers.Priority, "5");
  assert.match(posts[0]!.body, /AIS CPA alarm: Aegean Star/);
  assert.equal(runner.acknowledge("ais-cpa"), true);
  runner.ingest(world(t0 + 20_000, [target("240000001", t0 + 20_000, { eastNm: 3 })]));
  assert.equal(runner.alarms().some((a) => a.id === "ais-cpa"), false);
  assert.equal(notes.at(-1)?.kind, "cleared");
  assert.equal(notes.at(-1)?.message, "AIS CPA cleared.");
});

test("the AIS alarm API validates, persists, applies live and reports status", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ais-api-"));
  const file = path.join(dir, "ais-alarm.json");
  const local = new LocalNotifier();
  const runner = new AlarmRunner(config, () => {});
  const server = createApp({
    config, runner, local, simulated: true, signalkConnected: () => true,
    persistAisAlarm: (next) => saveAisAlarmFile(file, next),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  try {
    assert.deepEqual(await (await fetch(base + "/api/ais-alarm")).json(), DEFAULT_AIS_ALARM_CONFIG);
    const bad = await fetch(base + "/api/ais-alarm", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...armed, alarmCpaNm: 2 }) });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /Alarm CPA/);
    const coastal = { enabled: true, ...AIS_ALARM_PRESETS.coastal };
    const saved = await fetch(base + "/api/ais-alarm", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(coastal) });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).aisAlarm, coastal);
    assert.deepEqual(runner.aisAlarmConfig, coastal);
    assert.deepEqual(loadAisAlarmFile(file), coastal);
    const status = await (await fetch(base + "/api/ais-alarm/status")).json();
    assert.equal(status.targetsTracked, 0);
    assert.equal(status.ownShip, "missing");
    const ack = await fetch(base + "/api/alarms/ais-cpa/acknowledge", { method: "POST" });
    assert.equal(ack.status, 409);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("AIS target tracking keeps per-field times, rejects bad values and our own MMSI", () => {
  const targets: AisTargets = new Map();
  const ctx = "vessels.urn:mrn:imo:mmsi:240111222";
  assert.equal(applyAisValue(targets, ctx, "navigation.position", { latitude: 38.9, longitude: 20.5 }, 1_000), true);
  assert.equal(applyAisValue(targets, ctx, "navigation.speedOverGround", null, 2_000), false);
  assert.equal(applyAisValue(targets, ctx, "navigation.courseOverGroundTrue", "x", 2_000), false);
  assert.equal(applyAisValue(targets, ctx, "", { name: "Aegean Star" }, 3_000), true);
  const t = targets.get(ctx)!;
  assert.equal(t.mmsi, "240111222");
  assert.equal(t.name, "Aegean Star");
  assert.equal(t.sogMps, undefined);
  assert.equal(t.position?.at, 1_000);
  assert.equal(applyAisValue(targets, "vessels.urn:mrn:imo:mmsi:230999999", "navigation.position", { latitude: 1, longitude: 1 }, 1_000, "230999999"), false);
  assert.equal(applyAisValue(targets, "atons.urn:mrn:imo:mmsi:992", "navigation.position", { latitude: 1, longitude: 1 }, 1_000), false);
  pruneAisTargets(targets, 700_000, 600_000);
  assert.equal(targets.size, 0);
  assert.equal(isOwnContext("vessels.urn:mrn:imo:mmsi:230999999", "vessels.urn:mrn:imo:mmsi:230999999"), true);
  assert.equal(isOwnContext("vessels.urn:mrn:imo:mmsi:230999999", "urn:mrn:imo:mmsi:230999999"), true);
  assert.equal(isOwnContext("vessels.urn:mrn:imo:mmsi:240111222", "urn:mrn:imo:mmsi:230999999"), false);
  assert.equal(isOwnContext("vessels.urn:mrn:imo:mmsi:240111222", null), true);
  assert.equal(isOwnContext(undefined, "x"), true);
});

test("Signal K client subscribes to AIS only after the hello names our vessel, and routes deltas", { timeout: 5000 }, async (t) => {
  const server = createServer((_req, res) => { res.statusCode = 404; res.end(); });
  const ws = new WebSocketServer({ server });
  const connection = once(ws, "connection");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "127.0.0.1:" + (server.address() as AddressInfo).port;
  const gotTarget = Promise.withResolvers<void>();
  const gotOwn = Promise.withResolvers<void>();
  const client = new SignalKClient({
    httpBase: "http://" + host, wsUrl: "ws://" + host, maxAgeMs: () => 20_000,
    onUpdate(snapshot) {
      if (snapshot.aisTargets.some((x) => x.position)) gotTarget.resolve();
      if (snapshot.readings["navigation.position"]) gotOwn.resolve();
    },
  });
  t.after(() => {
    client.stop();
    for (const socket of ws.clients) socket.terminate();
    ws.close();
    server.close();
    server.closeAllConnections();
  });
  client.start();
  const [socket] = await connection;
  const subscribed = new Promise<unknown>((resolve) => socket.once("message", (data) => resolve(JSON.parse(String(data)))));
  socket.send(JSON.stringify({ name: "signalk-server", self: "vessels.urn:mrn:imo:mmsi:230999999", version: "2" }));
  const sub = (await subscribed) as { context: string; subscribe: { path: string }[] };
  assert.equal(sub.context, "vessels.*");
  assert.ok(sub.subscribe.some((row) => row.path === "navigation.speedOverGround"));
  assert.equal(client.snapshot().aisSubscribed, true);
  socket.send(JSON.stringify({ context: "vessels.urn:mrn:imo:mmsi:240111222", updates: [{ values: [{ path: "navigation.position", value: { latitude: 38.95, longitude: 20.5 } }] }] }));
  socket.send(JSON.stringify({ context: "vessels.urn:mrn:imo:mmsi:230999999", updates: [{ values: [{ path: "navigation.position", value: { latitude: 38.9, longitude: 20.5 } }] }] }));
  await Promise.all([gotTarget.promise, gotOwn.promise]);
  const snap = client.snapshot();
  assert.equal(snap.aisTargets.length, 1);
  assert.equal(snap.aisTargets[0]?.mmsi, "240111222");
  assert.deepEqual(snap.readings["navigation.position"]?.value, { latitude: 38.9, longitude: 20.5 });
});
