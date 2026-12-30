import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, exposureOf } from "../src/assess.js";
import { INSTRUMENTS, type Evidence } from "../src/evidence.js";
import type { Forecast, ForecastPoint } from "../src/scenario.js";

// Built by hand, separate from the supplied scenarios. Times are UTC, Monday 14 June 2027.
const HOUR = 3_600_000;
const NOW = Date.parse("2027-06-14T12:00Z");
const LIGHT = { directionDeg: 300, speedKn: 7, gustKn: 10 };
const SUNNY = { cloudPct: 0, rainMm: 0, thunderPct: 0, waveM: 0.3, waveFromDeg: 300, tempC: 25 };

type Change = Partial<Omit<ForecastPoint, "at">>;
/** Three-hourly from `issued` hours after NOW, light except where changed. Keys are hours after NOW. */
function forecast(issued: number, changes: Record<number, Change> = {}, hours = 60, model = "Model A"): Forecast {
  const points = Array.from({ length: hours / 3 + 1 }, (_, index) => {
    const hour = issued + index * 3;
    return { at: NOW + hour * HOUR, ...LIGHT, ...SUNNY, ...changes[hour] };
  });
  return { model, issuedAt: NOW + issued * HOUR, receivedAt: NOW + issued * HOUR, points };
}
const evidence = (change: Partial<Evidence> = {}): Evidence => ({
  now: NOW,
  utcOffsetMinutes: 0,
  physicalContext: { value: "at-anchor", reportedAt: NOW - HOUR },
  intention: { value: { kind: "unknown" }, reportedAt: null },
  shelter: [{ fromDeg: 240, toDeg: 20 }],
  map: null,
  mapAt: { latDeg: 38, lonDeg: 20 },
  position: null,
  track: [],
  anchor: null,
  ais: [],
  latestWind: { observedAt: NOW, ...LIGHT },
  instruments: Object.fromEntries(INSTRUMENTS.map((id) => [id, null])) as Evidence["instruments"],
  models: ["Model A", "Model B"],
  forecasts: [forecast(-3)],
  resources: { energy: null, water: null },
  ...change,
});
const all = (value: Evidence) => {
  const result = assess(value);
  return { ...result, text: [result.headline, ...result.details, ...result.limits].join(" | "), notes: result.forecastNotes.join(" | ") };
};
const SOUTH = { directionDeg: 180, speedKn: 20, gustKn: 30 };

test("shelter covers a sector clockwise, including through north and its edges", () => {
  const shelter = [{ fromDeg: 240, toDeg: 20 }];
  for (const inside of [240, 300, 0, 359.9, 20]) assert.equal(exposureOf(inside, shelter), "sheltered", String(inside));
  for (const outside of [20.5, 90, 180, 239]) assert.equal(exposureOf(outside, shelter), "exposed", String(outside));
  assert.equal(exposureOf(180, null), "unknown");
  assert.equal(exposureOf(null, shelter), "unknown");
});

test("light wind with full evidence is quiet, and still says what is not assessed", () => {
  const result = all(evidence());
  assert.equal(result.tone, "quiet");
  assert.match(result.remarks.join(), /Not assessed: waves in the bay, holding/);
  assert.deepEqual(result.limits, [], "nothing is missing now");
  assert.doesNotMatch(result.text, /\bsafe\b|all clear/i);
});

test("light wind from an open side is not worth a review", () => {
  assert.equal(all(evidence({ forecasts: [forecast(-3, { 12: { directionDeg: 180 } })] })).tone, "quiet");
});

test("fresh wind matters only from a side not known to be sheltered", () => {
  const fresh = (directionDeg: number) => [forecast(-3, { 12: { directionDeg, speedKn: 14, gustKn: 20 } })];
  assert.equal(all(evidence({ forecasts: fresh(300) })).tone, "quiet");
  assert.equal(all(evidence({ forecasts: fresh(180) })).tone, "review");
  assert.equal(all(evidence({ forecasts: fresh(300), shelter: null })).tone, "review");
  assert.equal(all(evidence({ forecasts: fresh(300), physicalContext: { value: "unknown", reportedAt: null } })).tone, "review");
});

test("strong wind matters from a sheltered side too", () => {
  const result = all(evidence({ forecasts: [forecast(-3, { 12: { speedKn: 22, gustKn: 32 } })] }));
  assert.equal(result.tone, "review");
  assert.match(result.text, /reported as sheltered, but the wind is strong/);
});

test("a review gives the strongest gust, when it arrives and when it eases", () => {
  const result = all(evidence({ forecasts: [forecast(-3, { 12: SOUTH, 15: { ...SOUTH, gustKn: 34 } })] }));
  assert.equal(result.headline, "S wind 20 (34) kn, from about Tue 00:00");
  assert.match(result.text, /Between Mon 21:00 and Tue 00:00, in about 12 h/);
  assert.match(result.text, /ease by Tue 06:00/);
});

