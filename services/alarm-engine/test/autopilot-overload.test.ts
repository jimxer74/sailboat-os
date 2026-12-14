import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import {
  AUTOPILOT_CURRENT_CEILING_A,
  autopilotOverloadConfigSchema,
  DEFAULT_AUTOPILOT_OVERLOAD_CONFIG,
  loadAutopilotOverloadFile,
  saveAutopilotOverloadFile,
  type AutopilotOverloadConfig,
} from "../src/autopilot-overload-config.ts";
import {
  IDLE_AUTOPILOT_OVERLOAD_LATCH,
  stepAutopilotOverload,
  windowMean,
  type AutopilotOverloadLatch,
} from "../src/autopilot-overload.ts";
import type { Reading, World } from "../src/engine.ts";
import { LocalNotifier } from "../src/notifiers.ts";
import { AlarmRunner, type Notification } from "../src/runner.ts";
import { createApp } from "../src/server.ts";

const boat = JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8"));
const config = parseBoatConfig(boat);
const PATH = "electrical.dcload.autopilot.current";
const armed: AutopilotOverloadConfig = { ...DEFAULT_AUTOPILOT_OVERLOAD_CONFIG, enabled: true };
const T0 = 1_000_000_000;

const reading = (value: unknown, at: number): Reading => ({ value, receivedAt: at, origin: "stream" });

type Out = ReturnType<typeof stepAutopilotOverload>;

/** One reading per second from fromS to toS inclusive, each fed at its own time. */
function run(latch: AutopilotOverloadLatch, fromS: number, toS: number, value: (tS: number) => unknown, cfg = armed): Out {
  let out: Out | null = null;
  let l = latch;
  for (let t = fromS; t <= toS; t++) {
    out = stepAutopilotOverload({ config: cfg, path: PATH, reading: reading(value(t), T0 + t * 1000), now: T0 + t * 1000, latch: l });
    l = out.latch;
  }
  return out as Out;
}

test("defaults are off, come from the Type 1 drive figures and stay under the ACU-200 ceiling", () => {
  assert.equal(DEFAULT_AUTOPILOT_OVERLOAD_CONFIG.enabled, false);
  assert.equal(AUTOPILOT_CURRENT_CEILING_A, 15);
  assert.equal(DEFAULT_AUTOPILOT_OVERLOAD_CONFIG.meanWindowS, 30);
  // Highest published figures: 36 W / 12 V = 3 A motor, 0.3 A ACU standby, 2 A clutch output = 5.3 A.
  const highestPublished = 36 / 12 + 0.3 + 2;
  assert.ok(DEFAULT_AUTOPILOT_OVERLOAD_CONFIG.warnA > highestPublished);
  assert.ok(DEFAULT_AUTOPILOT_OVERLOAD_CONFIG.alarmA > DEFAULT_AUTOPILOT_OVERLOAD_CONFIG.warnA);
  assert.ok(DEFAULT_AUTOPILOT_OVERLOAD_CONFIG.alarmA < AUTOPILOT_CURRENT_CEILING_A);
  assert.deepEqual(autopilotOverloadConfigSchema.parse(DEFAULT_AUTOPILOT_OVERLOAD_CONFIG), DEFAULT_AUTOPILOT_OVERLOAD_CONFIG);
});

test("config validation rejects inverted, zero and over-ceiling limits and fills defaults", () => {
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, alarmA: 5 }).success, false);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, alarmA: 6 }).success, false);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, warnA: 0 }).success, false);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, alarmA: 16 }).success, false);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, alarmA: 15 }).success, true);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, meanWindowS: 1 }).success, false);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, clearRatio: 0.2 }).success, false);
  assert.equal(autopilotOverloadConfigSchema.safeParse({ ...armed, warnA: "6" }).success, false);
  const filled = autopilotOverloadConfigSchema.parse({ enabled: true, warnA: 6, alarmA: 10 });
  assert.deepEqual({ ...filled }, { ...DEFAULT_AUTOPILOT_OVERLOAD_CONFIG, enabled: true });
});

