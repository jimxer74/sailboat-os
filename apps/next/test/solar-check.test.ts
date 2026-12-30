import assert from "node:assert/strict";
import { test } from "node:test";
import { assess } from "../src/assess.js";
import { solarProblem, viewPower, viewSolar } from "../src/power.js";
import { evidenceOf, rewind, startRun, step, type Run } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { scenarioText, supplied } from "./helpers.js";

const STALE = 15 * 60_000;
const start = startRun(supplied("solar-check"));
const after = (steps: number, from: Run = start) => Array.from({ length: steps }).reduce<Run>((run) => step(run), from);
const at = (steps: number) => viewSolar(evidenceOf(after(steps)), STALE)!;
const changed = (change: (check: any, energy: any) => void) => {
  const file = JSON.parse(scenarioText("solar-check"));
  change(file.resources.energy.solarCheck, file.resources.energy);
  return parseScenario(JSON.stringify(file));
};
const judged = (change: (check: any, energy: any) => void) => {
  const result = changed(change);
  assert.ok(result.ok, JSON.stringify(result));
  return viewSolar(evidenceOf(startRun(result.scenario)), STALE)!;
};

test("each step of the demonstration gives its own case", () => {
  const normal = at(0);
  assert.deepEqual([normal.status, normal.actualW, normal.expected], ["within-expected", 330, { lowW: 315, highW: 357 }]);
  assert.deepEqual([at(2).status, at(2).actualW], ["below-expected", 200]);
  assert.deepEqual([3, 4, 5].map((n) => [at(n).status, at(n).actualW, at(n).expected, solarProblem(at(n))]), [
    ["unassessed", 360, null, "No current sunlight reading"],
    ["unassessed", 90, null, "Battery full"],
    ["unassessed", null, null, "No current solar reading"],
  ]);
  assert.ok(at(4).potential, "what the sun could give stays separate");
});

test("the output judged is the one shown, and a replay gives the same results", () => {
  for (let n = 0; n <= 6; n += 1) {
    const shown = viewPower(evidenceOf(after(n)), STALE)!.sources.map(({ watts }) => watts);
    if (at(n).actualW !== null) assert.equal(at(n).actualW, shown.reduce((sum: number, watts) => sum + watts!, 0));
    else assert.deepEqual(shown, [null, null]);
    assert.deepEqual(viewSolar(evidenceOf(after(n, rewind(after(6)))), STALE), at(n));
  }
});

test("a reading counts only once it is received", () => {
  const seen = evidenceOf(after(3)).resources.energy!.solarCheck!;
  assert.equal(seen.sun!.observedAt, after(2).now, "the 11:30 reading arrives at 11:40");
  assert.equal(judged((check) => { for (const reading of check.sun) reading.receivedAt = "2027-06-14T07:00:01Z"; check.sun = check.sun.slice(0, 1); }).basis.irradiance, null);
  assert.equal(judged((check) => (check.array.enteredAt = "2027-06-14T07:01Z")).basis.config, null);
});

test("one missing or unfit reading leaves it unassessed", () => {
  const cases: [string, (check: any, energy: any) => void, string][] = [
    ["no sunlight", (c) => (c.sun = []), "No current sunlight reading"],
    ["not for the whole array", (c) => (c.sun[0].representative = false), "Sunlight reading not usable"],
    ["another array", (c) => (c.sun[0].arrayId = "other"), "Sunlight reading not usable"],
    ["no battery reading", (c) => (c.harvest = []), "No current battery and use reading"],
    ["a limited battery", (c) => (c.harvest[0].bms = "limited"), "Battery is limiting the charge"],
    ["no headroom", (c) => (c.harvest[0].availableChargeW = 100), "Not enough use for all the sun, or not known"],
    ["no array", (c) => (c.array = null), "Panel details not usable"],
    ["weak sun", (c) => (c.sun[0].poaWm2 = 10), "Too little sun"],
    ["one controller without a meter", (_, e) => (e.sources[1].watts = null), "No current solar reading"],
  ];
  for (const [what, change, words] of cases) {
    const result = judged(change);
    assert.deepEqual([result.status, result.expected, solarProblem(result)], ["unassessed", null, words], what);
  }
  const broken = evidenceOf(start);
  const energy = broken.resources.energy!;
  const nonsense = viewSolar({ ...broken, resources: { ...broken.resources, energy: { ...energy, sources: energy.sources!.map((source) => ({ ...source, reading: { ...source.reading!, value: 99_999 } })) } } }, STALE)!;
  assert.deepEqual([nonsense.status, nonsense.actualW], ["unassessed", null], "a broken meter is not a high output");
});

test("a low output raises nothing, in any context", () => {
  const evidence = evidenceOf(after(2));
  for (const value of ["at-anchor", "moored", "underway"] as const) assert.doesNotMatch(JSON.stringify(assess({ ...evidence, physicalContext: { value, reportedAt: evidence.now } })), /solar/i);
});

test("scenarios without the check have nothing judged, and the replay is never mixed with it", () => {
  for (const name of ["settled-anchorage", "electrical-replay", "predictive-energy"]) assert.equal(viewSolar(evidenceOf(startRun(supplied(name))), STALE), null, name);
  const replay = evidenceOf(startRun(supplied("electrical-replay")));
  const check = evidenceOf(start).resources.energy!.solarCheck!;
  assert.equal(viewSolar({ ...replay, resources: { ...replay.resources, energy: { ...replay.resources.energy!, solarCheck: check } } }, STALE), null);
});

test("an impossible check is rejected", () => {
  const cases: [string, (check: any, energy: any) => void, RegExp][] = [
    ["received before it was taken", (c) => (c.sun[0].receivedAt = "2027-06-14T06:59Z"), /receivedAt: must not be before observedAt/],
    ["a controller that is not fitted", (c) => (c.array.controllers = ["Port solar", "Other"]), /controllers: must name every solar source/],
    ["a controller left out", (c) => (c.array.controllers = ["Port solar"]), /controllers: must name every solar source/],
    ["no solar source", (_, e) => (e.sources = null), /sources/],
    ["losses the wrong way round", (c) => (c.array.retainedLow = 0.9), /retainedLow: must not be above/],
    ["an unsaid qualification", (c) => delete c.sun[0].representative, /representative: must be true or false/],
    ["an unknown stage", (c) => (c.harvest[0].stage = "boost"), /stage: must be one of/],
    ["readings out of order", (c) => c.sun.reverse(), /times must increase/],
    ["an unknown field", (c) => (c.forecastWm2 = 1), /forecastWm2: is not a known field/],
  ];
  for (const [what, change, expected] of cases) {
    const result = changed(change);
    assert.ok(!result.ok, what);
    assert.match(result.errors.join(" "), expected, what);
  }
});
