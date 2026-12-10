import assert from "node:assert/strict";
import { test } from "node:test";
import { convertUnit, friendlyPathName, presentGeneric, unitForPath } from "@sailboat/layout";
import { GENERIC_PRESETS } from "../src/catalog.ts";

test("the six systems paths convert and name themselves for the picker", () => {
  assert.equal(unitForPath("tanks.fuel.main.currentLevel"), "ratio");
  assert.equal(unitForPath("tanks.fuel.day.currentLevel"), "ratio");
  assert.equal(unitForPath("environment.inside.engineRoom.temperature"), "K");
  assert.equal(unitForPath("electrical.batteries.house.temperature"), "K");
  assert.equal(unitForPath("electrical.batteries.bowThruster.voltage"), "V");
  assert.equal(unitForPath("electrical.inverters.main.dc.temperature"), "K");
  assert.equal(friendlyPathName("tanks.fuel.main.currentLevel"), "Main fuel");
  assert.equal(friendlyPathName("tanks.fuel.day.currentLevel"), "Day fuel");
  assert.equal(friendlyPathName("environment.inside.engineRoom.temperature"), "Engine room temperature");
  assert.equal(friendlyPathName("electrical.batteries.house.temperature"), "Battery temperature");
  assert.equal(friendlyPathName("electrical.batteries.bowThruster.voltage"), "Bow thruster battery");
  assert.equal(friendlyPathName("electrical.inverters.main.dc.temperature"), "Inverter temperature");
  assert.equal(convertUnit(303.15, "K", "C"), 30);
  assert.equal(convertUnit(0.7, "ratio", "percent"), 70);
});

test("systems presets use bars, gauges, and a voltage number with colour thresholds", () => {
  const fuel = GENERIC_PRESETS.mainFuel;
  assert.equal(fuel.path, "tanks.fuel.main.currentLevel");
  assert.equal(fuel.settings.style, "bar");
  assert.equal(fuel.settings.warn, 25);
  assert.equal(fuel.settings.alarm, 10);
  assert.equal(fuel.unit, "percent");
  assert.equal(GENERIC_PRESETS.dayFuel.settings.style, "bar");
  const room = GENERIC_PRESETS.engineRoom;
  assert.equal(room.settings.style, "gauge");
  assert.equal(room.settings.min, 0);
  assert.equal(room.settings.max, 80);
  assert.equal(room.settings.warn, 55);
  assert.equal(room.settings.alarm, 65);
  assert.equal(room.unit, "C");
  assert.equal(GENERIC_PRESETS.batteryTemp.settings.min, -10);
  assert.equal(GENERIC_PRESETS.batteryTemp.settings.max, 60);
  const thruster = GENERIC_PRESETS.bowThruster;
  assert.equal(thruster.settings.style, "number");
  assert.equal(thruster.settings.decimals, 2);
  assert.equal(thruster.settings.warn, 12.2);
  assert.equal(thruster.settings.alarm, 11.8);
  assert.equal(GENERIC_PRESETS.inverterTemp.settings.max, 90);
  assert.equal(GENERIC_PRESETS.inverterTemp.settings.warn, 65);
  assert.equal(GENERIC_PRESETS.inverterTemp.settings.alarm, 75);

  const shown = presentGeneric(0.7, {
    format: "percentage",
    decimals: 1,
    style: "bar",
    min: 0,
    max: 100,
    thresholdSide: "low",
    warn: 25,
    alarm: 10,
    sourceUnit: "ratio",
    displayUnit: "percent",
  });
  assert.equal(shown.text, "70%");
  assert.equal(shown.tone, "normal");
  const hot = presentGeneric(273.15 + 70, {
    format: "decimal",
    decimals: 1,
    style: "gauge",
    min: 0,
    max: 80,
    thresholdSide: "high",
    warn: 55,
    alarm: 65,
    sourceUnit: "K",
    displayUnit: "C",
  });
  assert.equal(hot.text, "70.0°C");
  assert.equal(hot.tone, "alarm");
  const low = presentGeneric(11.7, {
    format: "decimal",
    decimals: 2,
    style: "number",
    thresholdSide: "low",
    warn: 12.2,
    alarm: 11.8,
    sourceUnit: "V",
    displayUnit: "V",
  });
  assert.equal(low.text, "11.70 V");
  assert.equal(low.tone, "alarm");
});