test("config persists atomically and a missing or corrupt file falls back to the default", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ap-overload-"));
  const file = path.join(dir, "nested", "autopilot-overload.json");
  assert.deepEqual(loadAutopilotOverloadFile(file), DEFAULT_AUTOPILOT_OVERLOAD_CONFIG);
  saveAutopilotOverloadFile(file, armed);
  assert.deepEqual(loadAutopilotOverloadFile(file), armed);
  assert.deepEqual(readdirSync(path.dirname(file)), ["autopilot-overload.json"]);
  assert.equal(readFileSync(file, "utf8").includes("\r"), false);
  saveAutopilotOverloadFile(file, { ...armed, alarmA: 99 } as AutopilotOverloadConfig);
  assert.deepEqual(loadAutopilotOverloadFile(file), DEFAULT_AUTOPILOT_OVERLOAD_CONFIG);
});

test("disabled, or with no path configured, evaluates nothing and says why", () => {
  const off = stepAutopilotOverload({ config: DEFAULT_AUTOPILOT_OVERLOAD_CONFIG, path: PATH, reading: reading(14, T0), now: T0, latch: IDLE_AUTOPILOT_OVERLOAD_LATCH });
  assert.equal(off.alarm, null);
  assert.equal(off.status.state, "disabled");
  for (const p of [undefined, null, ""]) {
    const none = stepAutopilotOverload({ config: armed, path: p, reading: reading(14, T0), now: T0, latch: IDLE_AUTOPILOT_OVERLOAD_LATCH });
    assert.equal(none.alarm, null);
    assert.equal(none.status.state, "not-configured");
    assert.equal(none.status.configured, false);
  }
});

test("no data ever arrived: awaiting-data, nothing raised, nothing coerced to zero", () => {
  const out = stepAutopilotOverload({ config: armed, path: PATH, reading: undefined, now: T0, latch: IDLE_AUTOPILOT_OVERLOAD_LATCH });
  assert.equal(out.alarm, null);
  assert.equal(out.status.state, "awaiting-data");
  assert.equal(out.status.meanA, null);
  assert.equal(out.status.latestA, null);
  assert.equal(out.latch.everReceived, false);
});

test("the mean is over 30 s: a brief motor-start peak does not raise", () => {
  const out = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 900, (t) => (t % 120 < 5 ? 14 : 2));
  assert.equal(out.alarm, null);
  assert.equal(out.status.state, "valid");
  assert.ok((out.status.meanA as number) < 6);
  // The window mean itself: 5 s at 14 A and 25 s at 2 A.
  const samples = Array.from({ length: 31 }, (_, i) => ({ at: i * 1000, value: i >= 25 ? 14 : 2 }));
  const w = windowMean(samples, 30_000, 30_000, 15_000);
  assert.ok(w.mean != null && w.mean > 3.9 && w.mean < 4.1, "mean " + w.mean);
  assert.ok(w.coverage > 0.95);
});

test("a warning raises only after the limit holds for its time, then an alarm after its own time", () => {
  let out = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 60, () => 2);
  assert.equal(out.alarm, null);
  // 7 A: above the 6 A warning limit, under the 10 A alarm limit. The 30 s mean reaches 7 A at 90 s.
  out = run(out.latch, 61, 60 + 300 + 20, () => 7);
  assert.equal(out.alarm, null, "warning time not yet served");
  out = run(out.latch, 60 + 300 + 21, 60 + 300 + 40, () => 7);
  assert.equal(out.alarm?.id, "autopilot-overload");
  assert.equal(out.alarm?.severity, "warning");
  assert.match(out.alarm!.message, /^Autopilot overload warning: 30 s mean 7\.0 A at or above 6 A for 300 s\.$/);
  assert.equal(out.alarm?.details.limit_A, 6);
  assert.equal(out.status.severity, "warning");
  // 12 A: the alarm limit must hold 60 s of its own.
  const base = 60 + 300 + 41;
  out = run(out.latch, base, base + 30, () => 12);
  assert.equal(out.alarm?.severity, "warning", "mean still climbing or alarm time not served");
  out = run(out.latch, base + 31, base + 31 + 90, () => 12);
  assert.equal(out.alarm?.severity, "alarm");
  assert.match(out.alarm!.message, /^Autopilot overload alarm: 30 s mean 12\.0 A at or above 10 A for 60 s\.$/);
});

