import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { nmeaChecksum, renderLog, sampleAt } from "../src/scenario.ts";

const logPath = new URL("../../../deploy/signalk/hr38.log", import.meta.url);

test("the committed playback log matches the generator", () => {
  const committed = readFileSync(logPath, "utf8");
  assert.equal(committed, renderLog());
});

test("every playback line is a multiplexed NMEA or Signal K record with a valid checksum", () => {
  const lines = readFileSync(logPath, "utf8").trim().split("\n");
  assert.ok(lines.length > 100);
  let sawLowSoc = false;
  let sawBilge = false;
  for (const line of lines) {
    assert.equal(line.charAt(13), ";", line);
    const kind = line.charAt(14);
    assert.ok(kind === "N" || kind === "I");
    const payload = line.slice(16);
    if (kind === "N") {
      const star = payload.lastIndexOf("*");
      const body = payload.slice(1, star);
      assert.equal(payload.slice(star + 1), nmeaChecksum(body), payload);
    } else {
      const delta = JSON.parse(payload) as {
        updates: Array<{ values: Array<{ path: string; value: number }> }>;
      };
      const values = delta.updates[0]?.values ?? [];
      if (values.some((item) => item.path.endsWith("stateOfCharge") && item.value === 0.18)) {
        sawLowSoc = true;
      }
      if (values.some((item) => item.path === "sensors.bilge.float" && item.value === 1)) {
        sawBilge = true;
      }
    }
  }
  const withGps = new Set<number>();
  for (const line of lines) {
    if (line.includes(";N;$GPRMC")) withGps.add(Number(line.slice(0, 13)));
  }
  for (let t = 85; t < 115; t += 1) {
    assert.equal(withGps.has(1_700_000_000_000 + t * 1000), false, `GPS sentence at t=${t}`);
  }
  assert.equal(withGps.has(1_700_000_000_000 + 10 * 1000), true);
  assert.equal(sawLowSoc, true);
  assert.equal(sawBilge, true);
  assert.equal(sampleAt(10).gps, true);
  assert.equal(sampleAt(100).gps, false);
  assert.equal(sampleAt(30).soc, 0.18);
  assert.equal(sampleAt(50).starterVoltage, 11.85);
  assert.equal(sampleAt(70).bilge, true);
});
