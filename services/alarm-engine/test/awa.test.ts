import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { parseBoatConfig } from "@sailboat/boat-config";
import { awaConfigSchema, loadAwaFile, saveAwaFile } from "../src/awa-config.ts";
import { stepAwa, type AwaLatch } from "../src/engine.ts";
import type { World } from "../src/engine.ts";
import { AlarmRunner, type Notification } from "../src/runner.ts";
import { LocalNotifier } from "../src/notifiers.ts";
import { createApp } from "../src/server.ts";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

const config = parseBoatConfig(
  JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")),
);

const range = { enabled: true, minDeg: 30, maxDeg: 60, delayS: 10, hysteresisDeg: 3 };
const idle: AwaLatch = { outsideSince: null, alarming: false };

function deg(value: number): number {
  return (value * Math.PI) / 180;
}

test("apparent wind inside the range does not alarm", () => {
  const step = stepAwa({ config: range, awaRad: deg(45), now: 0, latch: idle });
  assert.equal(step.alarm, null);
  assert.equal(step.latch.alarming, false);
});

test("apparent wind outside the range waits for the delay, on either tack", () => {
  const pending = stepAwa({ config: range, awaRad: deg(72), now: 1_000, latch: idle });
  assert.equal(pending.alarm, null);
  assert.equal(pending.latch.outsideSince, 1_000);
  const still = stepAwa({ config: range, awaRad: deg(72), now: 10_999, latch: pending.latch });
  assert.equal(still.alarm, null);
  const raised = stepAwa({ config: range, awaRad: deg(72), now: 11_000, latch: still.latch });
  assert.equal(raised.alarm?.message, "AWA 72° outside set range 30–60°.");
  const port = stepAwa({ config: range, awaRad: deg(-72), now: 11_000, latch: still.latch });
  assert.equal(port.alarm?.message, "AWA -72° outside set range 30–60°.");
});

test("hysteresis holds the alarm until the angle is back inside the range", () => {
  const raised = stepAwa({ config: range, awaRad: deg(72), now: 20_000, latch: { outsideSince: 0, alarming: true } });
  assert.ok(raised.alarm);
  const edge = stepAwa({ config: range, awaRad: deg(58), now: 21_000, latch: raised.latch });
  assert.ok(edge.alarm);
  const cleared = stepAwa({ config: range, awaRad: deg(57), now: 22_000, latch: edge.latch });
  assert.equal(cleared.alarm, null);
  assert.equal(cleared.latch.alarming, false);
});

test("stale or disabled wind does not raise an out-of-range alarm", () => {
  const stale = stepAwa({
    config: range,
    awaRad: null,
    now: 30_000,
    latch: { outsideSince: 0, alarming: true },
  });
  assert.equal(stale.alarm, null);
  const off = stepAwa({ config: { ...range, enabled: false }, awaRad: deg(72), now: 30_000, latch: idle });
  assert.equal(off.alarm, null);
});

test("the apparent wind API rejects an inverted range and stores a valid one", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "awa-"));
  const file = path.join(dir, "awa-alarm.json");
  const local = new LocalNotifier();
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  const server = createApp({
    config,
    runner,
    local,
    simulated: true,
    signalkConnected: () => true,
    persistAwa: (next) => saveAwaFile(file, next),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await (await fetch(`${base}/api/awa`)).json()).enabled, false);
    const bad = await fetch(`${base}/api/awa`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true, minDeg: 70, maxDeg: 30, delayS: 10, hysteresisDeg: 3 }),
    });
    assert.equal(bad.status, 400);
    const saved = await fetch(`${base}/api/awa`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(range),
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).awa.enabled, true);
    assert.deepEqual(loadAwaFile(file), range);
    const parsed = awaConfigSchema.safeParse({ enabled: true, minDeg: 30, maxDeg: 60 });
    assert.equal(parsed.success && parsed.data.delayS, 10);
    assert.equal(parsed.success && parsed.data.hysteresisDeg, 3);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("the runner raises the apparent wind alarm only after the delay", () => {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (note) => notes.push(note));
  runner.setAwa(range);
  const world = (now: number, angle: number | null): Omit<World, "anchor"> => ({
    now,
    streamReceivedAt: now,
    readings: angle == null ? {} : { [config.signalk.paths.awa]: { value: angle, receivedAt: now } },
  });
  runner.ingest(world(1_000, deg(72)));
  assert.equal(runner.alarms().some((alarm) => alarm.id === "awa-range"), false);
  runner.ingest(world(11_000, deg(-72)));
  assert.equal(runner.alarms().find((alarm) => alarm.id === "awa-range")?.message, "AWA -72° outside set range 30–60°.");
  assert.equal(notes.some((note) => note.id === "awa-range" && note.kind === "raised"), true);
  runner.ingest(world(12_000, null));
  assert.equal(runner.alarms().some((alarm) => alarm.id === "awa-range"), false);
  assert.equal(notes.at(-1)?.kind, "cleared");
});
