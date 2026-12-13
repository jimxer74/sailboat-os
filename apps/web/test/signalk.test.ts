import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { startPlaybackFeed, writePlaybackSettings } from "../../../scripts/playback-feed.mjs";
import { boatBanner, connectSignalk, linkLabel, OWN_DATA_QUIET_MS, seedReadings } from "../src/signalk.ts";

test("startup snapshot fills gaps without overwriting live values or resetting their age", () => {
  const now = Date.parse("2026-12-13T10:00:00Z");
  const live = new Map([["navigation.speedOverGround", { value: 4, at: now }]]);
  const timestamp = new Date(now - 15_000).toISOString();
  seedReadings({ navigation: {
    speedOverGround: { value: 1, timestamp },
    headingTrue: { value: 0, timestamp },
    meta: { ignored: { value: 9, timestamp } },
  } }, live, now, 15_000);
  assert.deepEqual([...live], [
    ["navigation.speedOverGround", { value: 4, at: now }],
    ["navigation.headingTrue", { value: 0, at: now - 15_000 }],
  ]);
});

test("expired, undated, malformed and future snapshot readings stay unavailable", () => {
  const now = Date.parse("2026-12-13T10:00:00Z");
  for (const timestamp of [new Date(now - 15_001).toISOString(), undefined, "invalid", new Date(now + 1).toISOString()]) {
    const live = new Map();
    seedReadings({ depth: { value: 7, $source: "bench", timestamp } }, live, now, 15_000);
    assert.equal(live.size, 0);
  }
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SELF = "urn:mrn:signalk:uuid:11111111-2222-4333-8444-555555555555";

type Listener = (event: { data?: unknown }) => void;

class FakeSocket {
  listeners = new Map<string, Listener[]>();
  closed = false;
  addEventListener(type: "open" | "message" | "close", listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  emit(type: "open" | "message" | "close", event: { data?: unknown } = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  close(): void {
    this.closed = true;
    this.emit("close");
  }
}

test("a hello self plus a urn delta is our boat, and an mmsi stays a target", () => {
  const sockets: FakeSocket[] = [];
  let reconnect: (() => void) | null = null;
  const seen: { path: string; value: unknown; context?: string }[] = [];
  const hellos: string[] = [];
  connectSignalk(
    (path, value, context) => seen.push({ path, value, context }),
    () => undefined,
    {
      connect: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      schedule: (fn) => {
        reconnect = fn;
        return setTimeout(() => undefined, 0);
      },
      cancel: (id) => clearTimeout(id),
      onHello: (self) => hellos.push(self),
    },
  );
  const socket = sockets[0];
  assert.ok(socket);
  socket.emit("message", { data: JSON.stringify({ version: "2.0.0", self: SELF }) });
  socket.emit("message", {
    data: JSON.stringify({
      context: `vessels.${SELF}`,
      updates: [{ values: [{ path: "navigation.speedOverGround", value: 1.2 }] }],
    }),
  });
  socket.emit("message", {
    data: JSON.stringify({
      context: "vessels.urn:mrn:imo:mmsi:240111222",
      updates: [{ values: [{ path: "navigation.position", value: { latitude: 38.93, longitude: 20.74 } }] }],
    }),
  });
  assert.deepEqual(hellos, [SELF]);
  assert.equal(seen[0]?.context, "vessels.self");
  assert.equal(seen[0]?.path, "navigation.speedOverGround");
  assert.equal(seen[0]?.value, 1.2);
  assert.equal(seen[1]?.context, "vessels.urn:mrn:imo:mmsi:240111222");

  socket.emit("message", { data: JSON.stringify({ self: `vessels.${SELF}` }) });
  socket.emit("message", {
    data: JSON.stringify({
      context: SELF,
      updates: [{ values: [{ path: "navigation.headingTrue", value: 0.2 }] }],
    }),
  });
  assert.equal(seen[2]?.context, "vessels.self");

  socket.emit("close");
  assert.ok(reconnect);
  reconnect();
  const next = sockets[1];
  assert.ok(next);
  const other = "urn:mrn:signalk:uuid:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  next.emit("message", { data: JSON.stringify({ self: `vessels.${other}` }) });
  next.emit("message", {
    data: JSON.stringify({
      context: `vessels.${other}`,
      updates: [{ values: [{ path: "navigation.position", value: { latitude: 1, longitude: 2 } }] }],
    }),
  });
  assert.equal(seen[3]?.context, "vessels.self");
  assert.equal(seen[3]?.path, "navigation.position");
});

test("a quiet boat shows how long data has been missing, and a dead server says the link is lost", () => {
  const now = 80_000;
  assert.equal(
    boatBanner({ apiOnline: true, link: "live", now, lastOwnDeltaAt: now - 12_000, linkOpenedAt: now - 60_000 }),
    "No boat data for 12 s",
  );
  assert.equal(boatBanner({ apiOnline: true, link: "live", now, lastOwnDeltaAt: now - 1000, linkOpenedAt: now - 60_000 }), null);
  assert.equal(
    boatBanner({ apiOnline: false, link: "reconnecting", now, lastOwnDeltaAt: now - 1000, linkOpenedAt: null }),
    "Lost connection to boat server",
  );
});

test("an open socket with no own-boat delta is not labelled live", () => {
  const now = 60_000;
  assert.equal(
    linkLabel({ apiOnline: true, signalkConnected: true, link: "live", now, linkOpenedAt: now - OWN_DATA_QUIET_MS - 1, lastOwnDeltaAt: null }).text,
    "Signal K connected, no boat data",
  );
  assert.equal(
    linkLabel({ apiOnline: true, signalkConnected: true, link: "live", now, linkOpenedAt: now - 1_000, lastOwnDeltaAt: null }).text,
    "Signal K live",
  );
  assert.equal(
    linkLabel({ apiOnline: true, signalkConnected: true, link: "live", now, linkOpenedAt: now - 30_000, lastOwnDeltaAt: now - OWN_DATA_QUIET_MS - 1 }).text,
    "Signal K connected, no boat data",
  );
  assert.equal(
    linkLabel({ apiOnline: true, signalkConnected: true, link: "live", now, linkOpenedAt: now - 30_000, lastOwnDeltaAt: now - 1_000 }).text,
    "Signal K live",
  );
  assert.equal(
    linkLabel({ apiOnline: false, signalkConnected: true, link: "live", now, linkOpenedAt: now, lastOwnDeltaAt: now }).text,
    "Alarm service offline",
  );
  assert.equal(
    linkLabel({ apiOnline: true, signalkConnected: false, link: "live", now, linkOpenedAt: now, lastOwnDeltaAt: now }).text,
    "Signal K reconnecting",
  );
});

test("own-boat values from the real server keep updating past 20s", { timeout: 90_000 }, async () => {
  const feed = await startPlaybackFeed({ logPath: path.join(root, "deploy", "signalk", "hr38.log"), speed: 1 });
  const configDir = mkdtempSync(path.join(tmpdir(), "sailboat-sk-"));
  writePlaybackSettings(configDir, feed.port);
  const port = await freePort();
  const signalk = spawn(process.execPath, [path.join(root, "node_modules", "signalk-server", "bin", "signalk-server"), "--override-timestamps"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), SIGNALK_NODE_CONFIG_DIR: configDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  signalk.stdout?.on("data", (chunk: Buffer) => {
    log = `${log}${chunk}`.slice(-4000);
  });
  signalk.stderr?.on("data", (chunk: Buffer) => {
    log = `${log}${chunk}`.slice(-4000);
  });
  const seen: { path: string; at: number; context?: string }[] = [];
  let stop = () => undefined;
  try {
    await waitForHttp(`http://127.0.0.1:${port}/signalk`, 40_000);
    stop = connectSignalk(
      (path, _value, context) => {
        if (path === "navigation.position" || path === "navigation.speedOverGround") seen.push({ path, at: Date.now(), context });
      },
      () => undefined,
      { url: `ws://127.0.0.1:${port}/signalk/v1/stream?subscribe=all` },
    );
    const started = Date.now();
    while (!seen.some((item) => item.context === "vessels.self" && item.path === "navigation.position")) {
      if (Date.now() - started > 20_000) throw new Error(`no own-boat position\n${log}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const first = seen.find((item) => item.context === "vessels.self" && item.path === "navigation.position");
    await new Promise((resolve) => setTimeout(resolve, 22_000));
    const own = seen.filter((item) => item.context === "vessels.self" && item.path === "navigation.position");
    const last = own[own.length - 1];
    assert.ok(first && last);
    assert.ok(last.at - first.at > 20_000, `updates stopped after ${last.at - first.at}ms\n${log}`);
    assert.ok(Date.now() - last.at < 3_000, `last fix is ${Date.now() - last.at}ms old\n${log}`);
    assert.ok(own.length > 15, `only ${own.length} own-boat fixes`);
    assert.equal(own.every((item) => item.context === "vessels.self"), true);
    const ais = seen.filter((item) => item.context === "vessels.urn:mrn:imo:mmsi:240111222");
    assert.ok(ais.length > 0, "AIS target was swallowed as own boat");
  } finally {
    stop();
    // The child can exit while the TCP feed is closing, especially on Windows.
    const exited = signalk.exitCode === null && signalk.signalCode === null
      ? new Promise<void>((resolve) => signalk.once("exit", () => resolve()))
      : Promise.resolve();
    signalk.kill();
    await Promise.all([feed.close(), exited]);
  }
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url: string, timeoutMs: number): Promise<void> {
  const started = Date.now();
  let last = "no response";
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Signal K did not start (${last})`);
}