test("dropping below the limit before its time is served restarts the timer", () => {
  let out = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 280, () => 7.5);
  assert.equal(out.alarm, null);
  out = run(out.latch, 281, 330, () => 2);
  assert.equal(out.latch.warnSince, null);
  out = run(out.latch, 331, 331 + 290, () => 7.5);
  assert.equal(out.alarm, null, "the 300 s start over after the dip");
});

test("hysteresis: a raised alarm stays above 90 percent of its limit and clears only after the clear time", () => {
  const fast: AutopilotOverloadConfig = { ...armed, warnForS: 0, alarmForS: 0, clearAfterS: 60 };
  let out = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 120, () => 7, fast);
  assert.equal(out.alarm?.severity, "warning");
  // 5.6 A is below 6 A but above 0.9 x 6 A = 5.4 A, so the warning holds indefinitely.
  out = run(out.latch, 121, 400, () => 5.6, fast);
  assert.equal(out.alarm?.severity, "warning");
  // 5 A is below 5.4 A. It must stay below for 60 s.
  out = run(out.latch, 401, 401 + 65, () => 5, fast);
  assert.equal(out.alarm?.severity, "warning", "the mean is still falling or the clear time is not served");
  out = run(out.latch, 401 + 66, 401 + 100, () => 5, fast);
  assert.equal(out.alarm, null);
  assert.equal(out.status.severity, null);
});

test("an alarm that eases to the warning band steps down to a warning after the clear time", () => {
  const fast: AutopilotOverloadConfig = { ...armed, warnForS: 0, alarmForS: 0, clearAfterS: 30 };
  let out = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 100, () => 12, fast);
  assert.equal(out.alarm?.severity, "alarm");
  out = run(out.latch, 101, 160, () => 7, fast);
  assert.equal(out.alarm?.severity, "warning");
});

test("stale data holds a raised alarm, never clears it and raises nothing new", () => {
  const fast: AutopilotOverloadConfig = { ...armed, warnForS: 0, alarmForS: 0 };
  const raised = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 100, () => 12, fast);
  assert.equal(raised.alarm?.severity, "alarm");
  const lastAt = T0 + 100_000;
  // No new reading for an hour, then the same old reading is seen as stale.
  for (const ageS of [16, 60, 3600]) {
    const out = stepAutopilotOverload({ config: fast, path: PATH, reading: reading(12, lastAt), now: lastAt + ageS * 1000, latch: raised.latch });
    assert.equal(out.status.state, "stale");
    assert.equal(out.status.held, true);
    assert.equal(out.alarm?.severity, "alarm");
    assert.equal(out.alarm?.id, "autopilot-overload");
    assert.equal(out.alarm?.details.held, true);
    assert.match(out.alarm!.message, /autopilot current is stale; cannot re-check/);
  }
  // Stale does not raise either, even when the stale value is high.
  const cold = stepAutopilotOverload({ config: fast, path: PATH, reading: reading(14, T0), now: T0 + 3600_000, latch: IDLE_AUTOPILOT_OVERLOAD_LATCH });
  assert.equal(cold.alarm, null);
  assert.equal(cold.status.state, "stale");
  // Missing, null and invalid readings also hold, and are never read as 0 A.
  for (const [r, state] of [[undefined, "missing"], [reading(null, lastAt + 1000), "missing"], [reading("12", lastAt + 1000), "invalid"], [reading(Number.NaN, lastAt + 1000), "invalid"]] as [Reading | undefined, string][]) {
    const out = stepAutopilotOverload({ config: fast, path: PATH, reading: r, now: lastAt + 1000, latch: raised.latch });
    assert.equal(out.status.state, state);
    assert.equal(out.alarm?.severity, "alarm", state);
    assert.equal(out.status.meanA, null);
    assert.equal(out.status.latestA, null);
  }
  // A future-dated reading is invalid, not fresh.
  const future = stepAutopilotOverload({ config: fast, path: PATH, reading: reading(2, lastAt + 60_000), now: lastAt + 1000, latch: raised.latch });
  assert.equal(future.status.state, "invalid");
  assert.equal(future.alarm?.severity, "alarm");
});

