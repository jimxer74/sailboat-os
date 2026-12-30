import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, resourceRules } from "../src/assess.js";
import type { Evidence } from "../src/evidence.js";
import { viewPassage as judge } from "../src/passage.js";
import { viewReserves, writeArrival, type Arrival } from "../src/passage-reserves.js";
import { evidenceOf, rewind, startRun, step, type Run } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { scenarioText, supplied } from "./helpers.js";

const HOUR = 3_600_000;
const scenario = supplied("passage-reserves");
const runTo = (hours: number): Run => {
  let run = startRun(scenario);
  for (let n = 0; n < hours; n += 1) run = step(run);
  return run;
};
/** Evidence at the start, 05:00 on Monday, with something changed. */
const evidence = (change: (evidence: Evidence) => void = () => {}, hours = 0): Evidence => {
  const copy = structuredClone(evidenceOf(runTo(hours)));
  change(copy);
  return copy;
};
const viewPassage = (from: Evidence, goal: null) => judge(from, goal, resourceRules(from).staleAfterMs)!;
const DAYS = { mon: 0, tue: 1, wed: 2 } as const;
const see = (from: Evidence, day: keyof typeof DAYS = "wed") => {
  const plan = from.passage!.plans.at(-1)!;
  // Leaving at 09:00.
  const departure = scenario.start + (4 + 24 * DAYS[day]) * HOUR;
  return viewReserves(from, plan, departure, departure + 5 * HOUR, resourceRules(from).staleAfterMs)!;
};
const near = (actual: number | undefined, expected: number, what = "") => assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-6, `${what} ${actual} is not ${expected}`);
const say = (arrival: Arrival) => { const { amount, note } = writeArrival(arrival); return [amount, note].filter(Boolean).join(" "); };
const supplies = (from: Evidence) => from.passage!.plans[0]!.supplies!;

test("water counts the wait at anchor use and the passage at passage use", () => {
  // 105 L. Monday 4 h, Tuesday 28 h and Wednesday 52 h of waiting at 30 or 40 L a day, then 5 h at 36 or 48.
  for (const [day, usual, higher] of [["mon", 105 - 5 - 7.5, 105 - 20 / 3 - 10], ["tue", 105 - 35 - 7.5, 105 - 140 / 3 - 10], ["wed", 105 - 65 - 7.5, 105 - 260 / 3 - 10]] as const) {
    const { water } = see(evidence(), day);
    near(water.usual?.left, usual, day);
    near(water.higher?.left, higher, day);
    near(water.higher?.margin, higher - 30, day);
    assert.equal(water.now, 105, "what is in the tank now stays what was read");
  }
  assert.equal(say(see(evidence(), "tue").water), "48–63 L");
  assert.equal(say(see(evidence()).water), "8–33 L below reserve at higher use");
});

test("fuel counts the stated engine hours, never the length of the passage", () => {
  const { fuel } = see(evidence());
  near(fuel.usual?.left, 30 - 3 * 2.5);
  near(fuel.higher?.left, 30 - 5 * 3.5);
  assert.equal(say(fuel), "13–23 L below reserve at higher use");
  // Other diesel: 0.5 L an hour while the engine runs, and 2.4 L a day in the 57 h less the engine hours.
  const more = see(evidence((e) => { e.resources.fuel!.otherLPerH = 0.5; supplies(e).fuel!.engineOffLPerDay = 2.4; })).fuel;
  near(more.usual?.left, 30 - 3 * 3 - 5.4);
  near(more.higher?.left, 30 - 5 * 4 - 5.2);
});

test("no engine hours at all is a statement, and hours not given are unknown", () => {
  const none = see(evidence((e) => { Object.assign(supplies(e).fuel!, { engineHoursUsual: 0, engineHoursHigher: 0 }); e.resources.fuel!.engine = null; })).fuel;
  assert.deepEqual([none.usual, none.higher, say(none)], [{ left: 30, margin: 15 }, { left: 30, margin: 15 }, "30 L"]);
  const change = (values: object) => say(see(evidence((e) => Object.assign(supplies(e).fuel!, values))).fuel);
  assert.equal(change({ engineHoursUsual: null }), "-- Engine hours not given");
  assert.equal(change({ engineHoursHigher: null }), "23 L higher use not known");
  assert.equal(change({ engineOffLPerDay: null }), "-- Other diesel use not given");
  assert.equal(say(see(evidence((e) => { supplies(e).fuel = null; })).fuel), "-- Engine hours not given");
  assert.equal(say(see(evidence((e) => { e.resources.fuel!.engine!.usualLPerH = null; })).fuel), "-- Engine burn not known");
  assert.equal(say(see(evidence((e) => { e.resources.fuel!.otherLPerH = null; })).fuel), "-- Engine burn not known");
});

test("use at anchor is never taken for use on passage", () => {
  const change = (values: object) => say(see(evidence((e) => Object.assign(supplies(e).water!, values))).water);
  assert.equal(change({ usualLPerDay: null }), "-- Water use on passage not given");
  assert.equal(change({ higherLPerDay: null }), "33 L higher use not known");
  assert.equal(say(see(evidence((e) => { e.resources.water!.usualLPerDay = null; })).water), "-- Water use at anchor not given");
  assert.equal(viewReserves(evidence(), { ...scenario.passage!.plans[0]!, supplies: undefined }, scenario.start, scenario.start + HOUR, HOUR), null);
});

