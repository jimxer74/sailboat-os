import assert from "node:assert/strict";
import { test } from "node:test";
import { polar } from "../../web/src/voyage-polar.js";
import { spreadOf } from "../src/distribution.js";
import { follow } from "../src/inspect.js";
import { comparePaths, type Planning } from "../src/passage-planning/index.js";
import { withEngine, progress } from "../src/passage-planning/performance.js";
import { traceOfRoute } from "../src/routes.js";
import { apparentWind, eventsOf, nameOf, phasesOf } from "../src/sail-plan.js";
import { ASSIST, CONFIGURATIONS, engineMs, HELPED, storyOf, writeSails } from "../src/sail-configurations.js";

const MINUTE = 60_000, NOW = Date.UTC(2027, 5, 14, 5);
type Row = [from: number, until: number, windKn: number | null, windFromDeg: number];
/** Ten miles due north. Times are minutes from now. */
function ask(rows: Row[], departures = [0], more: Partial<Planning> = {}) {
  return comparePaths({
    now: NOW, departures: departures.map((at) => NOW + at * MINUTE),
    corridor: { kind: "fictional", revision: "way", origin: [0, 0], destination: [0, 18_520], edges: [{ id: "0", from: [0, 0], to: [0, 18_520], eligibility: "allowed" }], paths: [{ id: "p", edges: ["0"] }] },
    model: { revision: "m", polar, current: { speedKn: 0, towardDeg: 0 }, propulsion: { kind: "motor-fallback", motorKn: 6 } },
    criteria: { revision: "c", preferredWindMinKn: 5, preferredWindMaxKn: 30, preferredAngleMinDeg: 45, preferredAngleMaxDeg: 180, maxGustKn: 40, maxWaveM: 3, minPeriodS: 3 },
    forecast: { kind: "simulated-forecast", revision: "f", routeRevision: "way", source: "synthetic", model: "made up", issuedAt: NOW, receivedAt: NOW, expiresAt: NOW + 2000 * MINUTE,
      intervals: rows.map(([from, until, windKn, windFromDeg]) => ({ segmentId: "0", from: NOW + from * MINUTE, until: NOW + until * MINUTE, windKn, windFromDeg, gustKn: windKn, waveM: 1, waveFromDeg: 120, periodS: 6 })) },
    sails: HELPED, ...more,
  }).samples;
}
const minutes = (at: number) => (at - NOW) / MINUTE;
// From 150°, 4 kn give 1.8 kn under sail and 8 kn give 3.6.
const RISING: Row[] = [[0, 60, 4, 150], [60, 1000, 8, 150]];
const limits = { maxGustKn: 40, maxWaveM: 3, minPeriodS: 3 } as never;

test("the speeds under sail are v0.1's bench speeds", () => {
  assert.deepEqual(CONFIGURATIONS.light.polar, polar);
});

test("the engine runs only while the sails are slow, and each way meets the weather at its own times", () => {
  const [sail, assisted] = ask(RISING);
  // Sail: an hour at 1.8 kn, then 8.2 miles at 3.6 kn are 137 min. With engine: an hour at 3.8 kn, then 6.2 miles in 104 min.
  const read = (sample: typeof sail) => sample!.steps.map(({ from, until, propulsion, stwKn, distanceNm }) => [minutes(from), minutes(until), propulsion, Number(stwKn.toFixed(2)), Number(distanceNm.toFixed(2))]);
  assert.deepEqual(read(sail), [[0, 60, "sail", 1.8, 1.8], [60, 197, "sail", 3.6, 8.2]]);
  assert.deepEqual(read(assisted), [[0, 60, "assisted", 3.8, 3.8], [60, 164, "sail", 3.6, 6.2]]);
  assert.deepEqual([sail!.strategy, assisted!.strategy], ["sail", "assisted"]);
  assert.deepEqual([sail!.estimate!.engineH, assisted!.estimate!.engineH], [0, 1]);
  assert.equal(assisted!.estimate!.sailH, assisted!.estimate!.durationH, "the sails are up all the way, and the engine hour is one of theirs");
});