test("after stale data returns fresh and low, the alarm clears only through the normal clear time", () => {
  const fast: AutopilotOverloadConfig = { ...armed, warnForS: 0, alarmForS: 0, clearAfterS: 45 };
  const raised = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 100, () => 12, fast);
  const stale = stepAutopilotOverload({ config: fast, path: PATH, reading: reading(12, T0 + 100_000), now: T0 + 400_000, latch: raised.latch });
  assert.equal(stale.alarm?.severity, "alarm");
  // Fresh, low readings resume. The window is not covered at first, so the alarm is held.
  let out = run(stale.latch, 400, 405, () => 1, fast);
  assert.equal(out.alarm?.severity, "alarm");
  out = run(out.latch, 406, 450, () => 1, fast);
  assert.equal(out.alarm?.severity, "alarm", "clear time not yet served");
  out = run(out.latch, 451, 520, () => 1, fast);
  assert.equal(out.alarm, null);
});

test("the sign of the shunt reading does not matter by default", () => {
  const out = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 400, () => -7);
  assert.equal(out.alarm?.severity, "warning");
  const signed = run(IDLE_AUTOPILOT_OVERLOAD_LATCH, 0, 400, () => -7, { ...armed, useMagnitude: false });
  assert.equal(signed.alarm, null);
});

test("the runner raises, notifies and clears autopilot-overload, and an unconfigured path never raises", () => {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  runner.setAutopilotOverload({ ...armed, warnForS: 0, alarmForS: 0, clearAfterS: 10 });
  const world = (tS: number, value: unknown): Omit<World, "anchor"> => ({
    now: T0 + tS * 1000,
    streamReceivedAt: T0 + tS * 1000,
    readings: { [PATH]: reading(value, T0 + tS * 1000) },
  });
  for (let t = 0; t <= 60; t++) runner.ingest(world(t, 12));
  const alarm = runner.alarms().find((a) => a.id === "autopilot-overload");
  assert.equal(alarm?.severity, "alarm");
  assert.equal(notes.filter((n) => n.id === "autopilot-overload" && n.kind === "raised").length, 1);
  assert.equal(runner.autopilotOverloadStatus().state, "valid");
  assert.equal(runner.acknowledge("autopilot-overload"), true);
  assert.equal(runner.isAcknowledged("autopilot-overload"), true);
  for (let t = 61; t <= 140; t++) runner.ingest(world(t, 1));
  assert.equal(runner.alarms().some((a) => a.id === "autopilot-overload"), false);
  assert.equal(notes.at(-1)?.kind, "cleared");
  assert.equal(notes.at(-1)?.id, "autopilot-overload");

  // A boat file with no path: the rule is disabled however high the current is.
  const noPath = structuredClone(boat);
  delete noPath.signalk.paths.autopilotCurrent;
  const bare = new AlarmRunner(parseBoatConfig(noPath), () => undefined);
  bare.setAutopilotOverload({ ...armed, warnForS: 0, alarmForS: 0 });
  for (let t = 0; t <= 60; t++) bare.ingest(world(t, 14));
  assert.equal(bare.alarms().some((a) => a.id === "autopilot-overload"), false);
  assert.equal(bare.autopilotOverloadStatus().state, "not-configured");
});

