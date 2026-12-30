import assert from "node:assert/strict";
import { test } from "node:test";
import { viewPower } from "../src/power.js";
import { evidenceOf, rewind, startRun, step } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { electricalReplay, paths } from "../src/telemetry/index.js";
import { scenarioText, supplied } from "./helpers.js";

const scenario = supplied("electrical-replay");
const start = startRun(scenario);
const power = (run: typeof start) => viewPower(evidenceOf(run), 1_200_000)!;

test("import is explicit and cannot enable live access or mix source schedules", () => {
  const raw = JSON.parse(scenarioText("electrical-replay"));
  raw.id = "different-id";
  assert.equal(parseScenario(JSON.stringify(raw)).ok, true);
  assert.equal(parseScenario(JSON.stringify({ ...raw, electricalReplay: "live" })).ok, false);
  assert.equal(parseScenario(JSON.stringify({ ...raw, stepMinutes: 60 })).ok, false);
  raw.resources.energy.sources = JSON.parse(scenarioText("settled-anchorage")).resources.energy.sources;
  assert.equal(parseScenario(JSON.stringify(raw)).ok, false);
  assert.equal(evidenceOf(startRun(supplied("settled-anchorage"))).electricalReplay, undefined);
});

test("qualified readings drive Now and bank instruments through outage, conflict, reconnect and rewind", () => {
  const first = power(start);
  assert.deepEqual([first.chargingW, first.battery?.watts, first.useW], [200,60,140]);
  assert.equal(first.sources.at(-1)?.watts, 0);
  assert.equal(evidenceOf(start).instruments.houseSoc?.value, 70);
  const outage = step(start);
  assert.equal(evidenceOf(outage).electricalReplay?.readings.wind.quality, "stale");
  assert.deepEqual([power(outage).chargingW, power(outage).allSources, power(outage).useW], [180,false,null]);
  const conflict = step(outage);
  assert.equal(power(conflict).sources[2]?.problem, "conflicting samples");
  assert.equal(power(conflict).useW, null);
  const connected = step(conflict);
  const evidence = evidenceOf(connected);
  assert.equal(evidence.electricalReplay?.session, 2);
  assert.equal(evidence.instruments.houseCurrent?.value, -5);
  assert.equal(evidence.instruments.houseSoc?.value, 70.9375);
  assert.deepEqual([power(connected).battery?.watts, power(connected).useW], [-60,260]);
  assert.deepEqual(evidenceOf(rewind(connected)), evidenceOf(start));
  assert.deepEqual(evidenceOf(step(rewind(connected))), evidenceOf(outage));
});

test("between checkpoints stale bank and sources cannot fall back to ordinary readings or future frames", () => {
  const run = { ...start, now: start.now + 899_999 };
  const e = evidenceOf(run);
  assert.equal(e.instruments.houseSoc, null);
  assert.equal(e.instruments.houseCurrent, null);
  assert.equal(e.instruments.starterVoltage, null);
  assert.equal(e.electricalReplay?.readings.wind.receivedAt, start.now);
  assert.deepEqual([power(run).battery, power(run).chargingW, power(run).useW], [null,null,null]);
});

test("unverified coverage, misalignment and duplicate or late packets retain DATA-01 decisions", () => {
  const now = start.now;
  for (const boundary of ["unverified", "five-meter-fixture"] as const) {
    const reader = electricalReplay("test", 1, boundary);
    function apply(key: keyof typeof paths, value: number, at = now) {
      reader.apply({ context: "test", session: 1, mode: "simulation", kind: "delta", receivedAt: now,
        data: { updates: [{ timestamp: new Date(at).toISOString(), $source: "fixture", values: [{ path: paths[key], value }] }] } });
    }
    for (const key of ["houseVoltage","mppt1V","mppt2V"] as const) apply(key,12);
    for (const key of ["houseCurrent","mppt1A","mppt2A","shore","dcDc"] as const) apply(key,0);
    const at = boundary === "unverified" ? now : now - 1001;
    apply("wind", 1.25, at);
    apply("wind", 1.25, at);
    apply("wind", 9, at - 1);
    apply("houseSoc",0.9,now+1);
    const stream = reader.read(now);
    assert.equal(stream.instruments.houseSoc,null);
    const view = viewPower({ ...evidenceOf(start), electricalReplay: stream }, 1_200_000)!;
    assert.deepEqual([view.chargingW,view.allSources,view.battery?.watts,view.useW], [1.25,false,0,null]);
  }
});
