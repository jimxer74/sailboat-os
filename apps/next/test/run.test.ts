import assert from "node:assert/strict";
import { test } from "node:test";
import { assess } from "../src/assess.js";
import { atEnd, evidenceOf, report, rewind, startRun, step, type Run } from "../src/run.js";
import type { Scenario } from "../src/scenario.js";
import { viewAnchor } from "../src/anchor.js";
import { chargeAt } from "../src/scenario.js";
import { evidenceAt, latestReading, truthAt } from "../src/world.js";
import { supplied, SUPPLIED } from "./helpers.js";

const HOUR = 3_600_000;
function history(run: Run): { run: Run; seen: string[]; tones: string[] } {
  const seen: string[] = [];
  const tones: string[] = [];
  for (;;) {
    const evidence = evidenceOf(run);
    const result = assess(evidence);
    seen.push(JSON.stringify([evidence, result]));
    tones.push(result.tone);
    if (atEnd(run)) return { run, seen, tones };
    run = step(run);
  }
}

test("the same scenario gives exactly the same run", () => {
  for (const name of SUPPLIED) assert.deepEqual(history(startRun(supplied(name))).seen, history(startRun(supplied(name))).seen);
});

test("the settled run never raises a review and the changing run raises one and then clears it", () => {
  assert.deepEqual(new Set(history(startRun({ ...supplied("settled-anchorage"), water: null })).tones), new Set(["quiet"]));
  // The weather alone: in this run the yacht also drags, and battery and water run low.
  const { tones } = history(startRun({ ...supplied("changing-anchorage"), anchorWatch: null, energy: null, water: null }));
  const phases = tones.filter((tone, index) => tone !== tones[index - 1]);
  assert.deepEqual(phases, ["quiet", "review", "quiet"]);
  // With them, the calmer weather at the end does not make the outlook quiet.
  const whole = history(startRun({ ...supplied("changing-anchorage"), anchorWatch: null })).tones;
  assert.deepEqual(whole.filter((tone, index) => tone !== whole[index - 1]), ["review"]);
});

test("the yacht stays inside her circle in the settled run and drags out of it in the changing run", () => {
  const states = (name: "settled-anchorage" | "changing-anchorage") => {
    const scenario = supplied(name);
    const found: string[] = [];
    for (let now = scenario.start; now <= scenario.end; now += HOUR) found.push(viewAnchor(evidenceAt(scenario, [], now), 20 * 60_000).state);
    return found.filter((state, index) => state !== found[index - 1]);
  };
  assert.deepEqual(states("settled-anchorage"), ["inside"]);
  assert.deepEqual(states("changing-anchorage"), ["inside", "outside"]);
});

test("the run with patchy information is never called quiet, even once the yacht is reported at anchor", () => {
  const run = report(startRun(supplied("interrupted-evidence")), { kind: "physical-context", value: "at-anchor" });
  for (const start of [startRun(supplied("interrupted-evidence")), run]) assert.ok(!history(start).tones.includes("quiet"));
});

test("what is known now does not depend on what happens later, or on the scenario's name", () => {
  const original = supplied("changing-anchorage");
  for (let now = original.start; now <= original.end; now += 3 * HOUR) {
    const altered: Scenario = {
      ...original,
      id: "other",
      title: "Other",
      description: "Other",
      truth: original.truth.map((wind) => (wind.at > now + 2 * HOUR ? { ...wind, speedKn: 60, gustKn: 90 } : wind)),
      forecasts: original.forecasts.filter((forecast) => forecast.receivedAt <= now),
    };
    assert.deepEqual(evidenceAt(altered, [], now), evidenceAt(original, [], now));
  }
});

test("readings stay close to the simulated weather and follow the sensor's schedule", () => {
  const scenario = supplied("changing-anchorage");
  for (let now = scenario.start; now <= scenario.end; now += 7 * 60_000) {
    const reading = latestReading(scenario, now)!;
    assert.ok(reading.observedAt <= now && now - reading.observedAt < scenario.sensor.everyMs);
    assert.ok(Math.abs(reading.speedKn - truthAt(scenario, reading.observedAt).speedKn) <= scenario.sensor.speedNoiseKn);
    assert.ok(reading.gustKn >= reading.speedKn);
  }
});

test("battery charge follows from the current", () => {
  const start = 0;
  const state = { depthM: 5, headingDeg: 0, sogKn: 0, houseVoltageV: 13, starterVoltageV: 12.7 };
  const battery = { capacityAh: 400, startSocPct: 80 };
  const instruments = [{ at: 0, houseCurrentA: -10, ...state }, { at: 4 * HOUR, houseCurrentA: -10, ...state }, { at: 8 * HOUR, houseCurrentA: 30, ...state }];
  assert.equal(chargeAt({ start, battery, instruments }, 0), 80);
  assert.equal(chargeAt({ start, battery, instruments }, 4 * HOUR), 70);
  assert.equal(chargeAt({ start, battery, instruments }, 8 * HOUR), 80);
});