test("a second spell of wind is mentioned", () => {
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: SOUTH, 24: SOUTH })] })).text, /More follows from about Tue 12:00/);
});

test("a changed forecast is explained against the one before", () => {
  const compare = (before: Forecast, after: Forecast) => all(evidence({ forecasts: [before, after] })).notes;
  assert.match(compare(forecast(-9), forecast(-3, { 12: SOUTH })), /This is new/);
  assert.match(compare(forecast(-9, {}, 12), forecast(-3, { 12: SOUTH })), /did not reach far enough/);
  assert.match(compare(forecast(-9, { 18: SOUTH }), forecast(-3, { 12: SOUTH })), /6 h earlier/);
  assert.match(compare(forecast(-9, { 12: SOUTH }), forecast(-3, { 18: SOUTH })), /6 h later/);
  assert.match(compare(forecast(-9, { 12: SOUTH }), forecast(-3)), /showed S wind 20 \(30\) kn, from about Tue 00:00\. The latest one does not/);
});

test("another model showing wind is raised even when the one in use is light", () => {
  const b = (changes: Record<number, Change> = {}, issued = -3) => forecast(issued, changes, 60, "Model B");
  const differ = all(evidence({ forecasts: [forecast(-3), b({ 12: SOUTH })] }));
  assert.equal(differ.tone, "review");
  assert.equal(differ.headline, "The forecast models do not agree");
  assert.match(differ.text, /Model B shows S wind 20 \(30\) kn, from about Tue 00:00\. Model A does not/);
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: SOUTH }), b()] })).notes, /Model B does not show this wind/);
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: SOUTH }), b({ 18: SOUTH })] })).notes, /Model B shows S wind 20 \(30\) kn, from about Tue 06:00/);
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: SOUTH }), b({ 6: SOUTH })] })).text, /Model B shows S wind 20 \(30\) kn, from about Mon 18:00/, "earlier belongs on the front page");
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: SOUTH }), b({ 12: { ...SOUTH, gustKn: 40 } })] })).text, /Model B shows S wind 20 \(40\) kn/, "so does stronger");
  assert.equal(all(evidence({ forecasts: [forecast(-3), b({ 12: SOUTH }, -15)] })).tone, "quiet", "an old forecast from the other model is not used");
});

test("a possible thunderstorm is raised from any current model, and is not dropped when the forecast gets old", () => {
  const stormy = { 12: { thunderPct: 30 } };
  assert.equal(all(evidence({ forecasts: [forecast(-3, stormy)] })).headline, "Thunderstorms possible from about Tue 00:00");
  assert.equal(all(evidence({ forecasts: [forecast(-3, { 12: { thunderPct: 29 } })] })).tone, "quiet");
  const other = all(evidence({ forecasts: [forecast(-3), forecast(-3, stormy, 60, "Model B")] }));
  assert.equal(other.tone, "review");
  assert.match(other.text, /According to Model B/);
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: { ...SOUTH, thunderPct: 60 } })] })).text, /^S wind .* Thunderstorms possible from about Tue 00:00, according to Model A/);
  assert.match(all(evidence({ forecasts: [forecast(-15, stormy)] })).text, /possible thunderstorms, from about Tue 00:00\. This has not been ruled out/);
  assert.match(all(evidence({ forecasts: [forecast(-3, { 12: { thunderPct: null } })] })).text, /no thunderstorm forecast/);
});

test("only a yacht at anchor uses the reported shelter", () => {
  const strong = { forecasts: [forecast(-3, { 12: SOUTH })] };
  for (const value of ["moored", "departure", "underway", "approach"] as const) {
    const result = all(evidence({ ...strong, physicalContext: { value, reportedAt: NOW } }));
    assert.equal(result.tone, "review");
    assert.match([...result.remarks, ...result.limits].join(), value === "moored" ? /shelter here are not assessed/ : /Shelter is not considered/);
  }
});

test("only something happening now is an alert, and a concern ahead or no forecast is a warning", () => {
  const measured = (speedKn: number, gustKn: number) => evidence({ latestWind: { observedAt: NOW, directionDeg: 300, speedKn, gustKn } });
  assert.equal(all(evidence()).level, "notice");
  assert.equal(all(evidence({ forecasts: [forecast(-3, { 12: { ...SOUTH, speedKn: 40, gustKn: 55 } })] })).level, "warning", "however strong, it is still ahead");
  assert.equal(all(evidence({ forecasts: [] })).level, "warning");
  assert.equal(all(measured(20, 24)).level, "alert");
  assert.equal(all(measured(15, 25)).level, "alert");
  assert.notEqual(all(measured(15, 24)).level, "alert");
  const anchor = { latDeg: 38, lonDeg: 20, state: "on" as const, rode: { rodeM: 35, toleranceM: 10 }, radiusM: null };
  assert.equal(all(evidence({ anchor, position: { observedAt: NOW, latDeg: 38.001, lonDeg: 20 } })).level, "alert");
  assert.equal(all(evidence({ physicalContext: { value: "unknown", reportedAt: null } })).level, "notice");
});

