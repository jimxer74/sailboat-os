import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, lookAheadEnd, type OutlookPoint } from "../src/assess.js";
import { halfDays, skyOf } from "../src/halfday.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { supplied, SUPPLIED } from "./helpers.js";

const HOUR = 3_600_000;
const MIDNIGHT = Date.parse("2027-06-14T00:00Z");
const hourly = (changes: Record<number, Partial<OutlookPoint>> = {}, hours = 72): OutlookPoint[] =>
  Array.from({ length: hours }, (_, hour) => ({ at: MIDNIGHT + hour * HOUR, directionDeg: 300, speedKn: 7, gustKn: 10, cloudPct: 0, rainMm: 0, exposure: "sheltered", verdict: "minor", ...changes[hour] }));

test("every hour belongs to a half-day, so late evening and night wind is shown", () => {
  for (let hour = 0; hour < 72; hour += 1) {
    const halves = halfDays(hourly({ [hour]: { gustKn: 40, directionDeg: 180, verdict: "review" } }), MIDNIGHT, 0);
    const windy = halves.filter((half) => half.state === "review");
    assert.deepEqual(windy.map((half) => [halves.indexOf(half), half.gustKn, half.directionDeg]), [[Math.floor(hour / 12), 40, 180]]);
  }
});

test("half-days follow the scenario's local time", () => {
  const halves = halfDays(hourly(), MIDNIGHT + 10 * HOUR, 180);
  assert.deepEqual(halves.slice(0, 3).map((half) => half.state), ["past", "minor", "minor"]);
  assert.equal(halves[0]!.start, MIDNIGHT - 3 * HOUR);
  assert.equal(lookAheadEnd(MIDNIGHT + 10 * HOUR, 180), MIDNIGHT + 69 * HOUR);
});

test("missing hours or values are incomplete, not light", () => {
  assert.equal(halfDays(hourly({ 5: { gustKn: null, verdict: "unknown" } }), MIDNIGHT, 0)[0]!.state, "unknown");
  const short = halfDays(hourly({}, 27), MIDNIGHT, 0);
  assert.deepEqual(short.map((half) => half.state), ["minor", "minor", "unknown", "none", "none", "none"]);
});

test("a wind that turns within the half-day shows both directions", () => {
  assert.equal(halfDays(hourly(), MIDNIGHT, 0)[0]!.turn, null);
  assert.deepEqual(halfDays(hourly({ 11: { directionDeg: 180 } }), MIDNIGHT, 0)[0]!.turn, { fromDeg: 300, toDeg: 180 });
});

test("the sky comes from cloud and rain, and missing values are not sunshine", () => {
  const sky = (cloudPct: number | null, rainMm: number | null) => skyOf([{ cloudPct, rainMm }]);
  assert.deepEqual([sky(10, 0), sky(50, 0), sky(90, 0), sky(40, 1), sky(95, 1)], ["sun", "part-cloud", "cloud", "showers", "rain"]);
  assert.deepEqual([sky(null, 0), sky(0, null), skyOf([])], ["unknown", "unknown", "unknown"]);
  assert.equal(skyOf([{ cloudPct: 0, rainMm: 0 }, { cloudPct: null, rainMm: null }]), "unknown");
  assert.equal(sky(null, 1), "rain");
});

test("the tiles and the headline never disagree about the model in use", () => {
  for (const name of SUPPLIED) {
    let run = startRun(supplied(name));
    while (run.now < run.scenario.end) {
      const { outlook, tone } = assess(evidenceOf(run));
      const tiles = halfDays(outlook?.points ?? [], run.now, run.scenario.utcOffsetMinutes);
      if (tiles.some((half) => half.state === "review")) assert.equal(tone, "review");
      run = step(run);
    }
  }
});