test("header readings agree with the wind reading, and a failed sensor affects only its own readings", () => {
  const scenario = supplied("interrupted-evidence");
  const start = evidenceAt(scenario, [], scenario.start);
  assert.equal(start.instruments.aws!.value, start.latestWind!.speedKn);
  const later = evidenceAt(scenario, [], scenario.start + 6 * HOUR);
  assert.ok(later.now - later.instruments.depth!.observedAt > HOUR, "depth stopped");
  assert.equal(later.instruments.houseSoc!.observedAt, later.now);
});

test("simulated wind turns the short way through north", () => {
  const scenario = supplied("changing-anchorage");
  const [from, to] = [scenario.start, scenario.start + 2 * HOUR];
  const turning = { ...scenario, truth: [{ at: from, directionDeg: 350, speedKn: 10, gustKn: 14 }, { at: to, directionDeg: 10, speedKn: 20, gustKn: 24 }] };
  const middle = truthAt(turning, from + HOUR);
  assert.ok(Math.min(middle.directionDeg, 360 - middle.directionDeg) < 1e-9);
  assert.equal(middle.speedKn, 15);
});

test("a replay repeats the skipper's reports at the same times", () => {
  let run = startRun(supplied("changing-anchorage"));
  for (let n = 0; n < 6; n += 1) run = step(run);
  run = report(run, { kind: "intention", value: { kind: "stay" } });
  const first = history(run);
  const again = rewind(first.run);
  assert.equal(evidenceOf(again).intention.value.kind, "unknown", "the report has not happened yet");
  assert.deepEqual(history(again).seen.slice(-first.seen.length), first.seen);
});

test("a different report during a replay replaces the later ones", () => {
  let run = step(startRun(supplied("changing-anchorage")));
  run = report(run, { kind: "intention", value: { kind: "stay" } });
  run = report(rewind(run), { kind: "intention", value: { kind: "leave", at: run.scenario.start + HOUR } });
  assert.deepEqual(run.reports.map((entry) => entry.at), [run.scenario.start]);
  assert.equal(run.furthest, run.scenario.start);
});

test("the track grows with each reading, leaves out a silent sensor, and starts again after a reset", () => {
  const scenario = supplied("changing-anchorage");
  const later = scenario.start + 6 * HOUR;
  const full = evidenceAt(scenario, [], later).track;
  assert.equal(full.length, (6 * HOUR) / scenario.sensor.everyMs + 1);
  const silent = { ...scenario, sensor: { ...scenario.sensor, faults: [{ sensor: "navigation" as const, kind: "silent" as const, from: scenario.start + HOUR, to: scenario.start + 5 * HOUR }] } };
  assert.ok(evidenceAt(silent, [], later).track.every((fix) => fix.observedAt < scenario.start + HOUR || fix.observedAt >= scenario.start + 5 * HOUR));
  const reset = [{ kind: "area-reset" as const, at: scenario.start + 5 * HOUR }];
  assert.equal(evidenceAt(scenario, reset, later).track.length, HOUR / scenario.sensor.everyMs + 1);
  assert.equal(evidenceAt(scenario, reset, scenario.start + 4 * HOUR).track.length, (4 * HOUR) / scenario.sensor.everyMs + 1, "the reset has not happened yet");
});

test("time stops at the end of the scenario", () => {
  const { run } = history(startRun(supplied("settled-anchorage")));
  assert.equal(step(run).now, run.scenario.end);
});

test("the page chosen never hides or lowers a warning, at any time in any supplied run", () => {
  const rank = { notice: 0, warning: 1, alert: 2 };
  const contexts = ["at-anchor", "moored", "departure", "underway", "approach", "unknown"] as const;
  for (const name of SUPPLIED) {
    for (let run = startRun(supplied(name)); ; run = step(run)) {
      const evidence = evidenceOf(run);
      const results = contexts.map((value) => assess({ ...evidence, physicalContext: { value, reportedAt: evidence.now } }));
      const said = ({ headline, details }: (typeof results)[number]) => [headline, ...details].join(". ");
      const always = said(results[0]!).match(/outside the anchor circle|(Battery|Water|Fuel) [^.]*reserve[^.]*|Thunderstorms possible/g) ?? [];
      results.forEach((result, index) => {
        assert.ok(rank[result.level] >= rank[results[0]!.level], `${name} ${contexts[index]}: ${result.level}`);
        for (const warning of always) assert.ok(said(result).includes(warning), `${name} ${contexts[index]}: ${warning}`);
      });
      if (atEnd(run)) break;
    }
  }
});
