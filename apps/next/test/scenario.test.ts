import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_TEXT_LENGTH, parseScenario } from "../src/scenario.js";
import { scenarioText, SUPPLIED } from "./helpers.js";

test("the supplied scenarios pass the same checks as an import", () => {
  for (const name of SUPPLIED) assert.equal(parseScenario(scenarioText(name)).ok, true, name);
});

type Json = Record<string, any>;
const problems = (change: (scenario: Json) => void): string => {
  const scenario = JSON.parse(scenarioText("changing-anchorage")) as Json;
  change(scenario);
  const result = parseScenario(JSON.stringify(scenario));
  assert.equal(result.ok, false, "should have been rejected");
  return result.ok ? "" : result.errors.join("\n");
};

const REJECTED: [string, (scenario: Json) => void, RegExp][] = [
  ["another version", (s) => (s.version = 2), /version/],
  ["one not marked fictional", (s) => (s.fictional = false), /fictional/],
  ["an unknown field", (s) => (s.expectedAdvice = "leave"), /expectedAdvice: is not a known field/],
  ["an unknown nested field", (s) => (s.truth.wind[0].unit = "m/s"), /unit: is not a known field/],
  ["gusts below the wind", (s) => (s.truth.wind[3].gustKn = 1), /must not be below speedKn/],
  ["a direction of 400 degrees", (s) => (s.truth.wind[0].directionDeg = 400), /from 0 to 359/],
  ["text where a number belongs", (s) => (s.truth.wind[0].speedKn = "7"), /must be a number/],
  ["weather that stops early", (s) => (s.truth.wind.length = 5), /must cover the whole run/],
  ["times out of order", (s) => s.truth.wind.reverse(), /times must increase/],
  ["a forecast received before it was issued", (s) => (s.forecasts[0].receivedAt = "2027-06-13T00:00Z"), /must not be before issuedAt/],
  ["a forecast for before it was issued", (s) => (s.forecasts[1].points[0].at = "2027-06-13T00:00Z"), /must not be before issuedAt/],
  ["a forecast value left out without null", (s) => delete s.forecasts[0].points[0].gustKn, /Use null/],
  ["a fault on an unknown sensor", (s) => (s.sensor.faults = [{ sensor: "radar", from: "2027-06-14T07:00Z", to: "2027-06-14T08:00Z", kind: "silent" }]), /must be one of wind, depth/],
  ["instruments that stop early", (s) => (s.instruments.length = 4), /instruments: must cover/],
  ["a current that would overfill the battery", (s) => s.instruments.forEach((i: Json) => (i.houseCurrentA = 60)), /below 0 or above 100/],
  ["a latitude past the pole", (s) => (s.place.position.latDeg = 91), /latDeg/],
  ["an unknown context", (s) => (s.initial.physicalContext = "flying"), /must be one of at-anchor, moored, departure, underway, approach, unknown/],
  ["a boat with one position", (s) => (s.traffic[0].track.length = 1), /traffic\[0\]\.track/],
  ["an anchor watch without rode", (s) => (s.anchorWatch = { rodeM: 0, toleranceM: 5 }), /rodeM/],
  ["an anchor on land", (s) => (s.place.map = { widthM: 500, land: [[[-50, -50], [50, -50], [0, 80]]] }), /puts the anchor on land/],
  ["a coastline with two corners", (s) => (s.place.map = { widthM: 500, land: [[[100, 0], [200, 0]]] }), /place\.map\.land/],
  ["an impossible temperature", (s) => (s.forecasts[0].points[0].tempC = 99), /tempC/],
  ["a negative wave height", (s) => (s.forecasts[0].points[0].waveM = -1), /waveM/],
  ["a forecast from an unlisted model", (s) => (s.forecasts[0].model = "Model Z"), /must be one of Model A, Model B/],
  ["the same model listed twice", (s) => (s.models = ["Model A", "Model A"]), /must not repeat/],
  ["cloud above 100 percent", (s) => (s.forecasts[0].points[0].cloudPct = 120), /from 0 to 100/],
  ["a date that does not exist", (s) => (s.start = "2027-06-31T04:00Z"), /real UTC time/],
  ["a fault that ends before it starts", (s) => (s.sensor.faults = [{ sensor: "wind", from: "2027-06-14T08:00Z", to: "2027-06-14T07:00Z", kind: "silent" }]), /must be after from/],
  ["an unknown fault", (s) => (s.sensor.faults = [{ sensor: "wind", from: "2027-06-14T07:00Z", to: "2027-06-14T08:00Z", kind: "explode" }]), /must be one of/],
  ["a run of 60 days", (s) => (s.durationHours = 1440), /from 1 to 336/],
  ["a departure time with stay", (s) => (s.initial.intention = { kind: "stay", at: s.start }), /only used with leave/],
];
for (const [name, change, expected] of REJECTED) {
  test(`rejects ${name}`, () => assert.match(problems(change), expected));
}

test("rejects text that is not a scenario, and never throws", () => {
  for (const text of ["", "{", "null", "[]", "7", '"text"', "{}", '{"__proto__": {"version": 1}}']) assert.equal(parseScenario(text).ok, false, text);
  assert.equal(parseScenario(" ".repeat(MAX_TEXT_LENGTH + 1)).ok, false);
});

test("a badly broken file gives a short list of problems", () => {
  const result = parseScenario(JSON.stringify({ truth: { wind: Array.from({ length: 100 }, () => ({})) } }));
  assert.ok(!result.ok && result.errors.length <= 13);
});
