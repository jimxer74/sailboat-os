import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { History, replay, sampler } from "../src/history.ts";

const config = parseBoatConfig(JSON.parse(readFileSync(
  new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8",
)));
const paths = config.signalk.paths;
const snapshot = {
  connected: true, streamReceivedAt: 10_000,
  readings: {
    [paths.houseSoc]: { value: 0.1, receivedAt: 10_000, source: "shunt", observedAt: 9900, origin: "stream" as const },
    [paths.position]: { value: { latitude: 0, longitude: 0 }, receivedAt: 10_000 },
    unrelated: { value: "private", receivedAt: 10_000 },
  },
};

test("retention spans sessions and reopening preserves source, times and selected paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "hr38-history-"));
  const file = join(dir, "test.sqlite");
  let history = new History(file, 2);
  try {
    const first = sampler(config, "one", true);
    history.append(first(snapshot, 10_000));
    history.append(first(snapshot, 11_000));
    history.append(sampler(config, "two", true)(snapshot, 12_000));
    history.close();
    history = new History(file, 2, true);
    assert.equal(history.latest(), "two");
    assert.deepEqual(history.sessions().map(row => row.session), ["two", "one"]);
    const frames = [...history.frames("one")];
    assert.deepEqual(frames.map(f => f.at), [11_000]);
    assert.equal(frames[0].simulated, true);
    assert.deepEqual(frames[0].readings[paths.houseSoc], snapshot.readings[paths.houseSoc]);
    assert.equal(frames[0].readings.unrelated, undefined);
    assert.throws(() => [...history.frames("never")], /missing/);
  } finally {
    history.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("offline replay ages disconnected readings on the recorded clock and retains gaps", async () => {
  const sample = sampler(config, "trial", true);
  const frames = [
    sample(snapshot, 10_000),
    sample({ ...snapshot, connected: false }, 45_000),
    sample({ ...snapshot, streamReceivedAt: 46_000, readings: {
      [paths.position]: { value: { latitude: 0, longitude: 0 }, receivedAt: 46_000 },
    } }, 46_000),
  ];
  const events = await Array.fromAsync(replay(config, frames));
  assert.deepEqual(events, await Array.fromAsync(replay(config, frames)));
  assert.deepEqual(events[0].alarms.map(a => a.id), ["house-soc"]);
  assert.equal(events[1].gapMs, 35_000);
  assert.deepEqual(events[1].alarms.map(a => a.id), ["stale-data", "data-lost"]);
  assert.deepEqual(events[2].alarms, []);
  await assert.rejects(Array.fromAsync(replay(config, [{ ...frames[0], profileHash: "other" }])), /configuration/);
  await assert.rejects(Array.fromAsync(replay(config, [frames[0], { ...frames[1], session: "other" }])), /Mixed/);
});

test("oversized sample leaves the last committed sample intact", () => {
  const history = new History(":memory:", 1);
  try {
    const sample = sampler(config, "small", true);
    history.append(sample(snapshot, 10_000));
    const large = sample(snapshot, 11_000);
    large.readings[paths.position] = { value: "x".repeat(33_000), receivedAt: 11_000 };
    assert.throws(() => history.append(large), /32 KiB/);
    assert.deepEqual([...history.frames("small")].map(f => f.at), [10_000]);
  } finally {
    history.close();
  }
});
