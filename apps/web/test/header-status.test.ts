import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HEADER_STALE_MS,
  chooseHeaderWind,
  describeCurrent,
  formatPosition,
  headerAlarms,
  headerPosition,
  readNumber,
} from "../src/header-status.ts";
import { trueWindFromApparent } from "../src/units.ts";

const now = 50_000;

test("the header alarm count is active for any alarm and quiet when none are", () => {
  assert.deepEqual(headerAlarms([]), { count: 0, active: false });
  assert.deepEqual(headerAlarms([{ severity: "warning" }]), { count: 1, active: true });
  assert.deepEqual(headerAlarms([{ severity: "warning" }, { severity: "alarm" }]), { count: 2, active: true });
});

test("house current uses the battery sign: positive is charging", () => {
  assert.deepEqual(describeCurrent(4.2), { short: "+4.2 A", words: "+4.2 A charging", direction: "charging" });
  assert.deepEqual(describeCurrent(-12.5), { short: "-12.5 A", words: "-12.5 A discharging", direction: "discharging" });
  assert.equal(describeCurrent(0).direction, "idle");
  assert.equal(describeCurrent(null).words, "not available");
});

test("position uses degrees and decimal minutes", () => {
  assert.equal(formatPosition(38 + 57.1 / 60, 20 + 45.3 / 60), "38°57.1'N 20°45.3'E");
  assert.equal(formatPosition(-(38 + 57.1 / 60), -(20 + 45.3 / 60)), "38°57.1'S 20°45.3'W");
  assert.equal(formatPosition(21, 0), "21°0.0'N 0°0.0'E");
});

test("a position older than 15 seconds is stale and a fresh fix is not", () => {
  const fix = { value: { latitude: 38 + 57.1 / 60, longitude: 20 + 45.3 / 60 }, at: now - 1_000 };
  assert.deepEqual(headerPosition(fix, now), { text: "38°57.1'N 20°45.3'E", stale: false });
  assert.deepEqual(headerPosition({ ...fix, at: now - HEADER_STALE_MS - 1 }, now), { text: "--", stale: true });
  assert.deepEqual(headerPosition(undefined, now), { text: "--", stale: true });
  assert.equal(readNumber({ value: 0, at: now - 1_000 }, now), 0);
  assert.equal(readNumber({ value: 0, at: now - HEADER_STALE_MS - 1 }, now), null);
});

test("header wind prefers true wind, including the dial's computed true wind", () => {
  const fresh = (value: number) => ({ value, at: now - 500 });
  const published = chooseHeaderWind({
    now,
    speedUnit: "kn",
    tws: fresh(4),
    awa: fresh(1),
    aws: fresh(9),
  });
  assert.equal(published.source, "true");
  assert.equal(published.computed, false);
  assert.equal(published.speedLabel, "TWS");
  assert.equal("angle" in published, false);

  const awa = 0.4;
  const aws = 6;
  const stw = 2;
  const derived = trueWindFromApparent(awa, aws, stw);
  const computed = chooseHeaderWind({
    now,
    speedUnit: "m/s",
    tws: { value: 4, at: now - HEADER_STALE_MS - 1 },
    awa: fresh(awa),
    aws: fresh(aws),
    stw: fresh(stw),
  });
  assert.equal(computed.source, "true");
  assert.equal(computed.computed, true);
  assert.equal(computed.speed, `${derived.twsMps.toFixed(1)}m/s`);

  const apparent = chooseHeaderWind({
    now,
    speedUnit: "kn",
    awa: fresh(0.2),
    aws: fresh(3),
  });
  assert.equal(apparent.source, "apparent");
  assert.equal(apparent.speedLabel, "AWS");
  assert.equal(apparent.stale, false);

  const speedOnly = chooseHeaderWind({ now, speedUnit: "kn", tws: fresh(5) });
  assert.equal(speedOnly.speedLabel, "TWS");
  assert.equal(speedOnly.computed, false);

  const quiet = chooseHeaderWind({ now, speedUnit: "kn" });
  assert.equal(quiet.source, "apparent");
  assert.equal(quiet.speedLabel, "AWS");
  assert.equal(quiet.speed, "--");
  assert.equal(quiet.stale, true);
});