test("missing, old, future or impossible figures leave the arrival unknown", () => {
  const water = (change: (e: Evidence) => void) => say(see(evidence(change)).water);
  const fuel = (change: (e: Evidence) => void) => say(see(evidence(change)).fuel);
  assert.equal(water((e) => { e.resources.water!.level = null; }), "-- Water level not known");
  assert.equal(water((e) => { e.resources.water!.level!.value = 99_999; }), "-- Water level not known");
  assert.equal(water((e) => { e.resources.water!.level!.observedAt -= 2 * HOUR; }), "-- Water level not known");
  assert.equal(water((e) => { e.resources.water!.reserveL = null; }), "-- Water reserve not known");
  assert.equal(water((e) => { e.resources.water = null; }), "-- Tank not set up");
  assert.equal(fuel((e) => { e.resources.fuel!.report = null; }), "-- Fuel level not known");
  assert.equal(fuel((e) => { e.resources.fuel!.report!.litres = 500; }), "-- Fuel level not known");
  assert.equal(fuel((e) => { e.resources.fuel!.report!.at = e.now + 1; }), "-- Fuel level not known");
  assert.equal(say(see(evidence(undefined, 21)).fuel), "-- Fuel level not known", "the report is too old by Tuesday 02:00");
});

test("assumptions have to hold until arrival, not only now", () => {
  const until = (hours: number) => evidence((e) => { supplies(e).expiresAt = e.now + hours * HOUR; });
  assert.equal(say(see(until(57)).water), "8–33 L below reserve at higher use");
  assert.equal(say(see(until(56)).water), "-- Figures not valid until arrival");
  assert.equal(say(see(until(56)).fuel), "-- Figures not valid until arrival");
  assert.equal(say(see(until(56), "tue").water), "48–63 L");
});

test("a tank already below its reserve is said, also when the arrival is unknown", () => {
  const low = evidence((e) => { e.resources.water!.level!.value = 25; supplies(e).water = null; });
  assert.equal(say(see(low).water), "-- at or below reserve now. Water use on passage not given");
  assert.equal(writeArrival(see(low).water).concern, true);
  const empty = see(evidence((e) => { e.resources.water!.level!.value = 25; })).water;
  assert.deepEqual([empty.usual, say(empty)], [{ left: 0, margin: -30 }, "0 L below reserve"]);
  const exact = see(evidence((e) => { e.resources.fuel!.report!.litres = 22.5; })).fuel;
  assert.equal(say({ ...exact, higher: exact.usual }), "15 L at reserve");
});

test("fuel counts the engine hours that were given, or the estimate when that is more", () => {
  const from = evidence();
  const plan = from.passage!.plans[0]!;
  const departure = scenario.start + 28 * HOUR;
  const left = (motoringH: number) => { const { fuel } = viewReserves(from, plan, departure, departure + 5 * HOUR, resourceRules(from).staleAfterMs, motoringH)!; return [fuel.usual?.left, fuel.higher?.left]; };
  assert.deepEqual(left(2), [22.5, 12.5], "3 and 5 hours were given");
  assert.deepEqual(left(4), [20, 12.5]);
  plan.supplies!.fuel!.engineHoursUsual = null;
  assert.deepEqual(left(4)[0], undefined, "an estimate does not stand in for hours that were not given");
});

test("the tanks change what is said about a start time but not the weather, and neither changes the advice", () => {
  const plain = evidence();
  const dry = evidence((e) => { e.resources.water!.level!.value = 31; });
  const weather = (from: Evidence) => viewPassage(from, null).periods.flatMap(({ hours }) => hours.map(({ level, sample, over, room }) => ({ possible: level === "good" || level === "catch", sample, over, room })));
  assert.deepEqual(weather(dry), weather(plain));
  const old = evidence(undefined, 15);
  assert.deepEqual([viewPassage(old, null).problem, viewPassage(old, null).windows], ["Forecast expired", []]);
  assert.equal(say(see(old, "tue").water), "55–63 L", "worked out, but no reason to go");
  const newer = evidence((e) => { e.passage!.forecasts.push({ ...structuredClone(e.passage!.forecasts[0]!), issuedAt: e.now, receivedAt: e.now, expiresAt: e.now + HOUR, intervals: [] }); });
  assert.equal(viewPassage(newer, null).problem, "Not known");
  assert.deepEqual(see(newer), see(plain));
  assert.deepEqual(assess(plain), assess(evidence((e) => { e.passage = null; })));
});

test("nothing is changed by looking, and a replay gives the same", () => {
  const run = runTo(6);
  const before = structuredClone(run);
  const first = see(evidenceOf(run));
  assert.deepEqual(run, before);
  let again = rewind(run);
  assert.deepEqual(see(evidenceOf(again)), see(evidence()));
  while (again.now < run.now) again = step(again);
  assert.deepEqual(see(evidenceOf(again)), first);
});

test("supplies are checked when a scenario is read, and may be left out", () => {
  const errors = (change: (supplies: any, plan: any) => void) => {
    const raw = JSON.parse(scenarioText("passage-reserves"));
    change(raw.passage.plans[0].supplies, raw.passage.plans[0]);
    const result = parseScenario(JSON.stringify(raw));
    return result.ok ? "" : result.errors.join("\n");
  };
  assert.equal(errors(() => {}), "");
  assert.equal(errors((_, plan) => delete plan.supplies), "");
  for (const [change, expected] of [
    [(s: any) => (s.refillL = 100), /supplies\.refillL: is not a known field/],
    [(s: any) => (s.water.higherLPerDay = 10), /water\.higherLPerDay: must not be below/],
    [(s: any) => (s.water.usualLPerDay = 0), /water\.usualLPerDay: must be from 1/],
    [(s: any) => delete s.fuel.engineHoursUsual, /engineHoursUsual: is missing\. Use null/],
    [(s: any) => (s.fuel.engineHoursHigher = 6), /engineHoursHigher: must be from 0 to 5/],
    [(s: any, plan: any) => (plan.segments[1].propulsion = "motor"), /engineHoursUsual: must be from 4 to 5/],
  ] as const) assert.match(errors(change), expected);
});
