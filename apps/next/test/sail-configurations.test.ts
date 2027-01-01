import assert from "node:assert/strict";
import { test } from "node:test";
import { configurations, transitions } from "../../web/src/experiments/mvp-004a/configurations.js";
import { follow } from "../src/inspect.js";
import { comparePaths, type Planning } from "../src/passage-planning/index.js";
import { traceOfRoute } from "../src/routes.js";
import { apparentWind, eventsOf, nameOf, phasesOf } from "../src/sail-plan.js";
import { CONFIGURATIONS, REEFING, storyOf, TRANSITIONS, writeSails } from "../src/sail-configurations.js";

const MINUTE = 60_000, NOW = Date.UTC(2027, 5, 14, 5);
type Row = [from: number, until: number, windKn: number | null, windFromDeg: number];
/** Ten miles due north, with the wind over the quarter. Times are minutes from now. */
function ask(rows: Row[], departures = [0], more: Partial<Planning> = {}) {
  return comparePaths({
    now: NOW, departures: departures.map((at) => NOW + at * MINUTE),
    corridor: { kind: "fictional", revision: "way", origin: [0, 0], destination: [0, 18_520], edges: [{ id: "0", from: [0, 0], to: [0, 18_520], eligibility: "allowed" }], paths: [{ id: "p", edges: ["0"] }] },
    model: { revision: "m", polar: null, current: { speedKn: 0, towardDeg: 0 }, propulsion: { kind: "motor-fallback", motorKn: 6 } },
    criteria: { revision: "c", preferredWindMinKn: 5, preferredWindMaxKn: 30, preferredAngleMinDeg: 45, preferredAngleMaxDeg: 180, maxGustKn: 40, maxWaveM: 3, minPeriodS: 3 },
    forecast: { kind: "simulated-forecast", revision: "f", routeRevision: "way", source: "synthetic", model: "made up", issuedAt: NOW, receivedAt: NOW, expiresAt: NOW + 2000 * MINUTE,
      intervals: rows.map(([from, until, windKn, windFromDeg]) => ({ segmentId: "0", from: NOW + from * MINUTE, until: NOW + until * MINUTE, windKn, windFromDeg, gustKn: windKn, waveM: 1, waveFromDeg: 120, periodS: 6 })) },
    sails: REEFING, ...more,
  }).samples;
}
const minutes = (at: number) => (at - NOW) / MINUTE;
const RISING: Row[] = [[0, 60, 12, 120], [60, 1000, 20, 120]];

test("the sails and the change are those of v0.1, and there is no change back", () => {
  for (const id of ["B", "D"] as const) {
    const { arrangement, equipment, envelope, modelRevision, evidence, polar } = configurations.find((each) => each.id === id)!;
    assert.deepEqual(CONFIGURATIONS[id], { arrangement, equipment, envelope, modelRevision, evidence, polar });
  }
  const known = transitions.filter(({ from, to }) => from in CONFIGURATIONS && to in CONFIGURATIONS);
  assert.deepEqual(TRANSITIONS, known.map(({ from, to, minutes, equipment, envelope }) => ({ from, to, minutes, equipment, envelope })));
  assert.ok(known.every(({ clearForedeck }) => !clearForedeck), "nothing else is asked of the yacht");
});