test("the runner holds the alarm through a Signal K outage and keeps ticking on stale data", () => {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  runner.setAutopilotOverload({ ...armed, warnForS: 0, alarmForS: 0 });
  for (let t = 0; t <= 60; t++) {
    runner.ingest({ now: T0 + t * 1000, streamReceivedAt: T0 + t * 1000, readings: { [PATH]: reading(12, T0 + t * 1000) } });
  }
  assert.equal(runner.alarms().find((a) => a.id === "autopilot-overload")?.severity, "alarm");
  // The stream goes quiet. The one-second tick keeps evaluating on the old reading.
  for (let t = 61; t <= 600; t += 10) {
    runner.ingest({ now: T0 + t * 1000, streamReceivedAt: T0 + 60_000, readings: { [PATH]: reading(12, T0 + 60_000) } });
  }
  const held = runner.alarms().find((a) => a.id === "autopilot-overload");
  assert.equal(held?.severity, "alarm");
  assert.equal(held?.details.held, true);
  assert.equal(notes.some((n) => n.id === "autopilot-overload" && n.kind === "cleared"), false);
});

test("the API validates, persists, applies live and reports status", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ap-overload-api-"));
  const file = path.join(dir, "autopilot-overload.json");
  const runner = new AlarmRunner(config, () => undefined);
  const server = createApp({
    config,
    runner,
    local: new LocalNotifier(),
    simulated: true,
    signalkConnected: () => true,
    persistAutopilotOverload: (next) => saveAutopilotOverloadFile(file, next),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const put = (body: unknown) => fetch(base + "/api/autopilot-overload", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(base + "/api/autopilot-overload")).json(), DEFAULT_AUTOPILOT_OVERLOAD_CONFIG);
    assert.equal((await put({ ...armed, alarmA: 4 })).status, 400);
    assert.equal((await put({ ...armed, alarmA: 20 })).status, 400);
    const saved = await put({ ...armed, warnA: 5, alarmA: 9 });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).autopilotOverload.alarmA, 9);
    assert.equal(loadAutopilotOverloadFile(file).warnA, 5);
    assert.equal(runner.autopilotOverloadConfig.alarmA, 9);
    const status = await (await fetch(base + "/api/autopilot-overload/status")).json();
    assert.equal(status.enabled, true);
    assert.equal(status.configured, true);
    assert.equal(status.path, PATH);
    assert.equal(status.state, "awaiting-data");
    assert.equal(status.meanA, null);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("isolation: the rule is pure and reaches into no UI, Watchkeeper, network, clock or model", () => {
  const dir = new URL("../src/", import.meta.url);
  for (const name of ["autopilot-overload.ts", "autopilot-overload-config.ts"]) {
    const text = readFileSync(new URL(name, dir), "utf8");
    assert.equal(/apps\/web|watchkeeper|helm-load|voyage/i.test(text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), false, name + " imports nothing from the web app");
    assert.equal(/fetch\(|WebSocket|XMLHttpRequest|ntfy|openai|anthropic|\bllm\b|Date\.now|new Date\(|setTimeout|setInterval|Math\.random|process\.env/i.test(text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), false, name + " has no network, clock, timer, randomness or model");
  }
  const rule = readFileSync(new URL("autopilot-overload.ts", dir), "utf8");
  assert.equal(/node:fs|node:net|node:http/.test(rule), false, "the rule does no I/O at all");
  const imports = [...rule.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ["./autopilot-overload-config.js", "./engine.js", "./values.js"]);
  // Nothing in the engine reads the Watchkeeper or the advisory helm monitor.
  for (const name of ["engine.ts", "runner.ts", "server.ts", "index.ts"]) {
    assert.equal(/helm-load|watchkeeper/i.test(readFileSync(new URL(name, dir), "utf8")), false, name);
  }
});