test("light wind is quiet for a yacht that stays, and not assessed for one on the way", () => {
  const tone = (value: Evidence["physicalContext"]["value"]) => all(evidence({ physicalContext: { value, reportedAt: NOW } })).tone;
  assert.deepEqual((["at-anchor", "moored", "departure", "underway", "approach", "unknown"] as const).map(tone), ["quiet", "quiet", "quiet", "unknown", "unknown", "unknown"]);
});

test("lying outside the anchor circle comes before the weather, and an unknown position is said", () => {
  const anchor = { latDeg: 38, lonDeg: 20, state: "on" as const, rode: { rodeM: 35, toleranceM: 10 }, radiusM: null };
  const at = (metresNorth: number) => ({ observedAt: NOW, latDeg: 38 + metresNorth / 111_195, lonDeg: 20 });
  const outside = all(evidence({ anchor, position: at(50) }));
  assert.equal(outside.headline, "The yacht is outside the anchor circle");
  assert.equal(outside.tone, "review");
  assert.match(outside.text, /50 m from the anchor, circle 45 m\. \| No wind change to review/);
  assert.equal(all(evidence({ anchor, position: at(40) })).tone, "quiet");
  assert.match(all(evidence({ anchor })).text, /inside the anchor circle is not known/);
  // Moored is in a marina, with no anchor down.
  for (const position of [at(50), null]) {
    const berth = all(evidence({ anchor, position, physicalContext: { value: "moored", reportedAt: NOW } }));
    assert.equal(berth.tone, "quiet");
    assert.doesNotMatch(berth.text, /anchor/);
  }
  // Choosing another context must not silence it. Only the crew stops it.
  for (const value of ["departure", "underway", "approach", "unknown"] as const) {
    const elsewhere = all(evidence({ anchor, position: at(50), physicalContext: { value, reportedAt: NOW } }));
    assert.deepEqual([elsewhere.headline, elsewhere.level], ["The yacht is outside the anchor circle", "alert"], value);
    assert.match(elsewhere.text, /The anchor alarm is still on/);
    assert.match(all(evidence({ anchor, physicalContext: { value, reportedAt: NOW } })).text, /inside the anchor circle is not known/);
    for (const state of ["off", "paused"] as const) assert.notEqual(all(evidence({ anchor: { ...anchor, state }, position: at(50), physicalContext: { value, reportedAt: NOW } })).level, "alert");
  }
});

test("a second model takes over when the preferred one is old, and this is stated", () => {
  const result = all(evidence({ forecasts: [forecast(-15), forecast(-3, {}, 60, "Model B")] }));
  assert.equal(result.outlook?.model, "Model B");
  assert.match(result.text, /Model A has no current forecast, so Model B is used instead/);
});

test("forecasts are ordered by issue time, not by arrival", () => {
  const late = { ...forecast(-9, { 12: SOUTH }), receivedAt: NOW };
  assert.equal(all(evidence({ forecasts: [forecast(-3), late] })).tone, "quiet");
});

test("an old forecast is not used, and what it warned of is not dropped", () => {
  assert.equal(all(evidence({ forecasts: [forecast(-12)] })).tone, "quiet", "exactly at the limit");
  const result = all(evidence({ forecasts: [forecast(-15, { 12: SOUTH })] }));
  assert.equal(result.tone, "unknown");
  assert.equal(result.outlook, null);
  assert.match(result.text, /20 \(30\) kn, from about Tue 00:00\. This has not been ruled out/);
});

test("nothing received at all is unknown, never quiet", () => {
  const result = all(evidence({ forecasts: [], latestWind: null }));
  assert.equal(result.tone, "unknown");
  assert.match(result.text, /No forecast has been received/);
  assert.match(result.text, /no data received/);
});

test("missing forecast values are never read as calm", () => {
  for (const field of ["speedKn", "gustKn", "directionDeg"]) {
    const result = all(evidence({ forecasts: [forecast(-3, { 6: { [field]: null } })] }));
    assert.equal(result.tone, "unknown", field);
    assert.match(result.text, /Some forecast values are missing/);
  }
  const windy = all(evidence({ forecasts: [forecast(-3, { 6: { ...SOUTH, gustKn: null } })] }));
  assert.equal(windy.tone, "review");
  assert.match(windy.text, /Some forecast values are missing/);
});

