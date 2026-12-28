import assert from "node:assert/strict";
import { test } from "node:test";
import { compareStrategies, type Dependency } from "../src/experiments/mvp-005b/strategies.ts";
import { fixture, evidence, reading, gustFrame, hour } from "../src/experiments/mvp-005b/example.ts";

const { barriers, dependencies } = fixture;

test("AC1/2: a later absolute weather window improves margins at the cost of waiting", t => {
  const { scenarios } = compareStrategies(fixture);
  const vectors = scenarios.map(s => s.options.map(o => o.margins.map(m => m.sampledMinimum)));
  assert.deepEqual(vectors, [[[10, 7, 2], [13, 14, 2]], [[0, -3, 2], [3, 4, 2]]]);
  const [original, delayed] = scenarios[1].options;
  assert.deepEqual(original.knownBreaches, ["gust"]);
  assert.deepEqual(original.requiredUnknowns, []);
  assert.equal(original.margins[0].status, "at-limit");
  assert.deepEqual(scenarios[1].positiveAssessedOptions, ["delayed"]);
  assert.deepEqual([delayed.departureMinute, delayed.plannedArrivalMinute, delayed.waitMinutes,
    delayed.durationMinutes, delayed.plannedElapsedMinutes], [60, 120, 60, 60, 120]);
  assert.equal(delayed.intervals[0].interval.gustWindowEndMinute, 60);
  assert.ok(scenarios.every(s => s.options.every(o => o.vesselSusceptibility === "unassessed")));
  t.diagnostic("Stress: original dep 0/arrival 60, gust margin −3 kn. Delay dep 60/arrival 120, margins +3 kn sustained / +4 kn gust / +2 m Hs. Susceptibility unassessed.");
});

test("AC2/4: missing, gapped and incompatible weather cannot establish an assessed option", () => {
  for (const weather of [
    [fixture.weather[0]],
    [fixture.weather[0], { ...fixture.weather[1], gustWindowEndMinute: 60 }],
    [fixture.weather[0], { ...fixture.weather[1], gust: reading(26, "m/s", gustFrame) }],
  ]) {
    const [, stressed] = compareStrategies({ ...fixture, weather }).scenarios;
    assert.equal(stressed.outcome, "no-established-assessed-option");
    assert.deepEqual(stressed.options[0].knownBreaches, ["gust"]);
    assert.ok(stressed.options[1].requiredUnknowns.includes("gust"));
  }
  const bothBreached = compareStrategies({ ...fixture, weather: [hour(0, 20, 33), hour(60, 20, 33)] }).scenarios[1];
  assert.equal(bothBreached.outcome, "no-established-assessed-option");
  assert.ok(bothBreached.options.every(o => o.knownBreaches.includes("gust")));
  const gap = compareStrategies({ ...fixture, options: [fixture.options[0],
    { id: "alternate", kind: "alternate", departureMinute: 0, durationMinutes: 180 }],
    weather: [hour(0, 12, 20), hour(120, 12, 20)],
  }).scenarios[0].options[1];
  assert.equal(gap.timeCovered, false);
  assert.deepEqual(gap.requiredUnknowns, ["sustained", "gust", "hs"]);
  const beyond = compareStrategies({ ...fixture, options: [fixture.options[0],
    { ...fixture.options[1], departureMinute: 2880 }] }).scenarios[1].options[1];
  assert.equal(beyond.weatherHorizonExceeded, true);
  assert.equal(beyond.assessedLimits, "no-established-assessment");
  assert.equal(beyond.intervals.length, 0);
});

test("AC3: common failure disables both nominal fallbacks and unknowns stay explicit", () => {
  const result = compareStrategies(fixture);
  assert.deepEqual(result.contingencyReadiness.map(row => row.status),
    ["unavailable", "unavailable", "available", "unknown", "unknown", "unknown"]);
  assert.ok(result.contingencyReadiness[3].unknownReasons.includes("unknown: crew"));
  assert.ok(result.contingencyReadiness[3].unknownReasons.includes("unknown: attachment"));
  const changed = compareStrategies({ ...fixture, dependencies: dependencies.map(record =>
    record.id === "shared-power" ? { ...record, status: "unknown" } : record) });
  assert.deepEqual(changed.contingencyReadiness.slice(0, 2).map(row => row.status), ["unknown", "unknown"]);
  const restored = compareStrategies({ ...fixture, dependencies: dependencies.map(record =>
    record.id === "shared-power" ? { ...record, status: "available" } : record) });
  assert.deepEqual(restored.contingencyReadiness.slice(0, 2).map(row => row.status), ["available", "available"]);
  assert.deepEqual(restored.scenarios, result.scenarios);
  assert.match(result.limitation, /no passage clearance/);
});

test("AC4: reject malformed and oversized comparison inputs, preserve fixture and stable ordering", () => {
  for (const patch of [
    { decisionMinute: NaN }, { weather: [hour(60, 12, 20), hour(0, 12, 20)] },
    { options: [fixture.options[0], { ...fixture.options[1], departureMinute: 59 }] },
    { options: [fixture.options[0], { ...fixture.options[1], durationMinutes: 120 }] },
    { weather: Array(49).fill(fixture.weather[0]) }, { options: Array(4).fill(fixture.options[0]) },
    { barriers: Array(9).fill(barriers[0]) }, { dependencies: Array(9).fill(dependencies[0]) },
    { barriers: [{ ...barriers[0], prerequisites: Array(9).fill("shared-power") }] },
    { dependencies: [dependencies[0], dependencies[0]] },
  ]) assert.throws(() => compareStrategies({ ...fixture, ...patch }), RangeError);
  const before = structuredClone(fixture);
  assert.deepEqual(compareStrategies(fixture), compareStrategies(fixture));
  assert.deepEqual(fixture, before);
});

test("AC3/4: sparse prerequisites reject and a reviewed dense prerequisite establishes fixture readiness", () => {
  const available: Dependency = { ...evidence, id: "shared-power", status: "available" };
  const sparseWithKnownPower = Array<string>(2);
  sparseWithKnownPower[0] = "shared-power";
  const sparsePrerequisites = [Array<string>(1), sparseWithKnownPower];
  for (const prerequisites of sparsePrerequisites) {
    assert.throws(() => compareStrategies({
      ...fixture, barriers: [{ ...barriers[0], prerequisites }], dependencies: [available],
    }), RangeError);
  }
  const dense = compareStrategies({ ...fixture, barriers: [barriers[0]], dependencies: [available] });
  assert.equal(dense.contingencyReadiness[0].status, "available");
  assert.deepEqual(dense.contingencyReadiness[0].prerequisites, [available]);
});
