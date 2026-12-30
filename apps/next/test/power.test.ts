import assert from "node:assert/strict";
import { test } from "node:test";
import type { Evidence, SourceReading } from "../src/evidence.js";
import { viewPower } from "../src/power.js";
import { parseEnergy } from "../src/preferences.js";
import { atEnd, evidenceOf, startRun, step } from "../src/run.js";
import { parseScenario } from "../src/scenario.js";
import { scenarioText, supplied, SUPPLIED } from "./helpers.js";

const NOW = Date.parse("2027-06-14T12:00Z");
const MINUTE = 60_000;
const STALE = 20 * MINUTE;
const source = (value: number | null, ago = 0, more: Partial<SourceReading> = {}): SourceReading => ({ name: "Solar", kind: "solar", measured: true, reading: value === null ? null : { value, observedAt: NOW - ago * MINUTE }, ...more });
const read = (sources: SourceReading[] | null, amps: number | null, volts = 14, ago = 0) => {
  const at = (value: number | null) => value === null ? null : { value, observedAt: NOW - ago * MINUTE };
  return viewPower({ now: NOW, instruments: { houseCurrent: at(amps), houseVoltage: at(amps === null ? null : volts) }, resources: { energy: { sources }, water: null } } as unknown as Evidence, STALE);
};
const off = source(0, 0, { name: "Engine", kind: "engine" });

test("use is what the sources give less what the battery takes", () => {
  // The example in the specification: 230 W of sun, 140 W into the battery, 90 W used.
  const charging = read([source(230), off], 10)!;
  assert.deepEqual([charging.chargingW, charging.battery!.watts, charging.battery!.flow, charging.useW], [230, 140, "charging", 90]);
  const night = read([source(0), off], -5)!;
  assert.deepEqual([night.battery!.watts, night.battery!.flow, night.useW], [-70, "discharging", 70]);
  const level = read([source(90)], 0)!;
  assert.deepEqual([level.battery!.watts, level.battery!.flow, level.useW], [0, "idle", 90]);
});

test("use is unknown unless every source and the battery describe the same moment", () => {
  const cases: [ReturnType<typeof read>, string][] = [
    [read([source(230), source(null, 0, { name: "Wind", kind: "wind-generator", measured: false })], 10), "A source is not known"],
    [read([source(230), source(null)], 10), "A source is not known"],
    [read([source(230, 21)], 10), "A source is not known"],
    [read([source(99_999)], 10), "A source is not known"],
    [read([source(230)], null), "No battery reading"],
    [read([source(230)], 99_999), "No battery reading"],
    [read([source(230, 10)], 10), "Readings differ in time"],
    [read([source(20)], 10), "Readings do not add up"],
  ];
  for (const [view, problem] of cases) assert.deepEqual([view!.useW, view!.useProblem], [null, problem]);
  assert.equal(read(null, 10), null);
});

test("what is known stays visible, and an unknown source is never given the difference", () => {
  const view = read([source(230), source(null, 0, { name: "Wind", kind: "wind-generator", measured: false }), source(50, 30, { name: "Engine", kind: "engine" })], 10)!;
  assert.deepEqual([view.chargingW, view.allSources, view.battery!.watts], [230, false, 140]);
  assert.deepEqual(view.sources.map(({ watts, problem }) => watts ?? problem), [230, "Not measured", "Old reading"]);
  assert.equal(read([source(0)], -5)!.sources[0]!.problem, null, "a measured zero is not missing");
});

test("the supplied readings always balance, and the patchy ones never pretend to", () => {
  for (const name of SUPPLIED) {
    if (!supplied(name).energy) continue;
    for (let run = startRun(supplied(name)); ; run = step(run)) {
      const view = viewPower(evidenceOf(run), STALE)!;
      if (name === "interrupted-evidence" || view.sources.some(({ watts }) => watts === null)) assert.equal(view.useW, null);
      else {
        assert.equal(view.useProblem, null);
        assert.ok(view.useW! > 60 && view.useW! < 300, `${name}: ${view.useW} W`);
        assert.ok(Math.abs(view.chargingW! - view.battery!.watts - view.useW!) <= 1);
      }
      if (atEnd(run)) break;
    }
  }
});

test("a file may leave the sources out, but may not give less than the battery takes", () => {
  const file = JSON.parse(scenarioText("changing-anchorage"));
  const { sources, ...energy } = file.resources.energy;
  const without = parseScenario(JSON.stringify({ ...file, resources: { ...file.resources, energy } }));
  assert.ok(without.ok);
  assert.equal(viewPower(evidenceOf(startRun(without.scenario)), STALE), null);
  for (const point of sources[0].watts) point.watts = 0;
  const impossible = parseScenario(JSON.stringify(file));
  assert.ok(!impossible.ok && /give less than the battery takes/.test(impossible.errors.join()));
});

test("a damaged or old display choice falls back, one choice at a time", () => {
  const usual = { mode: "trend", unit: "kWh" };
  for (const raw of [null, "", "null", "{", "[]", '{"mode":"other","unit":3}']) assert.deepEqual(parseEnergy(raw), usual, String(raw));
  assert.deepEqual(parseEnergy('{"mode":"now"}'), { mode: "now", unit: "kWh" });
  assert.deepEqual(parseEnergy('{"unit":"%","extra":1}'), { mode: "trend", unit: "%" });
});
