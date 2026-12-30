import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceRules } from "../src/assess.js";
import { viewResources } from "../src/resources.js";
import { evidenceOf, rewind, startRun, step, type Run } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { scenarioText, supplied } from "./helpers.js";

const file = "predictive-energy";
const initial = startRun(supplied(file));
const half = step(initial);
const revision = step(half);
function trend(run: Run, activities = 0) {
  const evidence = evidenceOf(run);
  return viewResources(evidence, resourceRules(evidence), { activities, litresPerDay: null }).energy!;
}

test("capped POA and essential load drive both Trend lines, with one optional Wh debit", () => {
  const before = structuredClone(initial);
  const base = trend(initial);
  assert.equal(base.complete, true);
  assert.equal(base.now, 3000);
  // 500 Wp × 0.8 × 1000/1000 clipped to 300 W, or 200 W at half irradiance.
  // Three hours less 100 W steady demand, then an optional 600 Wh meal.
  assert.deepEqual(base.usual[1], { hours: 3, level: 3600 });
  assert.equal(base.worse[1]?.level, 3300);
  assert.equal(trend(initial, 1).usual[1]?.level, 3000);
  assert.equal(trend(initial, 1).worse[1]?.level, 2700);
  assert.equal(trend(initial, 2).usual[1]?.level, 2400);
  assert.deepEqual(initial, before);
  assert.deepEqual(trend(initial), base);
  assert.equal(trend(startRun(supplied("settled-anchorage"))).model, undefined);
});

test("only received revisions affect the remaining fraction of a forecast interval", () => {
  const stock = evidenceOf(initial).instruments.houseSoc?.value;
  assert.equal(evidenceOf(initial).resources.energy?.forecasts.length, 1);
  assert.equal(evidenceOf(half).resources.energy?.forecasts.length, 1);
  assert.deepEqual(trend(half).usual[1], { hours: 2.5, level: 3500 });
  assert.equal(evidenceOf(revision).resources.energy?.forecasts.length, 2);
  assert.equal(trend(revision).model?.receivedAt, revision.now);
  // Revised POA of 250/125 W/m² yields 100/50 W for the remaining two hours.
  assert.deepEqual(trend(revision).usual[1], { hours: 2, level: 3000 });
  assert.equal(trend(revision).worse[1]?.level, 2900);
  assert.equal(evidenceOf(revision).instruments.houseSoc?.value, stock);
  assert.deepEqual(trend(rewind(revision)), trend(initial));
  assert.deepEqual(trend(step(step(rewind(revision)))), trend(revision));
  const expired = trend({ ...initial, now: initial.scenario.end });
  assert.equal(expired.now, 3000);
  assert.equal(expired.complete, false);
  assert.equal(expired.summary, "Solar forecast expired");
  assert.deepEqual(expired.usual, []);
  assert.ok(expired.model?.reasons.includes("0: irradiance: expired"));
});

test("no array, no cap, expired or future configuration never imply uncapped charging", () => {
  const inputs = initial.scenario.energy!;
  const array = inputs.solarArray!;
  for (const solarArray of [null, { ...array, chargeLimitW: null }, { ...array, expiresAt: initial.now },
    { ...array, enteredAt: half.now }]) {
    const run = { ...initial, scenario: { ...initial.scenario, energy: { ...inputs, solarArray } } };
    const result = trend(run);
    assert.equal(result.now, 3000);
    assert.equal(result.complete, false);
    assert.deepEqual(result.usual, []);
    assert.ok(result.model?.reasons.length);
    assert.equal(result.summary, "Solar configuration unavailable");
  }
});

test("missing irradiance stops the balance at the last supported boundary", () => {
  const run = structuredClone(initial);
  const forecast = run.scenario.energy!.forecasts[0]!;
  forecast.irradiance!.poaWm2[1] = null;
  forecast.irradiance!.lowPoaWm2[1] = null;
  const result = trend(run);
  assert.equal(result.complete, false);
  assert.equal(result.usual.at(-1)?.hours, 3);
  assert.match(result.summary, /Known only until/);
  const later = { ...initial, now: initial.now + 17 * 60000 };
  assert.ok(Math.abs(trend(later).usual[1]!.level - (3000 + 200 * 163 / 60)) < 1e-6);
});

test("strict import rejects mixed bases, higher sensitivity, invalid units and reversed receipt", () => {
  for (const fields of [{ generationWh: [100] }, { lowPoaWm2: [2000] }, { poaWm2: [-1] },
    { issuedAt: "2027-06-14T09:10Z" }, { cloudPercent: 50 }]) {
    const raw = JSON.parse(scenarioText(file));
    Object.assign(raw.resources.energy.forecasts[0], fields);
    assert.equal(parseScenario(JSON.stringify(raw)).ok, false);
  }
});
