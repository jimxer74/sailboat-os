import assert from "node:assert/strict";
import { test } from "node:test";
import { houseBatteryCurrents, houseCurrentPath, houseVoltagePath, maxRodeM, parseBoatConfig } from "../src/index.ts";
import hr38 from "../boats/hr38.json" with { type: "json" };

test("the HR38 file is a valid boat config", () => {
  const boat = parseBoatConfig(hr38);
  assert.equal(boat.boat.id, "hr38");
  assert.equal(boat.boat.year, 1980);
  assert.equal(boat.boat.builder, "Hallberg-Rassy");
  assert.equal(boat.safety.role, "observe-and-advise");
  assert.deepEqual(boat.safety.commandedSystems, []);
  assert.equal(maxRodeM(boat), 90);
});

test("recorded gear is present and unknown gear stays unknown", () => {
  const boat = parseBoatConfig(hr38);
  assert.equal(boat.equipment.houseBank.status, "present");
  if (boat.equipment.houseBank.status === "present") {
    assert.equal(boat.equipment.houseBank.capacityAh, 400);
    assert.equal(boat.equipment.houseBank.chemistry, "LiFePO4");
    assert.equal(boat.equipment.houseBank.monitor?.model, "SmartShunt");
    assert.equal(houseVoltagePath(boat), "electrical.batteries.house.voltage");
    assert.equal(houseCurrentPath(boat), "electrical.batteries.house.current");
    assert.notEqual(houseVoltagePath(boat), boat.signalk.paths.starterVoltage);
    assert.deepEqual(
      houseBatteryCurrents(boat).map((battery) => battery.path),
      [
        "electrical.batteries.renogy1.current",
        "electrical.batteries.renogy2.current",
        "electrical.batteries.renogy3.current",
        "electrical.batteries.renogy4.current",
      ],
    );
  }
  const withoutHouse = structuredClone(boat);
  withoutHouse.equipment.houseBank = { status: "absent" };
  assert.equal(houseVoltagePath(withoutHouse), null);
  assert.equal(houseCurrentPath(withoutHouse), null);
  assert.deepEqual(houseBatteryCurrents(withoutHouse), []);
  assert.equal(boat.equipment.mppts.length, 2);
  assert.equal(boat.equipment.depthSpeedTemperature.model, "DST810");
  assert.equal(boat.equipment.display.model, "Axiom 7");
  assert.equal(boat.equipment.bilge.manualPump.model, "4000");
  assert.equal(boat.equipment.bilge.floatSwitch.status, "present");
  assert.equal(boat.equipment.fuel.preFilter?.model, "500");
  assert.equal(boat.equipment.uplink.model, "Mini");
  assert.equal(boat.equipment.cameras[0]?.status, "planned");
  assert.equal(boat.equipment.gps.status, "unknown");
  assert.equal(boat.equipment.wind.status, "present");
  assert.equal(boat.equipment.ais.status, "present");
  assert.equal(boat.equipment.vhf?.status, "present");
  assert.equal(boat.equipment.radar.status, "present");
  assert.equal(boat.equipment.radar.model, "Quantum");
  assert.equal(boat.equipment.radar.connection, "wifi");
});

test("the autopilot is recorded as fitted, with the drive marked owner-reported and unconfirmed", () => {
  const { autopilot } = parseBoatConfig(hr38).equipment;
  assert.equal(autopilot.status, "present");
  assert.equal(autopilot.model, "EV-200");
  assert.equal(autopilot.courseComputer?.model, "ACU-200");
  assert.equal(autopilot.sensorCore?.model, "EV-1");
  assert.equal(autopilot.rudderReference?.status, "present");
  assert.equal(autopilot.drive?.kind, "linear");
  assert.equal(autopilot.drive?.type, "Type 1");
  assert.equal(autopilot.drive?.confirmation, "owner-reported-unconfirmed");
  assert.equal(autopilot.controlHead, "axiom-mfd");
  assert.equal(autopilot.circuitA, 20);
  assert.equal(autopilot.currentSensor?.status, "planned");
  assert.equal(autopilot.secondary?.make, "Geonav/Cetrek");
  assert.equal(autopilot.secondary?.circuitA, 30);
});

test("rig, charging and safety gear are recorded without invented specs", () => {
  const { equipment, signalk } = parseBoatConfig(hr38);
  assert.equal(equipment.rig?.mainsheetTraveller?.status, "present");
  assert.equal(equipment.rig?.mainsail?.reefs, 3);
  for (const sail of ["genoa", "staysail", "drifter"] as const) assert.equal(equipment.rig?.[sail]?.status, "present");
  assert.equal(equipment.rig?.headsailPoleOut?.status, "present");
  assert.equal(equipment.dcDcCharger?.ratedA, 60);
  assert.equal(equipment.dcDcCharger?.setA, 30);
  assert.deepEqual(equipment.solarPanels?.map((panel) => panel.watts), [350, 350]);
  assert.equal(equipment.windGenerator?.model, "1200");
  assert.equal(equipment.engine?.model, "D2-75");
  assert.equal(equipment.lifejackets?.count, 2);
  assert.equal(equipment.lifejackets?.aisMob, true);
  assert.equal(equipment.batteryIsolator?.status, "present");
  assert.equal(equipment.thrusterBattery.chemistry, "AGM");
  assert.equal(signalk.paths.autopilotCurrent, "electrical.dcload.autopilot.current");
});

test("a boat file without an autopilot current path still parses", () => {
  const copy = structuredClone(hr38) as { signalk: { paths: { autopilotCurrent?: string } } };
  delete copy.signalk.paths.autopilotCurrent;
  assert.equal(parseBoatConfig(copy).signalk.paths.autopilotCurrent, undefined);
});

test("a boat file cannot opt in to commanding the boat", () => {
  const broken = structuredClone(hr38) as { safety: { commandedSystems: string[] } };
  broken.safety.commandedSystems = ["autopilot"];
  assert.throws(() => parseBoatConfig(broken), /commandedSystems must stay empty/);
});

test("house alarm thresholds must be ordered", () => {
  const broken = structuredClone(hr38) as {
    alarms: { houseBattery: { alarmBelow: number; warnBelow: number } };
  };
  broken.alarms.houseBattery.alarmBelow = 0.5;
  broken.alarms.houseBattery.warnBelow = 0.3;
  assert.throws(() => parseBoatConfig(broken), /alarmBelow must be lower/);
});

test("rejects a config that is missing the schema version", () => {
  const { schemaVersion: _dropped, ...rest } = hr38;
  assert.throws(() => parseBoatConfig(rest), /schemaVersion/);
});
