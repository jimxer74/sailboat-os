import assert from "node:assert/strict";
import { test } from "node:test";
import { sailActivities } from "../src/sail-activities.js";
import { practiceDraft } from "../src/passage-draft/index.js";
import { flexible, timingSession } from "../src/passage-timing/index.js";
import { evidenceOf, startRun } from "../src/run.js";
import { SAILING_LIGHT } from "../src/trial.js";
import { supplied } from "./helpers.js";

const minute = 60_000;
const full = { set: "B", to: null } as const;
const reef = { set: "B", to: "D" } as const;
const reduced = { set: "D", to: null } as const;
const start = [123, 456] as const;
const steps = [
  { from: 0, until: minute, sails: full },
  { from: minute, until: 4 * minute, sails: reef, start },
  { from: 4 * minute, until: 10 * minute, sails: reef },
  { from: 10 * minute, until: 20 * minute, sails: reduced },
];
const sample = { id: "on-way", departure: 0, estimate: { arrival: 20 * minute }, steps };
const day = { from: 0, until: 20 * minute, days: [{ from: 0, until: 6 * minute }] };

test("one change through a weather boundary and sunset retains both parts and its chart position", () => {
  const result = sailActivities(sample, day);
  assert.equal(result.complete, true);
  assert.deepEqual(result.changes, [{
    at: minute, until: 10 * minute, from: "B", to: "D", start, startsIn: "light",
    lightMs: 5 * minute, darkMs: 4 * minute, unknownMs: 0, complete: true,
  }]);
  assert.deepEqual(result.night, { starts: 0, ms: 4 * minute });
  const sunset = { ...day, days: [{ from: 0, until: minute }] };
  assert.deepEqual(sailActivities(sample, sunset).night, { starts: 1, ms: 9 * minute });
  const sunrise = { ...day, days: [{ from: minute, until: 10 * minute }] };
  assert.deepEqual(sailActivities(sample, sunrise).night, { starts: 0, ms: 0 });
});

test("unknown light, incomplete reef, missing configuration or a gap never yields zero night work", () => {
  const missing = sailActivities(sample, null);
  assert.equal(missing.complete, true);
  assert.equal(missing.changes[0]!.startsIn, "unknown");
  assert.equal(missing.changes[0]!.unknownMs, 9 * minute);
  assert.equal(missing.night, null);
  const partial = sailActivities(sample, { ...day, until: 8 * minute });
  assert.equal(partial.changes[0]!.unknownMs, 2 * minute);
  assert.equal(partial.night, null);
  for (const input of [
    { ...sample, estimate: null },
    { ...sample, steps: [] },
    { ...sample, steps: steps.slice(1) },
    { ...sample, steps: steps.filter((_, i) => i !== 2) },
    { ...sample, steps: steps.map((step, i) => i === 1 ? { ...step, sails: undefined } : step) },
    { ...sample, steps: steps.map((step, i) => i === 2 ? { ...step, until: 9 * minute } : step) },
    { ...sample, steps: [steps[0]!, { ...steps[3]!, from: minute }] },
  ]) {
    const result = sailActivities(input, day);
    assert.equal(result.complete, false);
    assert.equal(result.night, null);
  }
});

test("the geographic reef alternatives at one departure keep separate candidate identities", async () => {
  const run = startRun(supplied("passage-reserves"));
  const departure = run.scenario.start;
  // Start the synthetic wind field an hour earlier so the reef falls before
  // the authored sunrise. Keep the actual departure and daylight unchanged.
  const start = departure - 60 * minute;
  const view = await timingSession().calculate({
    evidence: evidenceOf(run), rules: { endsAt: run.scenario.end, staleAfterMs: 10 * minute, waterSoonMs: 60 * minute },
    draft: { ...practiceDraft(start), basis: { kind: "synthetic-practice", start, weather: "building" } },
    constraints: { ...flexible, earliestDeparture: departure, latestDeparture: departure },
  });
  const pair = view.study!.samples.filter((s) => s.pathId === view.study!.samples[0]!.pathId);
  const onWay = pair.find((s) => s.strategy === "reef-on-way" && s.estimate);
  const reefed = pair.find((s) => s.strategy === "reefed" && s.estimate);
  assert.ok(onWay && reefed);
  const a = sailActivities(onWay, SAILING_LIGHT);
  const b = sailActivities(reefed, SAILING_LIGHT);
  assert.notEqual(a.id, b.id);
  assert.equal(a.changes.length, 1);
  assert.deepEqual(a.night, { starts: 1, ms: 9 * minute });
  assert.equal(a.changes[0]!.until - a.changes[0]!.at, 9 * minute);
  assert.equal(b.changes.length, 0);
  assert.deepEqual(b.night, { starts: 0, ms: 0 });
  assert.equal(sailActivities(reefed, null).night, null);
});
