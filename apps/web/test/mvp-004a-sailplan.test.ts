import assert from "node:assert/strict";
import { test } from "node:test";
import { configurations } from "../src/experiments/mvp-004a/configurations.ts";
import { compareSailplans, limits } from "../src/experiments/mvp-004a/sailplan.ts";
import { polarSpeed, validPolar } from "../src/voyage-polar.ts";

type Fixture = Parameters<typeof compareSailplans>[0];
const period = (untilMinute: number, windKn: number, windFromDeg: number) =>
  ({ untilMinute, weather: { windKn, windFromDeg } });
const fixture: Fixture = {
  departureMinute: 0, initial: "B", equipment: ["main", "genoa", "drifter", "pole", "staysail"], clearForedeck: true,
  legs: [
    { courseDeg: 0, distanceNm: 10, periods: [period(8, 6, 120), period(500, 8, 120)] },
    { courseDeg: 0, distanceNm: 10, periods: [period(500, 12, 170)] },
    { courseDeg: 0, distanceNm: 6, periods: [period(500, 12, 120)] },
  ],
};

test("AC1: five distinct synthetic polars with light-wind and deep-angle advantages", () => {
  assert.deepEqual(configurations.map(config => config.id), ["A", "B", "C", "D", "E"]);
  assert.ok(configurations.every(config => config.evidence === "synthetic" && validPolar(config.polar)));
  assert.equal(new Set(configurations.map(config => JSON.stringify(config.polar))).size, 5);
  const [a, b, c] = configurations;
  assert.equal(polarSpeed(6, 120, a.polar), 6);
  assert.equal(polarSpeed(6, 120, b.polar), 4);
  assert.equal(polarSpeed(12, 170, c.polar), 8);
  assert.equal(polarSpeed(12, 170, b.polar), 5);
  assert.equal(c.sails.find(sail => sail.sail === "main")?.deployment, "down");
  assert.ok(c.equipment.includes("pole"));
});

test("AC2/3: passage-wide comparison matches hand-calculated fastest and fixed timelines", t => {
  const { fixed, fastest, lowWorkload, truncated } = compareSailplans(fixture);
  assert.equal(truncated, false);
  assert.equal(fixed.status, "complete");
  assert.equal(fastest.status, "complete");
  assert.equal(lowWorkload.status, "complete");

  // A is fastest on leg 1 (100 + 12 min including change), C on leg 2
  // (75 + 15 min), and B on leg 3 (60 + 10 min). These per-leg minima
  // form one reachable chain. Starting leg 2 on B would sacrifice at
  // least 38 minutes on leg 1 for the same B→C cost.
  assert.deepEqual(fastest.legs.map(leg => [leg.configuration, leg.change?.startMinute, leg.startMinute, leg.arrivalMinute]), [
    ["A", 0, 12, 112], ["C", 112, 127, 202], ["B", 202, 212, 272],
  ]);
  assert.deepEqual([fastest.arrivalMinute, fastest.changes, fastest.changeMinutes, fastest.workload], [272, 3, 37, 7]);
  assert.deepEqual(fastest.legs[0].change?.samples, [
    { fromMinute: 0, untilMinute: 8, windKn: 6, angleDeg: 120 },
    { fromMinute: 8, untilMinute: 12, windKn: 8, angleDeg: 120 },
  ]);
  assert.equal(fastest.legs[0].samples[0].windKn, 8);
  assert.deepEqual(fixed.legs.map(leg => [leg.configuration, leg.arrivalMinute]), [["B", 150], ["B", 270], ["B", 330]]);
  assert.deepEqual([fixed.changes, fixed.changeMinutes, fixed.workload], [0, 0, 0]);
  assert.deepEqual(fixed.legs[0].samples, [
    { fromMinute: 0, untilMinute: 8, windKn: 6, angleDeg: 120 },
    { fromMinute: 8, untilMinute: 150, windKn: 8, angleDeg: 120 },
  ]);
  assert.deepEqual(lowWorkload, fixed);
  t.diagnostic("Fastest A→C→B arrives at minute 272 (37 min of changes, 7 workload). Fixed and low-workload B→B→B arrive at minute 330 (zero changes).");
});

