import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { seedSnapshot, SignalKClient, updateMetadata } from "../src/signalk.ts";
import { readingTime, type Reading } from "../src/engine.ts";

test("timestamp quality distinguishes missing, ambiguous, malformed and future times", () => {
  const now = Date.parse("2026-12-13T10:00:00Z");
  assert.equal(updateMetadata({}, now).timestampStatus, "missing");
  for (const timestamp of ["bad", "2026-12-13T10:00:00", "2026-02-30T00:00:00Z", 123]) {
    assert.equal(updateMetadata({ timestamp }, now).timestampStatus, "invalid");
  }
  const future = updateMetadata({ timestamp: "2026-12-13T12:00:01+02:00", source: { label: "gps" } }, now);
  assert.equal(future.timestampStatus, "future");
  assert.equal(future.observedAt, now + 1000);
  assert.equal(future.source, "gps");
  assert.equal(readingTime({ ...future, value: 0, origin: "stream" }), now);
});

test("flattens a Signal K full model without walking meta", () => {
  const now = Date.parse("2026-06-21T09:00:15.000Z");
  const flat: Record<string, Reading> = {};
  seedSnapshot({
    navigation: {
      position: {
        value: { latitude: 37.7, longitude: 23.4 },
        timestamp: "2026-06-21T09:00:00.000Z",
        $source: "nmea",
      },
    },
    electrical: {
      batteries: {
        house: {
          capacity: {
            stateOfCharge: { value: 0.82, $source: "shunt", timestamp: new Date(now).toISOString() },
          },
        },
      },
    },
    meta: { should: { value: 1, timestamp: new Date(now).toISOString() } },
  }, flat, now, () => 15_000);
  assert.deepEqual(flat["navigation.position"], {
    value: { latitude: 37.7, longitude: 23.4 }, observedAt: now - 15_000, receivedAt: now,
    origin: "snapshot", source: "nmea", timestampStatus: "present",
  });
  assert.equal(flat["electrical.batteries.house.capacity.stateOfCharge"]?.value, 0.82);
  assert.equal(flat["meta.should"], undefined);
});

test("snapshot rejects unknown ages and uses separate GPS and stream limits", () => {
  const now = Date.now();
  const timestamp = new Date(now - 15_001).toISOString();
  const readings: Record<string, Reading> = {};
  seedSnapshot({
    position: { value: 1, timestamp },
    battery: { value: 0, timestamp },
    expired: { value: 2, timestamp: new Date(now - 20_001).toISOString() },
    absent: { value: 3, $source: "bench" },
    invalid: { value: 4, timestamp: "bad" },
    future: { value: 5, timestamp: new Date(now + 1).toISOString() },
  }, readings, now, path => path === "position" ? 15_000 : 20_000);
  assert.deepEqual(Object.keys(readings), ["battery"]);
  assert.equal(readings.battery?.value, 0);
});

test("live updates start during a slow snapshot and retain priority", { timeout: 5000 }, async (t) => {
  const server = createServer();
  const ws = new WebSocketServer({ server });
  const request = once(server, "request");
  const connection = once(ws, "connection");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const host = "127.0.0.1:" + address.port;
  const live = Promise.withResolvers<void>();
  const seeded = Promise.withResolvers<void>();
  const client = new SignalKClient({
    httpBase: "http://" + host, wsUrl: "ws://" + host, maxAgeMs: () => 20_000,
    onUpdate(snapshot) {
      if (snapshot.readings.speed) live.resolve();
      if (snapshot.readings.depth) seeded.resolve();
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
  const [[, response], [socket]] = await Promise.all([request, connection]);
  assert.equal(client.snapshot().streamReceivedAt, null);
  const replayTime = "2021-01-01T00:00:00Z";
  socket.send(JSON.stringify({ updates: [
    { $source: "bench.1", source: { label: "bench" }, timestamp: replayTime,
      values: [{ path: "speed", value: 4 }, { path: "heading", value: 0 }] },
    { source: "other", values: [{ path: "wind", value: 2 }] },
  ] }));
  await live.promise;
  const first = client.snapshot().streamReceivedAt;
  assert.ok(first);
  const { speed, heading, wind } = client.snapshot().readings;
  assert.equal(speed.source, "bench.1");
  assert.equal(heading.source, speed.source);
  assert.equal(speed.observedAt, Date.parse(replayTime));
  assert.equal(readingTime(speed), first);
  assert.equal(wind.source, "other");
  assert.equal(wind.timestampStatus, "missing");
  assert.equal(wind.observedAt, undefined);
  const timestamp = new Date(first - 1000).toISOString();
  response.end(JSON.stringify({ speed: { value: 1, timestamp }, depth: { value: 7, timestamp } }));
  await seeded.promise;
  assert.equal(client.snapshot().readings.speed?.value, 4);
  assert.equal(client.snapshot().readings.depth?.observedAt, first - 1000);
  assert.equal(client.snapshot().streamReceivedAt, first);
});