test("a gap or an early end in the forecast is not quiet", () => {
  const holed = forecast(-3);
  holed.points = holed.points.filter((point) => point.at <= NOW + 6 * HOUR || point.at >= NOW + 15 * HOUR);
  assert.equal(all(evidence({ forecasts: [holed] })).headline, "The weather is only known until Mon 18:00");
  assert.equal(all(evidence({ forecasts: [forecast(-3, {}, 18)] })).tone, "unknown");
  assert.equal(all(evidence({ forecasts: [forecast(-9, {}, 6)] })).tone, "unknown");
});

test("a silent, old or impossible wind reading is not shown or used", () => {
  const cases = [null, { observedAt: NOW - HOUR, ...LIGHT }, { observedAt: NOW, directionDeg: 0, speedKn: 999, gustKn: 999 }, { observedAt: NOW, ...LIGHT, gustKn: Number.NaN }, { observedAt: NOW + HOUR, ...LIGHT }];
  for (const latestWind of cases) {
    const result = all(evidence({ latestWind }));
    assert.equal(result.observed.wind, null);
    assert.equal(result.tone, "unknown");
    assert.match(result.text, /No usable wind reading/);
  }
});

test("wind measured now comes before the forecast, even with no usable forecast", () => {
  const latestWind = { observedAt: NOW, ...SOUTH };
  assert.match(all(evidence({ latestWind })).headline, /^Now: S wind 20 \(30\) kn/);
  assert.match(all(evidence({ latestWind, forecasts: [] })).headline, /^Now: /);
});

test("a reading that disagrees with the forecast is raised", () => {
  const stronger = all(evidence({ latestWind: { observedAt: NOW, directionDeg: 300, speedKn: 14, gustKn: 17 } }));
  assert.equal(stronger.tone, "review");
  assert.match(stronger.text, /stronger than forecast/);
  assert.match(all(evidence({ latestWind: { observedAt: NOW, directionDeg: 180, speedKn: 9, gustKn: 12 } })).text, /is from S, not the forecast direction/);
  assert.equal(all(evidence({ latestWind: { observedAt: NOW, directionDeg: 180, speedKn: 3, gustKn: 5 } })).tone, "quiet", "direction means little in very light wind");
});

test("the stated plan is related to the wind but never hides it", () => {
  const plan = (value: Evidence["intention"]["value"], forecasts = [forecast(-3, { 12: SOUTH })]) => all(evidence({ forecasts, intention: { value, reportedAt: NOW } }));
  const early = plan({ kind: "leave", at: NOW + 6 * HOUR });
  assert.equal(early.tone, "review");
  assert.match(early.text, /before this is forecast/);
  assert.match(plan({ kind: "leave", at: NOW + 11 * HOUR }).text, /This may arrive before then/);
  assert.match(plan({ kind: "leave", at: NOW - HOUR }).text, /has passed and the yacht is still reported at anchor/);
  assert.match(plan({ kind: "leave", at: NOW + 6 * HOUR }, [forecast(-3)]).text, /near your planned departure, Mon 18:00: NW 7 \(10\) kn/);
});

test("without a reported location the outlook is not called quiet", () => {
  assert.equal(all(evidence({ physicalContext: { value: "unknown", reportedAt: null } })).tone, "unknown");
});

test("a paused anchor alarm raises nothing", () => {
  const anchor = { latDeg: 38, lonDeg: 20, state: "on" as const, rode: { rodeM: 35, toleranceM: 10 }, radiusM: null };
  const position = { observedAt: NOW, latDeg: 38.01, lonDeg: 20 };
  assert.equal(all(evidence({ anchor, position })).level, "alert");
  const paused = all(evidence({ anchor: { ...anchor, state: "paused" }, position }));
  assert.notEqual(paused.level, "alert");
});

test("a berth is never called safe or sheltered, and what is not known there is always said", () => {
  const moored = { value: "moored", reportedAt: NOW } as const;
  const shelter = [{ fromDeg: 90, toDeg: 270 }];
  const fresh = { forecasts: [forecast(-3, { 12: { directionDeg: 180, speedKn: 14, gustKn: 19 } })], shelter };
  assert.equal(all(evidence(fresh)).tone, "quiet", "sheltered in the anchorage");
  const berth = all(evidence({ ...fresh, physicalContext: moored }));
  assert.equal(berth.tone, "review", "the anchorage's shelter says nothing about a berth");
  assert.match(berth.details.join(), /The shelter from that side is not known/);
  for (const change of [fresh, {}, { forecasts: [] }]) {
    const result = all(evidence({ ...change, physicalContext: moored }));
    assert.match(result.limits.join(), /The berth, lines, fenders and shelter here are not assessed/);
    assert.doesNotMatch(result.text, /\bsafe\b|holding/i);
  }
});
