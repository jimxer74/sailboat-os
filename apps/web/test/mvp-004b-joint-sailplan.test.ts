import assert from "node:assert/strict";
import { test } from "node:test";
import { compareCorridors, jointLimits, paretoSchedules } from "../src/experiments/mvp-004b/joint-sailplan.ts";

type Fixture = Parameters<typeof compareCorridors>[0];
const start = { eastNm: 0, northNm: 0 };
const end = { eastNm: 0, northNm: 20 };
const period = (untilMinute: number, windKn: number) => ({ untilMinute, weather: { windKn, windFromDeg: 180 } });
const fixture: Fixture = {
  departureMinute: 0, initial: "B", clearForedeck: true,
  equipment: ["main", "genoa", "drifter", "pole", "staysail"],
  corridors: [
    { id: "direct", waypoints: [start, end] },
    { id: "reach", waypoints: [start, { eastNm: 8, northNm: 10 }, end] },
  ],
  periods: [period(230, 8), period(600, 12)],
};
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`);

test("AC1/2: hand reference, route reversal and an intermediate Pareto schedule", t => {
  const { withInventory, withoutPole, processing } = compareCorridors(fixture);
  const [direct, reach] = withInventory.routes;
  assert.deepEqual(direct.legs, [{ distanceNm: 20, courseDeg: 0 }]);
  const legNm = Math.sqrt(164);
  const heading = Math.atan(8 / 10) * 180 / Math.PI;
  near(reach.distanceNm, 2 * legNm);
  near(reach.legs[0].courseDeg, heading);
  near(reach.legs[1].courseDeg, 360 - heading);
  assert.equal(direct.fixed.status, "complete");
  assert.equal(reach.fixed.status, "complete");

  const directB = 230 + Math.ceil((20 - 230 * 3.5 / 60) * 60 / 4);
  const directC = 230 + Math.ceil((20 - (230 - 15) * 5 / 60) * 60 / 7.5);
  const angle = 180 - heading;
  const fraction = (angle - 120) / 50;
  const A8 = 6 - 2 * fraction;
  const A12 = 5 - fraction;
  const B12 = 6 - fraction;
  const reachAFirst = 12 + Math.ceil(legNm * 60 / A8);
  const reachA = 230 + Math.ceil((legNm - (230 - reachAFirst) * A8 / 60) * 60 / A12);
  const reachBFirst = Math.ceil(legNm * 60 / 4);
  const reachB = 230 + Math.ceil((legNm - (230 - reachBFirst) * 4 / 60) * 60 / B12);
  assert.deepEqual([direct.fixed.arrivalMinute, reach.fixed.arrivalMinute], [directB, reachB]);
  assert.deepEqual([directB, directC, reachA, reachB], [329, 247, 322, 342]);

  const brief = (row: typeof withInventory.frontier[number]) =>
    [row.routeId, row.arrivalMinute, row.workload, row.configurations.join(""), row.changes, row.changeMinutes];
  assert.deepEqual(withInventory.frontier.map(brief), [
    ["direct", directC, 3, "C", 1, 15],
    ["reach", reachA, 2, "AA", 1, 12],
    ["direct", directB, 0, "B", 0, 0],
  ]);
  assert.deepEqual(withoutPole.frontier.map(brief), [
    ["reach", reachA, 2, "AA", 1, 12],
    ["direct", directB, 0, "B", 0, 0],
  ]);
  assert.deepEqual(withoutPole.routes.map(route => route.fixed), withInventory.routes.map(route => route.fixed));
  assert.ok(withoutPole.routes.every(route => route.complete.every(row => !row.configurations.includes("C"))));
  assert.equal(withInventory.fastestEvaluated?.routeId, "direct");
  assert.equal(withoutPole.fastestEvaluated?.routeId, "reach");
  const [fastest, middle, lowest] = withInventory.frontier;
  assert.equal(withInventory.lowestWorkload, lowest);
  near(fastest.averageKn, 20 * 60 / directC);
  near(middle.averageKn, 2 * legNm * 60 / reachA);
  near(middle.legs[0].samples[0].angleDeg, angle);
  assert.deepEqual(middle.legs.map(leg => [leg.startMinute, leg.arrivalMinute]), [[12, 162], [162, 322]]);
  assert.deepEqual(middle.legs[1].samples.map(p => [p.fromMinute, p.untilMinute, p.windKn]), [[162, 230, 8], [230, 322, 12]]);
  assert.deepEqual(fastest.legs[0].samples.map(p => [p.fromMinute, p.untilMinute, p.windKn]), [[15, 230, 8], [230, 247, 12]]);
  assert.deepEqual(processing, { invocations: 4, candidates: 40, weatherSamples: 8298, retainedComplete: 19 });
  t.diagnostic("With pole: direct C 247 min / workload 3; broad reach AA 322 / 2; direct B 329 / 0. Without pole: broad reach AA 322 / 2 is fastest evaluated.");
});

test("AC2: strict dominance removes worse schedules and keeps stable objective ties", () => {
  const rows = [
    { id: "slow", arrivalMinute: 10, workload: 4 }, { id: "tie-a", arrivalMinute: 8, workload: 3 },
    { id: "same-time-worse", arrivalMinute: 8, workload: 5 }, { id: "later-same", arrivalMinute: 9, workload: 3 },
    { id: "tie-b", arrivalMinute: 8, workload: 3 }, { id: "low", arrivalMinute: 11, workload: 2 },
  ];
  assert.deepEqual(paretoSchedules(rows).map(row => row.id), ["tie-a", "tie-b", "low"]);
  assert.throws(() => paretoSchedules(Array(jointLimits.comparisonCandidates + 1).fill(rows[0])), RangeError);
});

test("AC3: a shared wind change inside handling resamples weather at delayed departure", () => {
  const result = compareCorridors({ ...fixture, periods: [period(10, 8), period(600, 12)] });
  const direct = result.withInventory.routes[0];
  const poled = direct.complete.find(row => row.configurations.join("") === "C");
  assert.ok(poled);
  const leg = poled.legs[0];
  assert.deepEqual(leg.change?.samples.map(p => [p.fromMinute, p.untilMinute, p.windKn]), [[0, 10, 8], [10, 15, 12]]);
  assert.equal(leg.startMinute, 15);
  assert.equal(leg.samples[0].windKn, 12);
  assert.equal(poled.arrivalMinute, 15 + Math.ceil(20 * 60 / 7.5));
  assert.equal(poled.workload, 3);
});

test("AC4: malformed geometry and forecast reject, missing weather remains unknown", () => {
  const bad = [
    [fixture.corridors[0]],
    Array(4).fill(fixture.corridors[0]),
    [fixture.corridors[0], { id: "bad", waypoints: [start, start, end] }],
    [fixture.corridors[0], { id: "bad", waypoints: [start, { ...end, northNm: 21 }] }],
    [fixture.corridors[0], { id: "bad", waypoints: [start, { eastNm: NaN, northNm: 6 }, end] }],
    [fixture.corridors[0], { id: "bad", waypoints: Array(10).fill(start) }],
  ];
  for (const corridors of bad) assert.throws(() => compareCorridors({ ...fixture, corridors }), RangeError);
  assert.throws(() => compareCorridors({ ...fixture, periods: Array(17).fill(period(100, 8)) }), RangeError);
  assert.throws(() => compareCorridors({ ...fixture, periods: [period(100, Infinity)] }), RangeError);
  const missing = compareCorridors({ ...fixture, periods: [{ untilMinute: 600, weather: null }] });
  for (const control of [missing.withInventory, missing.withoutPole]) {
    assert.equal(control.incomplete, true);
    assert.deepEqual(control.frontier, []);
    assert.equal(control.fastestEvaluated, undefined);
    for (const route of control.routes) {
      assert.equal(route.fixed.status, "unknown");
      assert.ok(!Object.hasOwn(route.fixed, "arrivalMinute"));
    }
  }
});

test("AC4: bounded controls, truncation and unchanged inputs", () => {
  const points = (offset: number) => Array.from({ length: 9 }, (_, i) =>
    ({ eastNm: i === 0 || i === 8 ? 0 : offset, northNm: 5 * i }));
  const heavy: Fixture = { ...fixture,
    corridors: [{ id: "long", waypoints: points(0) }, { id: "offset", waypoints: points(0.1) }],
    periods: [period(2880, 12)],
  };
  const heavyResult = compareCorridors(heavy);
  assert.ok(heavyResult.withInventory.routes.some(r => r.result.truncated));
  assert.equal(heavyResult.withInventory.incomplete, true);
  for (const r of heavyResult.withInventory.routes.filter(route => route.result.truncated)) {
    assert.deepEqual(r.complete, []);
    assert.equal(r.result.fastest.status, "unknown");
    assert.ok(!Object.hasOwn(r.result.fastest, "arrivalMinute"));
  }
  for (const key of ["invocations", "candidates", "weatherSamples", "retainedComplete"] as const)
    assert.ok(heavyResult.processing[key] <= jointLimits[key]);
  const before = structuredClone(fixture);
  assert.deepEqual(compareCorridors(fixture), compareCorridors(fixture));
  assert.deepEqual(fixture, before);
});
