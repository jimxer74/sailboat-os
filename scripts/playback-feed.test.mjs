import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadPlayback, parsePlayback, startPlaybackFeed, takeDue, writePlaybackSettings } from "./playback-feed.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const logPath = path.join(root, "deploy", "signalk", "hr38.log");

test("the playback schedule wraps without a gap and stamps wall-clock time", () => {
  const playback = loadPlayback(logPath);
  assert.equal(playback.loopMs, 160_000);
  assert.equal(playback.stepMs, 1_000);
  const state = { cursor: 0, origin: 1_000_000 };
  const first = takeDue(playback, state, 1_000_000, 1);
  assert.ok(first.length > 0);
  assert.ok(first.some((event) => event.rest.includes("240111222")));
  assert.equal(first.every((event) => event.wallMs === 1_000_000), true);

  const throughEnd = takeDue(playback, state, 1_000_000 + 159_000, 1);
  assert.ok(throughEnd.some((event) => event.offsetMs === 159_000));
  const beforeWrap = state.cursor;
  const wrapped = takeDue(playback, state, 1_000_000 + 160_000, 1);
  assert.ok(wrapped.length > 0);
  assert.equal(wrapped[0].loop, 1);
  assert.equal(wrapped[0].offsetMs, 0);
  assert.ok(wrapped.some((event) => event.rest.includes("240111222")));
  assert.ok(state.cursor > beforeWrap);
  assert.equal(wrapped[0].wallMs, 1_000_000 + 160_000);
});

test("a blank and a Windows line ending still parse", () => {
  const playback = parsePlayback("1000;N;$GPRMC,1*00\r\n1000;I;{}\r\n\r\n2000;N;$GPRMC,2*00\r\n");
  assert.equal(playback.events.length, 3);
  assert.equal(playback.loopMs, 2_000);
});

test("a long hole in the log is played as a one second gap", () => {
  const playback = parsePlayback("5000;N;a\n5000;I;b\n35000;N;c\n36000;N;d\n");
  assert.deepEqual(playback.events.map((event) => event.offsetMs), [0, 0, 1000, 2000]);
  assert.equal(playback.loopMs, 3000);
});

test("Signal K keeps a fresh position and AIS target across two loops", { timeout: 90_000 }, async () => {
  const playback = loadPlayback(logPath);
  const speed = 20;
  const feed = await startPlaybackFeed({ logPath, speed });
  const configDir = mkdtempSync(path.join(tmpdir(), "sailboat-sk-"));
  writePlaybackSettings(configDir, feed.port);
  const port = await freePort();
  const signalk = spawn(process.execPath, [path.join(root, "node_modules", "signalk-server", "bin", "signalk-server"), "--override-timestamps"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), SIGNALK_NODE_CONFIG_DIR: configDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  signalk.stdout?.on("data", (chunk) => {
    log = `${log}${chunk}`.slice(-4000);
  });
  signalk.stderr?.on("data", (chunk) => {
    log = `${log}${chunk}`.slice(-4000);
  });
  try {
    await waitFor(`http://127.0.0.1:${port}/signalk`, 40_000);
    const first = await waitForPosition(port, 20_000);
    const span = Math.ceil((2.2 * playback.loopMs) / speed);
    await new Promise((resolve) => setTimeout(resolve, span));
    const position = await readValue(port, "vessels/self/navigation/position");
    const ais = await readValue(port, "vessels/urn:mrn:imo:mmsi:240111222/navigation/position");
    const now = Date.now();
    assert.ok(Date.parse(position.timestamp) > Date.parse(first.timestamp), log);
    assert.ok(now - Date.parse(position.timestamp) < 4_000, `${position.timestamp} ${log}`);
    assert.ok(now - Date.parse(ais.timestamp) < 4_000, `${ais.timestamp} ${log}`);
  } finally {
    signalk.kill();
    await feed.close();
    await new Promise((resolve) => signalk.once("exit", resolve));
  }
});

const OWN_PATHS = [
  "navigation.position",
  "navigation.speedOverGround",
  "navigation.courseOverGroundTrue",
  "navigation.headingTrue",
  "environment.wind.speedApparent",
  "environment.depth.belowSurface",
  "electrical.batteries.house.voltage",
];

test("real-time playback stays under 3s across a full wrap", { timeout: 240_000 }, async () => {
  const playback = loadPlayback(logPath);
  const feed = await startPlaybackFeed({ logPath, speed: 1 });
  const configDir = mkdtempSync(path.join(tmpdir(), "sailboat-sk-"));
  writePlaybackSettings(configDir, feed.port);
  const port = await freePort();
  const signalk = spawn(process.execPath, [path.join(root, "node_modules", "signalk-server", "bin", "signalk-server"), "--override-timestamps"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), SIGNALK_NODE_CONFIG_DIR: configDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  signalk.stdout?.on("data", (chunk) => {
    log = `${log}${chunk}`.slice(-4000);
  });
  signalk.stderr?.on("data", (chunk) => {
    log = `${log}${chunk}`.slice(-4000);
  });
  try {
    await waitFor(`http://127.0.0.1:${port}/signalk`, 40_000);
    await waitForPosition(port, 20_000);
    const started = Date.now();
    const duration = playback.loopMs + 2_000;
    const maxAge = Object.fromEntries(OWN_PATHS.map((name) => [name, 0]));
    let maxAis = 0;
    let samples = 0;
    while (Date.now() - started < duration) {
      const now = Date.now();
      const self = await readVessel(port, "self");
      for (const name of OWN_PATHS) {
        const age = now - timestampAt(self, name);
        if (age > maxAge[name]) maxAge[name] = age;
      }
      const ais = await readVessel(port, "urn:mrn:imo:mmsi:240111222");
      const aisAge = now - timestampAt(ais, "navigation.position");
      if (aisAge > maxAis) maxAis = aisAge;
      samples += 1;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    assert.ok(samples > (duration / 500) * 0.8, `only ${samples} samples`);
    for (const name of OWN_PATHS) {
      assert.ok(maxAge[name] < 3_000, `${name} age ${maxAge[name]}ms ${log}`);
    }
    assert.ok(maxAis < 20_000, `AIS age ${maxAis}ms ${log}`);
  } finally {
    signalk.kill();
    await feed.close();
    await new Promise((resolve) => signalk.once("exit", resolve));
  }
});

function freePort() {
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

async function waitFor(url, timeoutMs) {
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

async function waitForPosition(port, timeoutMs) {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < timeoutMs) {
    try {
      return await readValue(port, "vessels/self/navigation/position");
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw new Error(`No position yet (${last})`);
}

async function readValue(port, resource) {
  const response = await fetch(`http://127.0.0.1:${port}/signalk/v1/api/${resource}`, { signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error(`${resource} HTTP ${response.status}`);
  const body = await response.json();
  if (typeof body.timestamp !== "string") throw new Error(`${resource} has no timestamp`);
  return body;
}

async function readVessel(port, id) {
  const response = await fetch(`http://127.0.0.1:${port}/signalk/v1/api/vessels/${id}`, { signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error(`${id} HTTP ${response.status}`);
  return response.json();
}

function timestampAt(root, dotted) {
  let node = root;
  for (const part of dotted.split(".")) node = node?.[part];
  if (typeof node?.timestamp !== "string") throw new Error(`no timestamp at ${dotted}`);
  return Date.parse(node.timestamp);
}
