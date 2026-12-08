import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
import { evaluate } from "../services/alarm-engine/src/engine.ts";
import { haversineM } from "../services/alarm-engine/src/geo.ts";
import { ANCHOR, sampleAt } from "../services/fake-boat/src/scenario.ts";

const config = parseBoatConfig(
  JSON.parse(
    readFileSync(new URL("../packages/boat-config/boats/hr38.json", import.meta.url), "utf8"),
  ),
);

function alarmsAt(t: number): string[] {
  const sample = sampleAt(t);
  const now = 10_000_000 + t * 1000;
  const readings: Record<string, { value: unknown; receivedAt: number }> = {
    [config.signalk.paths.depth]: { value: sample.depthM, receivedAt: now },
    [config.signalk.paths.houseSoc]: { value: sample.soc, receivedAt: now },
    [config.signalk.paths.starterVoltage]: { value: sample.starterVoltage, receivedAt: now },
    [config.signalk.paths.bilgeFloat]: { value: sample.bilge ? 1 : 0, receivedAt: now },
  };
  if (sample.gps) {
    readings[config.signalk.paths.position] = {
      value: { latitude: sample.latitude, longitude: sample.longitude },
      receivedAt: now,
    };
  }
  return evaluate(config, {
    now,
    streamReceivedAt: now,
    anchor: {
      latitude: ANCHOR.latitude,
      longitude: ANCHOR.longitude,
      rodeOutM: ANCHOR.rodeOutM,
      setAt: "drop",
    },
    readings,
  }).map((alarm) => alarm.id);
}

test("the fake-boat loop trips each alarm and returns to a quiet swing", () => {
  const calm = sampleAt(10);
  const calmDistance = haversineM(ANCHOR, calm);
  assert.ok(calmDistance < 20, `swing should stay near the drop, was ${calmDistance}`);
  assert.deepEqual(alarmsAt(10), []);

  assert.deepEqual(alarmsAt(30), ["house-soc"]);
  assert.ok(alarmsAt(55).includes("starter-voltage"));
  assert.equal(alarmsAt(55).includes("house-soc"), false);
  assert.ok(alarmsAt(70).includes("bilge-float"));
  assert.ok(alarmsAt(100).includes("stale-gps"));
  assert.equal(alarmsAt(100).includes("anchor-drag"), false);

  const dragging = sampleAt(140);
  const dragDistance = haversineM(ANCHOR, dragging);
  assert.ok(dragDistance > 48, `drag should leave the circle, was ${dragDistance}`);
  assert.ok(alarmsAt(140).includes("anchor-drag"));
  assert.equal(alarmsAt(159).includes("anchor-drag"), false);
});