test("AC2: charging sail-change duration reverses a short-leg decision", () => {
  const short = { courseDeg: 0, distanceNm: 1, periods: [period(60, 6, 120)] };
  const { fastest } = compareSailplans({ ...fixture, legs: [short] });
  assert.equal(fastest.status, "complete");
  assert.equal(fastest.legs[0].configuration, "B");
  assert.equal(fastest.arrivalMinute, 15);
  assert.ok(10 < fastest.arrivalMinute && 10 + 12 > fastest.arrivalMinute);
  const tied = compareSailplans({ ...fixture, legs: [{ ...short, distanceNm: 2.4 }] }).fastest;
  assert.equal(tied.status, "complete");
  assert.equal(tied.arrivalMinute, 36);
  assert.equal(tied.legs[0].configuration, "B", "ties prefer lower workload");
});

test("AC1/2: unavailable equipment and transition compatibility exclude alternatives", () => {
  for (const constrained of [
    { ...fixture, equipment: fixture.equipment.filter(item => item !== "pole") },
    { ...fixture, clearForedeck: false },
  ]) {
    const { fastest } = compareSailplans(constrained);
    assert.equal(fastest.status, "complete");
    assert.ok(fastest.legs.every(leg => leg.configuration !== "C"));
    assert.ok(fastest.arrivalMinute > 272);
  }
  const short = { courseDeg: 0, distanceNm: 10, periods: [period(6, 6, 120), period(7, 15, 120), period(160, 6, 120)] };
  const { fastest } = compareSailplans({ ...fixture, legs: [short] });
  assert.equal(fastest.status, "complete");
  assert.equal(fastest.legs[0].configuration, "B", "a transient transition envelope breach excludes A");
});

test("AC3/4: missing weather, unsupported polar and modeled zero stay distinct", () => {
  const leg = { courseDeg: 0, distanceNm: 1 };
  for (const [periods, reason] of [
    [[{ untilMinute: 60, weather: null }], "missing sailing weather"],
    [[period(60, 5, 120)], "unsupported polar conditions"],
  ] as const) {
    const { fixed, fastest, lowWorkload } = compareSailplans({ ...fixture, legs: [{ ...leg, periods }] });
    for (const result of [fixed, fastest, lowWorkload]) {
      assert.equal(result.status, "unknown");
      assert.ok(!Object.hasOwn(result, "arrivalMinute"));
    }
    assert.equal(fixed.reason, reason);
  }
  const handlingGap = compareSailplans({ ...fixture, initial: "C", legs: [{ ...leg, periods: [
    period(4, 12, 120), { untilMinute: 5, weather: null }, period(60, 12, 120),
  ] }] });
  assert.equal(handlingGap.fastest.status, "unknown");
  assert.equal(handlingGap.fastest.reason, "missing transition weather");
  const zero = compareSailplans({ ...fixture, initial: "D", legs: [{ ...leg, periods: [period(60, 6, 120)] }] }).fixed;
  assert.deepEqual(zero, { status: "infeasible", reason: "no modeled progress", leg: 1 });
  const excluded = compareSailplans({ ...fixture, initial: "C", legs: [{ ...leg, periods: [period(60, 12, 120)] }] }).fixed;
  assert.deepEqual(excluded, { status: "infeasible", reason: "configuration envelope", leg: 1 });
});

test("AC4: malformed inputs reject early, budget exhaustion stays unknown, deterministic and immutable", () => {
  const leg = fixture.legs[0];
  for (const invalid of [
    { ...fixture, departureMinute: Infinity }, { ...fixture, legs: Array(9).fill(leg) },
    { ...fixture, legs: [{ ...leg, distanceNm: 0 }] },
    { ...fixture, legs: [{ ...leg, periods: [period(8, 6, 120), period(8, 8, 120)] }] },
    { ...fixture, legs: [{ ...leg, periods: Array(17).fill(period(8, 6, 120)) }] },
    { ...fixture, legs: [{ ...leg, periods: [period(8, NaN, 120)] }] },
  ]) assert.throws(() => compareSailplans(invalid), RangeError);
  const heavy = compareSailplans({ ...fixture, legs: Array(8).fill({
    courseDeg: 0, distanceNm: 5, periods: [period(limits.minutes, 12, 170)],
  }) });
  assert.ok(heavy.candidates <= limits.candidates && heavy.weatherSamples <= limits.weatherSamples);
  assert.equal(heavy.truncated, true);
  assert.equal(heavy.fastest.status, "unknown");
  assert.ok(!Object.hasOwn(heavy.fastest, "arrivalMinute"));
  const catalogBefore = structuredClone(configurations);
  const before = structuredClone(fixture);
  assert.deepEqual(compareSailplans(fixture), compareSailplans(fixture));
  assert.deepEqual(fixture, before);
  assert.deepEqual(configurations, catalogBefore);
});
