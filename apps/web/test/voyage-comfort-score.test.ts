import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatComfortScore, scorePassageComfort, seaSector, steepnessPercent, windSupport,
} from "../src/voyage-comfort-score.ts";
import { hr38ComfortProfile } from "../src/voyage-comfort-profile-hr38.ts";
import type { Route } from "../src/voyage-planner.ts";

function leg(partial: Partial<Route["legs"][number]> & Pick<Route["legs"][number], "start" | "end" | "course">): Route["legs"][number] {
  return {
    wave: 0.8,
    wind: 12,
    heading: partial.course,
    finalHeading: partial.course,
    waterSpeed: 5,
    speed: 5,
    motorHours: 0,
    endPoint: { latitude: 39, longitude: 20.4 },
    endsUnderSail: true,
    propulsion: "sail",
    midpoint: {
      wind: 12, wave: 0.8, windFrom: 200, waveFrom: 180, period: 6,
      ...(partial.midpoint as object | undefined),
    },
    ...partial,
  } as Route["legs"][number];
}

function route(legs: Route["legs"], extra: Partial<Route> = {}): Route {
  const departure = legs[0]?.start ?? 0;
  const arrival = legs.at(-1)?.end ?? departure;
  return {
    stretch: { total: 0, run: 0, longest: 0, end: 0 },
    legs,
    manoeuvres: 0,
    motorHours: legs.reduce((s, l) => s + (l.motorHours ?? 0), 0),
    headwind: 0,
    sailingHeadwind: 0,
    departure,
    arrival,
    miles: 20,
    dose: 0,
    turns: 0,
    peakWind: Math.max(...legs.map(l => l.wind), 0),
    peakWave: Math.max(...legs.map(l => l.wave), 0),
    path: [],
    ...extra,
  };
}

test("steepness and sea sector helpers match comfort geometry", () => {
  assert.ok(Math.abs((steepnessPercent(1.8, 7) ?? 0) - 100 * 1.8 / (9.81 * 49 / (2 * Math.PI))) < 1e-9);
  assert.equal(steepnessPercent(0, 7), undefined);
  assert.equal(seaSector(0, 0), "head");
  assert.equal(seaSector(70, 0), "beam");
  assert.equal(seaSector(120, 0), "quarter");
  assert.equal(seaSector(180, 0), "follow");
});

test("wind support classifies bare motor, motorsail and sailing", () => {
  const p = hr38ComfortProfile;
  assert.equal(windSupport({ hours: 2, motorHours: 2, wind: 4, wave: 1.2 }, p), "bareMotor");
  assert.equal(windSupport({ hours: 2, motorHours: 2, wind: 4, wave: 0.2 }, p), "motorFlat");
  assert.equal(windSupport({ hours: 2, motorHours: 1, wind: 10, wave: 0.8 }, p), "motorsail");
  assert.equal(windSupport({ hours: 2, motorHours: 0, wind: 14, wave: 0.8 }, p), "sailFull");
});

test("weather-off style empty samples yield insufficient data", () => {
  const out = scorePassageComfort({
    route: {
      legs: [],
      departure: 8,
      arrival: 14,
      motorHours: 6,
      manoeuvres: 0,
      miles: 30,
    },
  });
  assert.equal(out.status, "insufficient-data");
  assert.equal(formatComfortScore(out), "Insufficient data");
  assert.equal(out.missing.gusts, true);
});

test("comfortable reach scores higher than steep head seas close-hauled", () => {
  const reach = scorePassageComfort({
    midnightUtc: "2026-12-15T00:00:00.000Z",
    route: route([
      leg({
        start: 8, end: 14, course: 0, wind: 18, wave: 1.4, motorHours: 0, propulsion: "sail",
        midpoint: { wind: 18, wave: 1.4, windFrom: 90, waveFrom: 120, period: 7 },
      }),
    ]),
  });
  const pound = scorePassageComfort({
    midnightUtc: "2026-12-15T00:00:00.000Z",
    route: route([
      leg({
        start: 8, end: 14, course: 0, wind: 14, wave: 1.4, motorHours: 0, propulsion: "sail",
        midpoint: { wind: 14, wave: 1.4, windFrom: 20, waveFrom: 10, period: 4 },
      }),
    ]),
  });
  assert.equal(reach.status, "scored");
  assert.equal(pound.status, "scored");
  if (reach.status !== "scored" || pound.status !== "scored") return;
  assert.ok(reach.score > pound.score, `reach ${reach.score} should beat pound ${pound.score}`);
  assert.match(formatComfortScore(reach), /\/5/);
});

test("bare motoring in swell scores worse than motorsailing the same sea", () => {
  const bare = scorePassageComfort({
    route: route([
      leg({
        start: 0, end: 4, course: 0, wind: 3, wave: 1.2, motorHours: 4, propulsion: "fixed",
        midpoint: { wind: 3, wave: 1.2, windFrom: 90, waveFrom: 90, period: 6 },
      }),
    ]),
  });
  const assist = scorePassageComfort({
    route: route([
      leg({
        start: 0, end: 4, course: 0, wind: 10, wave: 1.2, motorHours: 2, propulsion: "fallback",
        midpoint: { wind: 10, wave: 1.2, windFrom: 90, waveFrom: 90, period: 6 },
      }),
    ]),
  });
  assert.equal(bare.status, "scored");
  assert.equal(assist.status, "scored");
  if (bare.status !== "scored" || assist.status !== "scored") return;
  assert.ok(assist.score >= bare.score, `motorsail ${assist.score} vs bare ${bare.score}`);
  assert.ok(bare.penalty > assist.penalty);
});

test("missing directional samples reduce coverage and can block a score", () => {
  const out = scorePassageComfort({
    route: route([
      leg({
        start: 0, end: 6, course: 0, wind: 12, wave: 0.8, motorHours: 0,
        midpoint: { wind: 12, wave: 0.8, period: 6 } as never,
      }),
    ]),
  });
  assert.equal(out.status, "insufficient-data");
  assert.ok(out.coverage < hr38ComfortProfile.minCoverage);
});
