import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, resourceRules } from "../src/assess.js";
import type { Evidence, FuelEvidence } from "../src/evidence.js";
import { viewFuel } from "../src/fuel.js";
import { viewResources } from "../src/resources.js";
import { atEnd, evidenceOf, startRun, step } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { scenarioText, supplied } from "./helpers.js";

const HOUR = 3_600_000;
const NOW = Date.UTC(2027, 5, 14, 6);
const base: FuelEvidence = {
  enteredAt: NOW - HOUR, expiresAt: NOW + 240 * HOUR, capacityL: 120, reserveL: 15, otherLPerH: 0,
  engine: { operatingPoint: "cruising", usualLPerH: 2.5, higherLPerH: 3.5 },
  report: { at: NOW - HOUR, expiresAt: NOW + 23 * HOUR, litres: 45 },
};
const fuel = (change: Partial<FuelEvidence> = {}, hours = 0, now = NOW) => viewFuel({ ...base, ...change }, now, 0, hours);
const near = (actual: number | null | undefined, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test("engine hours to the reserve, and what ten hours would leave", () => {
  const before = structuredClone(base);
  const view = fuel({}, 10);
  near(view.hours?.usual, 12);
  near(view.hours?.higher, 30 / 3.5);
  near(view.tried?.usual.left, 20);
  near(view.tried?.usual.margin, 5);
  near(view.tried?.higher?.left, 10);
  near(view.tried?.higher?.margin, -5);
  assert.deepEqual([view.now, view.concern, view.complete], [45, null, true], "trying hours burns nothing and raises nothing");
  assert.equal(view.summary, "Reserve in 8.6–12 engine hours");
  assert.deepEqual(base, before);
  near(fuel({ otherLPerH: 0.5 }).hours?.usual, 10);
  near(fuel({}, 99).tried?.usual.left, 0);
});

test("time at anchor uses no fuel", () => {
  assert.deepEqual(fuel({}, 0, NOW + 20 * HOUR).hours, fuel().hours);
});

test("what is missing stays unknown, and the fuel that is known is kept", () => {
  const engine = base.engine!;
  for (const [change, summary] of [
    [{ engine: null }, "No fuel burn"],
    [{ engine: { ...engine, usualLPerH: null } }, "No fuel burn"],
    [{ otherLPerH: null }, "Other diesel use not known"],
    [{ reserveL: null }, "No fuel reserve"],
    [{ expiresAt: NOW }, "Fuel reserve too old"],
  ] as [Partial<FuelEvidence>, string][]) {
    const view = fuel(change, 10);
    assert.deepEqual([view.now, view.hours, view.tried, view.usual, view.complete, view.summary], [45, null, null, [], false, summary]);
  }
  const noHigher = fuel({ engine: { ...engine, higherLPerH: null } }, 10);
  near(noHigher.hours?.usual, 12);
  assert.deepEqual([noHigher.hours?.higher, noHigher.tried?.higher, noHigher.complete], [null, null, false]);
  assert.match(noHigher.summary, /Higher burn not known/);
  for (const report of [null, { ...base.report!, expiresAt: NOW }, { ...base.report!, at: NOW + 1 }, { ...base.report!, litres: 121 }, { ...base.report!, litres: NaN }]) {
    const view = fuel({ report }, 10);
    assert.deepEqual([view.now, view.hours, view.tried, view.concern], [null, null, null, null]);
    assert.match(view.unknown!, /not known|too old/);
  }
});

test("an old reading or reserve never takes a warning away without a word", () => {
  assert.equal(fuel({ report: { ...base.report!, litres: 15 } }).concern, "Fuel is at or below your reserve");
  assert.equal(fuel({ report: { ...base.report!, litres: 14 }, engine: null }).concern, "Fuel is at or below your reserve", "no burn is needed to know this");
  assert.match(fuel({ report: { at: NOW - 9 * HOUR, expiresAt: NOW, litres: 14 } }).unknown!, /at or below your reserve, and that has not been ruled out/);
  assert.match(fuel({ report: { ...base.report!, litres: 14 }, expiresAt: NOW }).unknown!, /14 L of fuel, but the reserve entered can no longer be used/);
});

test("the demonstration: known, too old, then below the reserve in every context", () => {
  const seen: string[] = [];
  for (let run = startRun(supplied("fuel-autonomy")); ; run = step(run)) {
    const evidence = evidenceOf(run);
    const at = (value: Evidence["physicalContext"]["value"]) => assess({ ...evidence, physicalContext: { value, reportedAt: evidence.now } });
    const views = (["at-anchor", "moored", "underway"] as const).map(at);
    const left = viewResources(evidence, resourceRules(evidence)).fuel!.now;
    if (seen.at(-1) !== String(left)) seen.push(String(left));
    for (const view of views) {
      assert.equal(view.headline === "Fuel is at or below your reserve" && view.level === "warning", left === 14);
      assert.equal(view.limits.some((limit) => /fuel report/.test(limit)), left === null);
    }
    if (atEnd(run)) break;
  }
  assert.deepEqual(seen, ["45", "null", "14"], "the later report is not known early");
});

test("impossible fuel is rejected, and a file without it still runs", () => {
  const cases: [string, (fuel: any) => void, RegExp][] = [
    ["an engine that burns nothing", (f) => (f.engine.usualLPerH = 0), /usualLPerH: must be/],
    ["a higher burn below the usual", (f) => (f.engine.higherLPerH = 1), /higherLPerH: must not be below/],
    ["more than the tank holds", (f) => (f.reports[0].litres = 200), /litres: must be/],
    ["a reserve above the tank", (f) => (f.reserveL = 130), /reserveL: must not be above/],
    ["reports out of order", (f) => f.reports.reverse(), /reports/],
    ["left-out other use", (f) => delete f.otherLPerH, /otherLPerH: is missing/],
    ["an unknown field", (f) => (f.plannedRefillL = 50), /plannedRefillL: is not a known field/],
  ];
  for (const [what, change, expected] of cases) {
    const file = JSON.parse(scenarioText("fuel-autonomy"));
    change(file.resources.fuel);
    const result = parseScenario(JSON.stringify(file));
    assert.ok(!result.ok, what);
    assert.match(result.errors.join(" "), expected, what);
  }
  const evidence = evidenceOf(startRun(supplied("settled-anchorage")));
  assert.equal(viewResources(evidence, resourceRules(evidence)).fuel, null);
});
