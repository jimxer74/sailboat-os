import assert from "node:assert/strict";
import { test } from "node:test";
import { spreadOf, waveSideName } from "../src/distribution.js";
import { follow } from "../src/inspect.js";
import { comparePaths, type Planning } from "../src/passage-planning/index.js";
import { traceOfRoute } from "../src/routes.js";
import { eventsOf, modeOf, nameOf, phasesOf } from "../src/sail-plan.js";
import { engineMs, MOTORING, storyOf, writeSails } from "../src/sail-configurations.js";
import { sailsFor } from "../src/sailing.js";

const MINUTE = 60_000, NOW = Date.UTC(2027, 5, 14, 5);
type Row = [from: number, until: number, waveM: number | null];
/** Ten miles due north with 2 kn of wind. Times are minutes from now. */
function ask(rows: Row[], departures = [0], more: Partial<Planning> = {}) {
  return comparePaths({
    now: NOW, departures: departures.map((at) => NOW + at * MINUTE),
    corridor: { kind: "fictional", revision: "way", origin: [0, 0], destination: [0, 18_520], edges: [{ id: "0", from: [0, 0], to: [0, 18_520], eligibility: "allowed" }], paths: [{ id: "p", edges: ["0"] }] },
    model: { revision: "m", polar: { winds: [1, 8], rows: [{ angle: 45, speeds: [1, 4] }, { angle: 180, speeds: [1, 4] }] }, current: { speedKn: 0, towardDeg: 0 }, propulsion: { kind: "motor-fallback", motorKn: 5 } },
    criteria: { revision: "c", preferredWindMinKn: 0, preferredWindMaxKn: 30, preferredAngleMinDeg: 0, preferredAngleMaxDeg: 180, maxGustKn: 40, maxWaveM: 3, minPeriodS: 3 },
    forecast: { kind: "simulated-forecast", revision: "f", routeRevision: "way", source: "synthetic", model: "made up", issuedAt: NOW, receivedAt: NOW, expiresAt: NOW + 2000 * MINUTE,
      intervals: rows.map(([from, until, waveM]) => ({ segmentId: "0", from: NOW + from * MINUTE, until: NOW + until * MINUTE, windKn: 2, windFromDeg: 90, gustKn: 3, waveM, waveFromDeg: 90, periodS: 8 })) },
    sails: MOTORING, ...more,
  }).samples;
}
const limits = { maxGustKn: 40, maxWaveM: 3, minPeriodS: 3 } as never;
const momentsOf = (sample: ReturnType<typeof ask>[number]) => follow(traceOfRoute(sample)!, limits);

test("over swell the two differ in the sails and in nothing else that is known", () => {
  const [bare, steadied] = ask([[0, 1000, 1]]);
  for (const sample of [bare!, steadied!]) assert.deepEqual([(sample.estimate!.arrival - NOW) / MINUTE, sample.estimate!.engineH], [100, 100 / 60], "10 miles at 6 kn, all of it with the engine");
  assert.deepEqual([bare!.estimate!.sailH, steadied!.estimate!.sailH], [0, 100 / 60]);
  assert.deepEqual([bare!, steadied!].map(({ steps }) => [steps[0]!.propulsion, steps[0]!.sails!.set]), [["motor", "down"], ["steadied", "steady"]]);
  const stories = [bare!, steadied!].map(({ steps }) => storyOf(steps)!);
  assert.deepEqual(stories.map((story) => [engineMs(story) / MINUTE, story.sailsUpMs / MINUTE]), [[100, 0], [100, 100]]);
  assert.deepEqual(stories.map((story) => writeSails(story, () => "")), ["Engine all the way, sails down", "Engine all the way, main with first reef"]);
});

test("each minute is in one mode, whichever it is", () => {
  const spreads = ask([[0, 1000, 1]]).map((sample) => spreadOf(traceOfRoute(sample)!).sail.shares.filter(({ ms }) => ms));
  assert.deepEqual(spreads.map((shares) => shares.map(({ name, ms }) => [name, ms / MINUTE])), [[["Motor, calculated", 100]], [["Motor + reefed main", 100]]]);
});

test("whether there are waves as she leaves decides the main, and it stays as it is to the end", () => {
  const sets = (rows: Row[], departures = [0]) => ask(rows, departures).filter(({ strategy }) => strategy === "steadied").map(({ steps }) => steps.map(({ sails }) => sails!.set).join());
  const swellThenFlat: Row[] = [[0, 60, 0.3], [60, 1000, 0]];
  assert.deepEqual(sets(swellThenFlat, [0, 60]), ["steady,steady", "down"]);
  assert.deepEqual(sets([[0, 60, 0], [60, 1000, 1]]), ["down,down"]);
  const unknown = ask([[0, 1000, null]]);
  assert.deepEqual(unknown.map(({ failure, estimate }) => [failure?.reason ?? null, estimate === null]), [[null, false], ["waves-unknown", true]], "it is not taken for flat");
  assert.deepEqual(ask([[0, 1000, 1]], [0], { sails: { ...MOTORING, equipment: ["genoa"] } }).map(({ failure }) => failure?.reason ?? null), [null, "sails-not-aboard"]);
  assert.equal(ask([[0, 1000, 1]], [0], { model: { revision: "m", polar: null, current: null, propulsion: { kind: "sail-only" } } })[0]!.failure?.reason, "current-unknown");
});

test("motoring that does not say what is set stays only Motor", () => {
  const old = ask([[0, 1000, 1]], [0], { sails: undefined, model: { revision: "m", polar: { winds: [1, 8], rows: [{ angle: 100, speeds: [1, 4] }, { angle: 180, speeds: [1, 4] }] }, current: { speedKn: 0, towardDeg: 0 }, propulsion: { kind: "motor-fallback", motorKn: 5 } } })[0]!;
  const [moment] = momentsOf(old);
  assert.deepEqual([modeOf(moment!), nameOf(phasesOf([moment!])[0]!), moment!.sails], ["motor", "Motor", undefined]);
  const [bare, steadied] = ask([[0, 1000, 1]]).map((sample) => phasesOf(momentsOf(sample)).map(nameOf));
  assert.deepEqual([bare, steadied], [["Motor, sails down"], ["Motor, reefed main up"]]);
});

test("the engine and the sails are told as she leaves, and the picture has only the main", () => {
  const sample = ask([[0, 1000, 1]])[1]!;
  assert.deepEqual(eventsOf(momentsOf(sample), sample.steps, true).map(({ title, details }) => [title, ...details]), [["Leave", "Engine on, main with first reef"], ["Arrive"]]);
  assert.deepEqual([sailsFor("Motor, calculated", 90, "main"), sailsFor("Motor, calculated", 90)], [{ main: -8, jib: null, reefed: true }, { main: null, jib: null }]);
});

test("flat water comes from nowhere, and an unknown height is not flat", () => {
  assert.deepEqual([waveSideName({ waveM: 0, waveAngleDeg: 90 }), waveSideName({ waveM: null, waveAngleDeg: null }), waveSideName({ waveM: 0.1, waveAngleDeg: 90 })], ["No waves", null, "Quartering, 90–135°"]);
});
