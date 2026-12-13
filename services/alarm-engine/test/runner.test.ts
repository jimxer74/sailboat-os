import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { AlarmRunner, type Notification } from "../src/runner.ts";
import type { World } from "../src/engine.ts";

const config = parseBoatConfig(
  JSON.parse(
    readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8"),
  ),
);

function ingest(runner: AlarmRunner, now: number, soc: number): void {
  const world: Omit<World, "anchor"> = {
    now,
    streamReceivedAt: now,
    readings: {
      [config.signalk.paths.houseSoc]: { value: soc, receivedAt: now },
      [config.signalk.paths.position]: {
        value: { latitude: 37.7, longitude: 23.4 },
        receivedAt: now,
      },
    },
  };
  runner.ingest(world);
}

test("an episode notifies once, acknowledge holds, and a new episode notifies again", () => {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, (notification) => notes.push(notification));
  ingest(runner, 1_000, 0.25);
  ingest(runner, 2_000, 0.25);
  assert.equal(notes.length, 1);
  assert.equal(notes[0]?.kind, "raised");
  assert.equal(notes[0]?.severity, "warning");
  assert.equal(runner.acknowledge("house-soc"), true);
  assert.equal(runner.alarms()[0]?.acknowledged, true);
  ingest(runner, 3_000, 0.25);
  assert.equal(notes.length, 1);

  ingest(runner, 4_000, 0.18);
  assert.equal(notes.at(-1)?.severity, "alarm");
  assert.equal(runner.alarms()[0]?.acknowledged, false);

  ingest(runner, 5_000, 0.8);
  assert.equal(notes.at(-1)?.kind, "cleared");
  assert.equal(runner.alarms().length, 0);

  ingest(runner, 6_000, 0.18);
  assert.equal(notes.filter((note) => note.kind === "raised").length, 3);
});

test("acknowledge of an idle alarm is refused", () => {
  const runner = new AlarmRunner(config, () => {});
  assert.equal(runner.acknowledge("bilge-float"), false);
});

test("wind alone cannot postpone boat data loss from startup", () => {
  const notes: Notification[] = [];
  const runner = new AlarmRunner(config, note => notes.push(note));
  const first = 1000;
  const deadline = first + config.alarms.dataLost.afterS * 1000;
  runner.ingest({ now: 0, streamReceivedAt: null, readings: {} });
  for (const now of [first, deadline, deadline + 1, deadline + 1000]) {
    runner.ingest({
      now, streamReceivedAt: now,
      readings: { [config.signalk.paths.aws]: { value: 4, receivedAt: now } },
    });
    assert.equal(runner.alarms().some(alarm => alarm.id === "data-lost"), now > deadline);
  }
  ingest(runner, deadline + 2000, 0.8);
  assert.deepEqual(notes.filter(n => n.id === "data-lost").map(n => n.kind), ["raised", "cleared"]);
});
