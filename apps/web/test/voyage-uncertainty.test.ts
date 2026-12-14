import test from "node:test";
import assert from "node:assert/strict";
import { planTrip } from "../src/voyage-planner.ts";
import { assessStage } from "../src/voyage-uncertainty.ts";

const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 30, windLimit: 25, waveLimit: 2 };
const calm = () => ({ wind: 10, windFrom: 230, wave: .3, waveFrom: 120, period: 7 });

test("slow sail replays past the stage forecast horizon remain unknown", () => {
  const sail = planTrip({ ...trip, arriveBy: 18 }, 0, calm, "sail");
  const options = assessStage(sail, 0);
  const report = options.find(o => o.route === sail.preferred)!.uncertainty.stress;
  const slow = report.issues.find(i => i.label === "Wind −5 kn");
  assert.equal(slow?.reason, "horizon");
  assert.equal(slow?.status, "unknown");
  assert.equal(report.failures["Arrival deadline"], undefined);
  const timed = assessStage(sail, 0, undefined, undefined, true);
  const delayed = timed.find(o => o.route === sail.preferred)!.uncertainty.stress;
  assert.equal(delayed.issues.find(i => i.label === "Wind −5 kn")?.status, "failed");
  assert.ok(delayed.failures["Arrival deadline"] > 0);
  assert.equal(report.completed.length + report.issues.length, 6);
});

test("incomplete wind evidence cannot manufacture an improvement over the primary option", () => {
  const plan = planTrip(trip, 120, calm);
  const results = assessStage(plan, 0, [() => null, calm]);
  assert.ok(results.length > 0);
  assert.ok(results.every(o => o.uncertainty.ensemble?.unknown === 1 && !o.robustAlternative));
  const allMissing = assessStage(plan, 0, [() => null]);
  assert.equal(allMissing[0].uncertainty.ensemble?.arrivalUtc, undefined);
  assert.equal(allMissing[0].uncertainty.ensemble?.failed, 0);
  assert.equal(assessStage(planTrip(trip, 0, () => null), 0).length, 0);
});

test("a stress improvement cannot override wind members rejecting every alternative", () => {
  const plan = planTrip({ ...trip, latest: 8 }, 120, (_r, _l, t) =>
    ({ ...calm(), wind: t < 7 ? 23 : 10 }));
  const primary = assessStage(plan, 0);
  assert.ok(primary.some(o => o.robustAlternative));
  const rejected = assessStage(plan, 0, [() => ({ ...calm(), wind: 30 })]);
  assert.ok(rejected.every(o => o.uncertainty.ensemble?.failed === 1 && !o.robustAlternative));
});
