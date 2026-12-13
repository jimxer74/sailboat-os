import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { LocalNotifier } from "../src/notifiers.ts";
import { AlarmRunner } from "../src/runner.ts";
import { createApp } from "../src/server.ts";

const config = parseBoatConfig(
  JSON.parse(
    readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8"),
  ),
);

async function listen() {
  const local = new LocalNotifier();
  const runner = new AlarmRunner(config, (notification) => {
    void local.send(notification);
  });
  const server = createApp({
    config,
    runner,
    local,
    simulated: true,
    signalkConnected: () => true,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  return {
    runner,
    base: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

test("sensor diagnostics separate receipt age, source clock and value quality", async (t) => {
  const app = await listen();
  t.after(app.close);
  const now = Date.now();
  const paths = config.signalk.paths;
  app.runner.ingest({
    now, streamReceivedAt: now,
    readings: {
      [paths.position]: { value: { latitude: 200, longitude: 0 }, origin: "stream", receivedAt: now,
        observedAt: now - 60_000, source: "gps.1", timestampStatus: "present" },
      [paths.houseSoc]: { value: 0, origin: "snapshot", receivedAt: now - 10_000, observedAt: now - 21_000,
        timestampStatus: "present" },
      [paths.bilgeFloat]: { value: false, receivedAt: now, origin: "stream" },
      "other.path": { value: 42, receivedAt: now },
    },
  });
  const response = await fetch(app.base + "/api/sensors");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(body.simulated, true);
  assert.equal(body.signalkConnected, true);
  assert.equal(body.sensors.length, Object.keys(paths).length);
  const byAlias = Object.fromEntries(body.sensors.map(s => [s.alias, s]));
  assert.equal(byAlias.position.source, "gps.1");
  assert.equal(byAlias.position.clockDifferenceMs, 60_000);
  assert.equal(byAlias.position.freshness, "fresh");
  assert.equal(byAlias.position.valueStatus, "invalid");
  assert.equal(byAlias.position.ageMs, body.generatedAt - now);
  assert.equal("value" in byAlias.position, false);
  assert.equal(byAlias.houseSoc.freshness, "stale");
  assert.equal(byAlias.houseSoc.valueStatus, "valid");
  assert.equal(byAlias.bilgeFloat.valueStatus, "valid");
  assert.equal(byAlias.depth.freshness, "missing");
  assert.equal(byAlias.depth.clockDifferenceMs, null);
});

test("anchor watch rejects rode longer than the boat carries and accepts a drop", async () => {
  const app = await listen();
  try {
    const health = await fetch(`${app.base}/api/health`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.boatId, "hr38");
    assert.equal(healthBody.components.alarm.status, "up");
    assert.equal(healthBody.components.signalk.status, "up");
    assert.ok(healthBody.components.feed);
    assert.ok(healthBody.components.notifier);

    const tooMuch = await fetch(`${app.base}/api/anchor`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ latitude: 37.7, longitude: 23.4, rodeOut_m: 200 }),
    });
    assert.equal(tooMuch.status, 400);

    const set = await fetch(`${app.base}/api/anchor`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ latitude: 37.7, longitude: 23.4, rodeOut_m: 25 }),
    });
    assert.equal(set.status, 200);
    const body = await set.json();
    assert.equal(body.anchor.set, true);
    assert.equal(body.anchor.rodeOut_m, 25);
    assert.equal(body.simulated, true);
    assert.equal(body.maxRode_m, 90);

    const idle = await fetch(`${app.base}/api/alarms/bilge-float/acknowledge`, { method: "POST" });
    assert.equal(idle.status, 409);

    const cleared = await fetch(`${app.base}/api/anchor`, { method: "DELETE" });
    assert.equal((await cleared.json()).anchor.set, false);
  } finally {
    await app.close();
  }
});

test("an active alarm can be acknowledged", async () => {
  const app = await listen();
  try {
    app.runner.ingest({
      now: Date.now(),
      streamReceivedAt: Date.now(),
      readings: {
        [config.signalk.paths.bilgeFloat]: { value: 1, receivedAt: Date.now() },
        [config.signalk.paths.position]: {
          value: { latitude: 37.7, longitude: 23.4 },
          receivedAt: Date.now(),
        },
      },
    });
    const ack = await fetch(`${app.base}/api/alarms/bilge-float/acknowledge`, { method: "POST" });
    assert.equal(ack.status, 200);
    const body = await ack.json();
    assert.equal(body.alarms[0].id, "bilge-float");
    assert.equal(body.alarms[0].acknowledged, true);
  } finally {
    await app.close();
  }
});