test("an hour with both is counted once in the spread, and in both of the times beside it", () => {
  const sample = ask(RISING)[1]!;
  const trace = traceOfRoute(sample)!;
  const { shares } = spreadOf(trace).sail;
  assert.equal(shares.reduce((sum, { ms }) => sum + ms, 0), 164 * MINUTE);
  assert.deepEqual(shares.filter(({ ms }) => ms).map(({ name, ms }) => [name, ms / MINUTE]), [["Downwind, 120–180°", 104], ["Sail + engine", 60]]);
  const story = storyOf(sample.steps)!;
  assert.deepEqual([engineMs(story) / MINUTE, story.sailsUpMs / MINUTE], [60, 164]);
  assert.equal(writeSails(story, () => ""), "Full main and genoa all the way, with the engine for 1 h");
});

test("from the threshold on there is no engine, and where the sails cannot be used there is no help to assume", () => {
  const reasons = (rows: Row[], more: Partial<Planning> = {}) => ask(rows, [0], more).map(({ failure, estimate }) => failure?.reason ?? estimate!.engineH);
  const model = { revision: "m", polar, current: { speedKn: 0, towardDeg: 0 }, propulsion: { kind: "sail-only" as const } };
  const exact = { headingDeg: 0, stwKn: ASSIST.belowKn, sogKn: ASSIST.belowKn, propulsion: "sail" as const };
  assert.equal(withEngine(0, exact, model, ASSIST), exact, "exactly the threshold is not below it");
  assert.deepEqual(reasons([[0, 1000, 8, 150]]), [0, 0]);
  assert.deepEqual(reasons([[0, 1000, 3, 150]]), ["outside-sails", "outside-sails"], "no speeds for so little wind");
  assert.deepEqual(reasons([[0, 1000, 5, 20]]), ["outside-sails", "outside-sails"], "the sails do not stand there");
  assert.deepEqual(reasons([[0, 1000, null, 150]]), ["wind-unknown", "wind-unknown"]);
  assert.deepEqual(reasons([[0, 60, 4, 150], [70, 1000, 8, 150]]), ["forecast-gap", "forecast-gap"]);
  assert.deepEqual(reasons(RISING, { sails: { ...HELPED, equipment: ["main"] } }), ["sails-not-aboard", "sails-not-aboard"]);
  const old = ask([[0, 1000, 4, 20]], [0], { sails: undefined })[0]!;
  assert.deepEqual([old.steps[0]!.propulsion, old.estimate!.sailH, "strategy" in old], ["motor", 0, false], "without strategies it is as it was");
});

test("a current changes the way over the ground and not when the engine runs", () => {
  const model = { revision: "m", polar, current: { speedKn: 1, towardDeg: 90 }, propulsion: { kind: "sail-only" as const } };
  const track = withEngine(0, progress(0, { windKn: 4, windFromDeg: 90 } as never, model), model, ASSIST);
  assert.ok(typeof track !== "string" && track.propulsion === "assisted");
  assert.deepEqual([track.stwKn, Number(track.sogKn.toFixed(3))], [3.8, Number(Math.sqrt(3.8 ** 2 - 1).toFixed(3))]);
});

test("the engine starts and stops as events, and the sails keep their name meanwhile", () => {
  const sample = ask([[0, 60, 8, 150], [60, 90, 4, 150], [90, 1000, 8, 150]])[1]!;
  const moments = follow(traceOfRoute(sample)!, limits);
  assert.deepEqual(phasesOf(moments).map(nameOf), ["Downwind, starboard tack", "Downwind, starboard tack, with engine", "Downwind, starboard tack"]);
  const events = eventsOf(moments, sample.steps, true);
  assert.deepEqual(events.map(({ at, title }) => `${minutes(at)} ${title}`).slice(0, 3), ["0 Leave", "60 Engine on", "90 Engine off"]);
  assert.match(events[1]!.details[0]!, /^Engine on beside the sails, they alone would give 1.8 kn$/);
  assert.match(events[2]!.details[0]!, /^Engine off, 3.6 kn under sail alone$/);
  const [slow, helped] = [ask(RISING)[0]!.steps[0]!, ask(RISING)[1]!.steps[0]!];
  assert.ok(apparentWind(helped.windKn, helped)!.kn < apparentWind(slow.windKn, slow)!.kn, "with the wind behind, more speed leaves less of it");
  const first = ask(RISING)[1]!;
  assert.match(eventsOf(follow(traceOfRoute(first)!, limits), first.steps, true)[0]!.details.join(), /^Engine on beside the sails/);
});