test("each way of handling the sails has its own speeds, weather and arrival, as worked out by hand", () => {
  const [onWay, reefed] = ask(RISING);
  // Full sail 51 min at 6 kn is 5.1 miles. The reef takes until the wind is there. Then 4.9 miles at 5⅓ kn are 56 min.
  assert.deepEqual(onWay!.steps.map(({ from, until, sails, stwKn, distanceNm, windKn }) => [minutes(from), minutes(until), sails!.set, sails!.to, Number(stwKn.toFixed(2)), Number(distanceNm.toFixed(2)), windKn]), [
    [0, 51, "B", null, 6, 5.1, 12], [51, 60, "B", "D", 0, 0, 12], [60, 116, "D", null, 5.33, 4.9, 20],
  ]);
  assert.equal(minutes(onWay!.estimate!.arrival), 116);
  // Reefed all the way: an hour at 4 kn, and 6 miles in 68 min.
  assert.deepEqual([minutes(reefed!.estimate!.arrival), reefed!.steps.map(({ sails }) => sails!.set).join("")], [128, "DD"]);
  assert.deepEqual([onWay!, reefed!].map(({ steps, estimate }) => Number(steps.reduce((sum, { distanceNm }) => sum + distanceNm, 0).toFixed(6)) === Number(estimate!.distanceNm.toFixed(6))), [true, true]);
  assert.deepEqual(storyOf(onWay!.steps)!.changes.map(({ at, until }) => [minutes(at), minutes(until)]), [[51, 60]]);
  assert.equal(writeSails(storyOf(onWay!.steps)!, () => "Mon 05:51"), "Full main and genoa, then first reef and reduced genoa from 05:51");
  assert.deepEqual([onWay!.estimate!.engineH, onWay!.unknown], [0, []]);
});

test("without more wind there is no change, and what the catalogue does not cover has no arrival", () => {
  const reasons = (rows: Row[], departures = [0], more: Partial<Planning> = {}) => ask(rows, departures, more).map(({ failure, estimate }) => failure?.reason ?? minutes(estimate!.arrival));
  const calm = ask([[0, 1000, 12, 120]])[0]!;
  assert.deepEqual([storyOf(calm.steps)!.changes, minutes(calm.estimate!.arrival)], [[], 100]);
  assert.deepEqual(reasons(RISING, [51]).slice(0, 1), [51 + 9 + 113], "begun as she leaves it is just done");
  assert.equal(reasons(RISING, [52])[0], "no-time-to-change");
  assert.equal(reasons(RISING, [70])[0], "no-time-to-change", "too much for full sail from the start");
  assert.deepEqual(reasons([[0, 60, 12, 120], [60, 1000, 26, 120]]), ["outside-sails", "outside-sails"], "too much for the reef as well");
  assert.deepEqual(reasons([[0, 1000, 12, 30]]), ["outside-sails", "outside-sails"], "no engine is put in for it");
  assert.deepEqual(reasons(RISING, [0], { sails: { ...REEFING, equipment: ["main"] } }), ["sails-not-aboard", "sails-not-aboard"]);
  assert.deepEqual(reasons(RISING, [0], { sails: { equipment: ["main", "genoa"], strategies: [{ id: "reef-on-way", from: "D", to: "B" }] } }), [128], "never asked for");
  // The weather of the change counts too.
  assert.deepEqual(reasons([[0, 55, 12, 120], [56, 60, 12, 120], [60, 1000, 20, 120]])[0], "forecast-gap");
  assert.ok(ask(RISING, [0], { sails: undefined }).every((sample) => !("strategy" in sample)), "others are as they were");
});

test("the reef is a phase and an event of its own, and not a tack", () => {
  const sample = ask(RISING)[0]!;
  const moments = follow(traceOfRoute(sample)!, { maxGustKn: 40, maxWaveM: 3, minPeriodS: 3 } as never);
  const phases = phasesOf(moments);
  assert.deepEqual(phases.map((phase) => [minutes(phase.from), nameOf(phase), phase.sails!.set]), [[0, "Downwind, starboard tack", "B"], [51, "Reefing", "B"], [60, "Downwind, starboard tack", "D"]]);
  assert.deepEqual(sample.steps.map((step) => apparentWind(step.windKn, step) === null), [false, true, false], "her way is not known while she reefs");
  const events = eventsOf(moments, sample.steps, true);
  assert.deepEqual(events.map(({ at, title }) => `${minutes(at)} ${title}`), ["0 Leave", "51 Reef", "60 Reefed", "116 Arrive"]);
  assert.match(events[1]!.details.join(), /full main and genoa to first reef and reduced genoa, no progress counted/);
  assert.match(events[2]!.details.join(), /^First reef and reduced genoa set,Wind 20 kn/);
});
