import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, resourceRules } from "../src/assess.js";
import type { Evidence } from "../src/evidence.js";
import { nextLocalHour, NO_CHANGE, viewResources, type WhatIf, writeDays } from "../src/resources.js";
import { atEnd, evidenceOf, report, rewind, startRun, step, type Run } from "../src/run.js";
import { litresAt, parseScenario } from "../src/scenario.js";
import { scenarioText, supplied, SUPPLIED } from "./helpers.js";

const HOUR = 3_600_000;
const after = (name: string, steps: number): Run => {
  let run = startRun(supplied(name));
  for (let n = 0; n < steps; n += 1) run = step(run);
  return run;
};
const view = (evidence: Evidence, whatIf?: WhatIf) => viewResources(evidence, resourceRules(evidence), whatIf);
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message ?? ""} ${actual} is not ${expected}`);

/** Midnight UTC with round numbers: 2 kWh in a 4 kWh battery, 100 W in use, no sun, and 100 L at 24 L a day. */
const NOW = Date.parse("2027-06-14T00:00Z");
const by = { enteredAt: NOW - HOUR, expiresAt: NOW + 1000 * HOUR };
const hand = (energy: object = {}, water: object = {}): Evidence => {
  const flat = Array.from({ length: 72 }, () => 0);
  return {
    now: NOW,
    utcOffsetMinutes: 0,
    instruments: { houseSoc: { value: 50, observedAt: NOW } },
    resources: {
      energy: { ...by, usableWh: 4000, reserveWh: 1000, essentialW: 100, activity: { name: "Cooking", wh: 500, localHour: 2 }, forecasts: [{ issuedAt: NOW - HOUR, receivedAt: NOW, expiresAt: NOW + 12 * HOUR, startsAt: NOW, stepHours: 1, generationWh: flat, lowGenerationWh: null }], ...energy },
      water: { ...by, tankL: 200, reserveL: 28, usualLPerDay: 24, higherLPerDay: 48, level: { value: 100, observedAt: NOW }, ...water },
    },
  } as unknown as Evidence;
};

test("the outlook follows the battery reading, the use and the optional choice", () => {
  const plain = view(hand()).energy!;
  assert.equal(plain.now, 2000);
  // 100 Wh an hour from 2000 Wh: 1000 Wh after 10 h, and below it after 11.
  assert.equal(plain.usual[10]!.level, 1000);
  assert.equal(plain.concern, "Battery below reserve by Mon 11:00");
  const cooking = view(hand(), { activities: 1, litresPerDay: null }).energy!;
  assert.deepEqual(cooking.usual.slice(2, 4).map(({ level }) => level), [1800, 1200], "500 Wh more, in the hour it happens");
  assert.equal(cooking.concern, "Battery below reserve by Mon 06:00");
  assert.equal(cooking.now, 2000, "what there is now does not change");
});

test("part of a forecast hour counts for its share", () => {
  const evidence = hand({ forecasts: [{ issuedAt: NOW - HOUR, receivedAt: NOW, expiresAt: NOW + 12 * HOUR, startsAt: NOW - HOUR / 2, stepHours: 1, generationWh: [200, ...Array.from({ length: 72 }, () => 0)], lowGenerationWh: null }] });
  const [first, second] = view(evidence).energy!.usual;
  assert.deepEqual([first, second], [{ hours: 0, level: 2000 }, { hours: 0.5, level: 2050 }], "half of 200 Wh in, 50 Wh out");
});

test("water reaches the reserve sooner with higher use, and a tried use changes only the outlook", () => {
  const usual = view(hand()).water!;
  assert.equal(usual.summary, "Reserve in 1–3 days");
  assert.equal(usual.concern, "Water reserve reached in 1–3 days");
  near(usual.usual.at(-1)!.level, 28);
  const less = view(hand(), { activities: 0, litresPerDay: 12 }).water!;
  assert.equal(less.summary, "Reserve in 2–6 days");
  assert.equal(less.now, 100);
  assert.equal(view(hand({}, { level: { value: 28, observedAt: NOW } })).water!.concern, "Water is at or below your reserve");
});

test("missing or old inputs leave the future unknown, and keep what is still known", () => {
  const cases: [Evidence, "energy" | "water", number | null, RegExp][] = [
    [hand({ forecasts: [] }), "energy", 2000, /^No solar forecast$/],
    [hand({ expiresAt: NOW }), "energy", 2000, /too old/],
    [hand({ essentialW: null }), "energy", 2000, /^No everyday use$/],
    [hand({ usableWh: null }), "energy", null, /^No battery/],
    [hand({}, { usualLPerDay: null }), "water", 100, /^No water use$/],
    [hand({}, { level: null }), "water", null, /^No water reading$/],
    [hand({}, { level: { value: 100, observedAt: NOW - HOUR } }), "water", null, /^Water reading too old$/],
    [hand({}, { level: { value: 99_999, observedAt: NOW } }), "water", null, /^No water reading$/],
  ];
  for (const [evidence, kind, now, summary] of cases) {
    const result = view(evidence)[kind]!;
    assert.match(result.summary, summary);
    assert.equal(result.complete, false, result.summary);
    assert.equal(result.concern, null, result.summary);
    assert.equal(result.now, now, result.summary);
  }
  const stale = hand({ forecasts: [{ issuedAt: NOW - 13 * HOUR, receivedAt: NOW - 12 * HOUR, expiresAt: NOW, startsAt: NOW, stepHours: 1, generationWh: [0], lowGenerationWh: null }] });
  assert.deepEqual([view(stale).energy!.summary, view(stale).energy!.usual, view(stale).energy!.now], ["Solar forecast too old", [], 2000]);
});

test("a gap in the solar forecast ends the outlook there", () => {
  const generationWh = Array.from({ length: 72 }, (_, hour) => (hour === 6 ? null : 0));
  const result = view(hand({ forecasts: [{ issuedAt: NOW - HOUR, receivedAt: NOW, expiresAt: NOW + 12 * HOUR, startsAt: NOW, stepHours: 1, generationWh, lowGenerationWh: null }] })).energy!;
  assert.equal(result.summary, "Known only until Mon 06:00");
  assert.equal(result.usual.at(-1)!.hours, 6);
  assert.equal(result.complete, false);
});

test("a gap in the less-sun forecast alone is never called above reserve", () => {
  const sunny = Array.from({ length: 72 }, () => 100);
  const lower = (gap: number) => sunny.map((_, hour) => (hour === gap ? null : hour < gap ? 100 : 0));
  const of = (lowGenerationWh: (number | null)[]) => view(hand({ forecasts: [{ issuedAt: NOW - HOUR, receivedAt: NOW, expiresAt: NOW + 12 * HOUR, startsAt: NOW, stepHours: 1, generationWh: sunny, lowGenerationWh }] })).energy!;
  assert.deepEqual([of(sunny).summary, of(sunny).complete], ["Lowest 1.0 kWh above reserve", true]);
  // After the gap there would be no sun at all, which must not go unmentioned.
  assert.deepEqual([of(lower(6)).summary, of(lower(6)).complete], ["Lowest 1.0 kWh above reserve. Less sun known only until Mon 06:00", false]);
  assert.deepEqual([of(lower(0)).summary, of(lower(0)).complete], ["Lowest 1.0 kWh above reserve. Less sun not known", false]);
  const early = of(sunny.map((_, hour) => (hour === 20 ? null : 0)));
  assert.match(early.concern!, /if there is less sun$/, "a shortfall before the gap is still raised");
});

test("the supplied runs are steady, low ahead, and unknown", () => {
  for (let run = after("settled-anchorage", 0); ; run = step(run)) {
    const { energy, water } = view(evidenceOf(run));
    assert.deepEqual([energy!.concern, energy!.complete, water!.complete], [null, true, true]);
    assert.match(water!.concern!, /^Water reserve reached in/, "even a full tank lasts less than three weeks");
    if (atEnd(run)) break;
  }
  const sunny = view(evidenceOf(after("changing-anchorage", 4))).energy!;
  assert.equal(sunny.concern, null);
  const cloudy = evidenceOf(after("changing-anchorage", 5));
  assert.match(view(cloudy).energy!.concern!, /if there is less sun$/, "the new forecast shows less sun");
  assert.match(view(cloudy, { activities: 1, litresPerDay: null }).energy!.concern!, /^Battery below reserve by Wed \d\d:00$/);
  assert.match(view(evidenceOf(after("changing-anchorage", 14))).water!.concern!, /^Water reserve/);
  const patchy = view(evidenceOf(after("interrupted-evidence", 12)));
  assert.deepEqual([patchy.energy!.summary, patchy.water!.summary, patchy.water!.now], ["Solar forecast too old", "Water reading too old", null]);
});

test("a reserve concern leads only when the weather and the anchor are quiet", () => {
  const settled = evidenceOf(after("settled-anchorage", 4));
  const low = { ...settled, resources: { ...settled.resources, water: { ...settled.resources.water!, level: { value: 60, observedAt: settled.now } } } };
  const quiet = assess(low);
  assert.deepEqual([quiet.level, quiet.tone], ["warning", "review"]);
  assert.match(quiet.headline, /^Water reserve reached in/);
  assert.match(quiet.details.join(" "), /No wind change to review/);
  const underway = assess({ ...low, physicalContext: { value: "underway", reportedAt: low.now } });
  assert.equal(underway.level, "warning");
  assert.match([underway.headline, ...underway.details].join(" "), /Water reserve reached in/, "the page chosen does not silence it");
  assert.match(underway.limits.join(" "), /as if the yacht stays in one place/);

  const lasting = (days: number) => assess({ ...settled, resources: { ...settled.resources, water: { ...settled.resources.water!, tankL: 9000, reserveL: 0, usualLPerDay: 10, higherLPerDay: 10, level: { value: days * 10, observedAt: settled.now } } } }).level;
  assert.deepEqual([lasting(20), lasting(22)], ["warning", "notice"], "raised within three weeks");

  const dragging = assess(evidenceOf(after("changing-anchorage", 32)));
  assert.equal(dragging.headline, "The yacht is outside the anchor circle");
  assert.equal(dragging.level, "alert");
  assert.match(dragging.details.join(" "), /Water reserve reached/);
});

test("trying a choice changes nothing else, and a replay gives the same outlook", () => {
  const run = after("changing-anchorage", 9);
  const evidence = evidenceOf(run);
  const before = structuredClone({ evidence, advice: assess(evidence), plain: view(evidence) });
  view(evidence, { activities: 2, litresPerDay: 60 });
  assert.deepEqual({ evidence, advice: assess(evidence), plain: view(evidence, NO_CHANGE) }, before);
  let again = rewind(report(run, { kind: "area-reset" }));
  while (again.now < run.now) again = step(again);
  assert.deepEqual(view(evidenceOf(again)), before.plain);
});

test("the tank gives up exactly what is used, and the true use is not in the evidence", () => {
  const scenario = supplied("changing-anchorage");
  const water = scenario.water!;
  near(litresAt({ start: scenario.start, water }, scenario.start + 24 * HOUR), 125 - 30);
  near(litresAt({ start: scenario.start, water }, scenario.end), 125 - 30 - 36);
  const evidence = evidenceOf(startRun(scenario));
  assert.doesNotMatch(JSON.stringify(evidence.resources), /truth|startL|"use"/);
  assert.equal(evidence.resources.energy!.forecasts.length, 1, "later forecasts have not arrived");
});

test("files without resources still run, and say nothing is known", () => {
  for (const name of SUPPLIED) {
    const { resources: _, ...old } = JSON.parse(scenarioText(name));
    const result = parseScenario(JSON.stringify(old));
    assert.ok(result.ok, name);
    assert.deepEqual(evidenceOf(startRun(result.scenario)).resources, { energy: null, water: null, fuel: null });
  }
});

test("impossible resources are rejected", () => {
  const cases: [string, (r: any) => void, RegExp][] = [
    ["a daily total", (r) => (r.energy.forecasts[0].stepHours = 24), /stepHours: must be from 1 to 3/],
    ["a reserve above the capacity", (r) => (r.energy.reserveWh = 9000), /reserveWh: must not be above/],
    ["more in the worse case", (r) => (r.energy.forecasts[0].lowGenerationWh = r.energy.forecasts[0].generationWh.map(() => 5000)), /lowGenerationWh: must not be above/],
    ["a tank that runs dry", (r) => (r.water.use[0].litresPerDay = 900), /more than the tank holds/],
    ["a left-out value", (r) => delete r.water.reserveL, /reserveL: is missing/],
    ["an unknown field", (r) => (r.water.watermaker = 1), /watermaker: is not a known field/],
  ];
  for (const [what, change, expected] of cases) {
    const file = JSON.parse(scenarioText("changing-anchorage"));
    change(file.resources);
    const result = parseScenario(JSON.stringify(file));
    assert.ok(!result.ok, what);
    assert.match(result.errors.join(), expected, what);
  }
});

test("the next local hour is today until it has passed", () => {
  const at = (time: string) => new Date(nextLocalHour(Date.parse(time), 18, 180)).toISOString();
  assert.equal(at("2027-06-14T15:00Z"), "2027-06-14T15:00:00.000Z");
  assert.equal(at("2027-06-14T15:01Z"), "2027-06-15T15:00:00.000Z");
});

test("days are whole and never more than there are", () => {
  for (const [soonest, latest, text] of [[5.3, 7.1, "5–7 days"], [1.9, 2.5, "1–2 days"], [2.1, 2.9, "2 days"], [1.2, 1.8, "1 day"], [0.4, 1.6, "0–1 days"], [0.2, 0.9, "less than a day"], [2.9999999999, 3, "3 days"]] as const) assert.equal(writeDays(soonest, latest), text);
});
