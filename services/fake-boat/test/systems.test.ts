import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { MAIN_FUEL_CAPACITY_M3, PATHS, RENOGY_CURRENT_PATHS, houseCurrentAt, renderLog, renogyCurrentsAt, systemsAt } from "../src/scenario.ts";

const require = createRequire(import.meta.url);
const signalk = require("../../../node_modules/@signalk/streams/node_modules/@signalk/signalk-schema") as {
  validateDelta: (delta: unknown) => { valid: boolean; errors?: unknown };
  getUnits: (path: string) => string | undefined;
};

const VALUE_PATHS = [
  PATHS.mainFuel,
  PATHS.mainFuelCapacity,
  PATHS.dayFuel,
  PATHS.engineRoom,
  PATHS.houseBatteryTemp,
  PATHS.bowThrusterVoltage,
  PATHS.inverterTemp,
] as const;

test("the six systems paths are spec paths and stay in range every second", () => {
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.mainFuel}`), "ratio");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.mainFuelCapacity}`), "m3");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.dayFuel}`), "ratio");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.engineRoom}`), "K");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.houseBatteryTemp}`), "K");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.bowThrusterVoltage}`), "V");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.inverterTemp}`), "K");
  assert.equal(signalk.getUnits("vessels.self.electrical.inverters.main.temperature"), undefined);

  for (let t = 0; t < 160; t += 1) {
    const sample = systemsAt(t);
    assert.ok(sample.mainFuel > 0.68 && sample.mainFuel < 0.72, `main ${sample.mainFuel}`);
    assert.ok(sample.dayFuel > 0.84 && sample.dayFuel < 0.86, `day ${sample.dayFuel}`);
    assert.ok(sample.engineRoomK > 273.15 + 29 && sample.engineRoomK < 273.15 + 46);
    assert.ok(sample.houseBatteryK > 273.15 + 17 && sample.houseBatteryK < 273.15 + 25);
    assert.ok(sample.bowThrusterV >= 12.6 && sample.bowThrusterV <= 12.8);
    assert.ok(sample.inverterK > 273.15 + 34 && sample.inverterK < 273.15 + 51);
  }
  assert.equal(systemsAt(0).mainFuel, systemsAt(160).mainFuel);
  assert.equal(MAIN_FUEL_CAPACITY_M3, 0.2);
});

test("house current is amperes, positive when charging, and Renogy values are marked simulated", () => {
  const schema = require("../../../node_modules/@signalk/streams/node_modules/@signalk/signalk-schema/schemas/groups/electrical.json") as {
    definitions: { dcQualities: { properties: { current: { description: string; units: string } } } };
  };
  assert.match(schema.definitions.dcQualities.properties.current.description, /\+ve = charging/);
  assert.equal(schema.definitions.dcQualities.properties.current.units, "A");
  assert.equal(signalk.getUnits(`vessels.self.${PATHS.houseCurrent}`), "A");
  assert.equal(houseCurrentAt(10), houseCurrentAt(10));
  assert.ok(houseCurrentAt(10) > 0);
  assert.ok(houseCurrentAt(30) < 0);
  const split = renogyCurrentsAt(4);
  assert.equal(split.length, 4);
  assert.ok(Math.abs(split.reduce((sum, value) => sum + value, 0) - 4) < 0.02);

  const lines = renderLog().trim().split("\n");
  const metaLine = lines.find((line) => line.includes("Renogy 1 current (simulated)"));
  assert.ok(metaLine);
  const meta = JSON.parse(metaLine!.slice(metaLine!.indexOf(";I;") + 3));
  assert.equal(signalk.validateDelta(meta).valid, true);
  const sample = lines.find((line) => line.includes(`"${PATHS.houseCurrent}"`) && line.includes(`"${RENOGY_CURRENT_PATHS[0]}"`));
  assert.ok(sample);
  const delta = JSON.parse(sample!.slice(sample!.indexOf(";I;") + 3));
  assert.equal(signalk.validateDelta(delta).valid, true, JSON.stringify(signalk.validateDelta(delta).errors));
});

test("every playback second carries the systems values and Signal K accepts the delta", () => {
  const lines = renderLog().trim().split("\n");
  const bySecond = new Map<number, string>();
  for (const line of lines) {
    if (!line.includes(`;I;{"context":"vessels.self"`)) continue;
    if (!line.includes('"values"')) continue;
    const stamp = Number(line.slice(0, 13));
    bySecond.set(stamp, line);
  }
  for (let t = 0; t < 160; t += 1) {
    const line = bySecond.get(1_700_000_000_000 + t * 1000);
    assert.ok(line, `missing self delta at ${t}`);
    for (const path of VALUE_PATHS) assert.ok(line?.includes(`"${path}"`), `${path} missing at ${t}`);
    const delta = JSON.parse(line!.slice(line!.indexOf(";I;") + 3));
    const result = signalk.validateDelta(delta);
    assert.equal(result.valid, true, JSON.stringify(result.errors));
  }
  const metaLine = lines.find((line) => line.includes('"displayName":"Main fuel"'));
  assert.ok(metaLine);
  const meta = JSON.parse(metaLine!.slice(metaLine!.indexOf(";I;") + 3));
  assert.equal(signalk.validateDelta(meta).valid, true);
});
