import assert from "node:assert/strict";
import { test } from "node:test";
import { ScheduleError } from "../src/voyage-schedule.ts";
import {
  PROTOTYPE_SPEED_KN, buildRouteMapPaint, cardSummary, cardWeather, corridorTrack, currentRelative, describeWindowSlots, formatDurationHours, waveHeightColor, windArrowColor, windBarbSide,
  passageCurrents, passageMix, passageWaveHeights, passageWaves, passageWinds, passageWeather, routeTrack, scheduleErrorText, summarizeDepartureWindow, summarizePassage, waveSteepnessPercent, type PassageResult,
} from "../src/voyage-wizard-results.ts";
import { corridor } from "../src/voyage-corridor.ts";

test("timing-only results become one estimate card with prototype defaults noted", () => {
  const result: PassageResult = {
    weatherUsed: false,
    departureUtc: "2026-12-15T08:00:00.000Z",
    arrivalUtc: "2026-12-15T14:00:00.000Z",
    miles: 30,
    legs: [{ nm: 15, hours: 3 }, { nm: 15, hours: 3 }],
  };
  const summary = summarizePassage(result, { speedKn: PROTOTYPE_SPEED_KN });
  assert.equal(summary.weatherUsed, false);
  assert.match(summary.defaultsNote, /constant 5 kn/);
  assert.match(summary.sourceNote, /Weather routing off/);
  assert.equal(summary.cards.length, 1);
  assert.equal(summary.cards[0].selected, true);
  assert.equal(summary.cards[0].hours, 6);
  assert.match(cardSummary(summary.cards[0]), /30\.0 NM/);
  assert.doesNotMatch(cardSummary(summary.cards[0]), /h |motor/);
  assert.equal(formatDurationHours(6.5), "6 h 30 m");
  assert.equal(summary.cards[0].mix?.totalH, 6);
  assert.equal(summary.cards[0].mix?.motorH, 6);
});

test("highlight positions and corridor tracks feed the options map geometry", async () => {
  const grid = await corridor(
    { latitude: 38.93, longitude: 20.68 },
    { latitude: 39.43, longitude: 20.2 },
  );
  const preferred = {
    departure: 8, arrival: 14, miles: 28, peakWind: 18, peakWave: 1.2, motorHours: 0,
    legs: [{ endPoint: { row: grid.levels, lane: 4 }, wind: 18, wave: 1.2 }],
  } as PassageResult extends { weatherUsed: true } ? PassageResult["route"] : never;
  const otherTrack = [
    { latitude: 38.95, longitude: 20.65 },
    { latitude: 39.2, longitude: 20.4 },
    { latitude: 39.4, longitude: 20.25 },
  ];
  const summary = summarizePassage({
    weatherUsed: true,
    departureUtc: "2026-12-15T08:00:00.000Z",
    arrivalUtc: "2026-12-15T14:00:00.000Z",
    miles: 28,
    route: preferred,
    plan: { preferred, options: [{ label: "Preferred", route: preferred }] },
    midnightUtc: "2026-12-15T00:00:00.000Z",
    horizonUtc: "2026-12-19T12:00:00.000Z",
  }, {
    speedKn: 5,
    grid,
    highlights: [{
      option: {
        route: preferred,
        departureUtc: "2026-12-15T08:00:00.000Z",
        arrivalUtc: "2026-12-15T14:00:00.000Z",
        positions: otherTrack,
      },
      labels: ["Preferred"],
      withinAllowance: true,
    }],
  });
  assert.deepEqual(summary.cards[0].positions, otherTrack);
  const rebuilt = routeTrack(grid, preferred);
  assert.equal(rebuilt.length >= 2, true);
  assert.deepEqual(rebuilt[0], grid.position(0, 4));
  const bare = corridorTrack(grid);
  assert.equal(bare.length, grid.route.length);
  assert.deepEqual(bare[0], grid.route[0].position);
});

test("forecast results list plan options and mark the preferred route", () => {
  const preferred = {
    departure: 8, arrival: 14, miles: 28, peakWind: 18, peakWave: 1.2, motorHours: 0,
    legs: [
      { start: 8, end: 11, course: 0, wind: 12, wave: 0.6, motorHours: 0,
        midpoint: { wind: 12, wave: 0.6, windFrom: 220, waveFrom: 200, period: 5 } },
      { start: 11, end: 14, course: 10, wind: 18, wave: 1.2, motorHours: 0,
        midpoint: { wind: 18, wave: 1.2, windFrom: 235, waveFrom: 250, period: 6 } },
    ],
  } as PassageResult extends { weatherUsed: true } ? PassageResult["route"] : never;
  const other = {
    ...preferred, arrival: 15, miles: 29, peakWind: 12, peakWave: 0.8, motorHours: 2,
    legs: [
      { start: 8, end: 15, course: 90, wind: 12, wave: 0.8, motorHours: 2,
        midpoint: { wind: 12, wave: 0.8, windFrom: 180, waveFrom: 170, period: 5 } },
    ],
  };
  const result: PassageResult = {
    weatherUsed: true,
    departureUtc: "2026-12-15T08:00:00.000Z",
    arrivalUtc: "2026-12-15T14:00:00.000Z",
    miles: 28,
    route: preferred,
    plan: {
      preferred,
      options: [
        { label: "Earliest arrival", route: preferred },
        { label: "Lower wave exposure", route: other },
      ],
    },
    midnightUtc: "2026-12-15T00:00:00.000Z",
    horizonUtc: "2026-12-19T12:00:00.000Z",
    polarSource: "example",
  };
  const summary = summarizePassage(result, {
    speedKn: 5, windLimitKn: 25, waveLimitM: 2, includeEnsemble: true, includeCurrents: true,
  });
  assert.equal(summary.cards.length, 2);
  assert.equal(summary.cards[0].selected, true);
  assert.equal(summary.cards[1].selected, false);
  assert.equal(summary.cards[0].leaveUtc, "2026-12-15T08:00:00.000Z");
  assert.equal(summary.cards[1].arriveUtc, "2026-12-15T15:00:00.000Z");
  assert.equal(summary.cards[0].peakWind, 18);
  assert.equal(summary.cards[0].peakWindFrom, 235);
  assert.equal(summary.cards[0].peakWaveFrom, 250);
  assert.match(summary.sourceNote, /Ensemble members were downloaded/);
  assert.match(summary.polarNote!, /example polar/);
  assert.doesNotMatch(cardSummary(summary.cards[1]), /motor/);
  assert.equal(cardWeather(summary.cards[0]), "", "peak wind lives in the Wind chart");
  assert.ok(summary.cards[0].winds);
  assert.equal(summary.cards[0].winds!.peakWindKn, 18);
  assert.ok(summary.cards[1].mix && summary.cards[1].mix.motorH >= 2 - 1e-9);
});

test("passage mix splits sail by true wind angle and keeps motor separate", () => {
  const mix = passageMix({
    departure: 0, arrival: 10, motorHours: 2,
    legs: [
      { start: 0, end: 3, course: 0, motorHours: 0, wind: 10, wave: 1,
        midpoint: { wind: 10, wave: 1, windFrom: 0, waveFrom: 0, period: 5 } }, // TWA 0 → close
      { start: 3, end: 6, course: 90, motorHours: 0, wind: 10, wave: 1,
        midpoint: { wind: 10, wave: 1, windFrom: 0, waveFrom: 0, period: 5 } }, // TWA 90 → beam
      { start: 6, end: 8, course: 180, motorHours: 0, wind: 10, wave: 1,
        midpoint: { wind: 10, wave: 1, windFrom: 0, waveFrom: 0, period: 5 } }, // TWA 180 → downwind
      { start: 8, end: 10, course: 90, motorHours: 2, wind: 4, wave: 0.5,
        midpoint: { wind: 4, wave: 0.5, windFrom: 0, waveFrom: 0, period: 5 } }, // motor
    ] as never,
  });
  assert.equal(mix.closeH, 3);
  assert.equal(mix.beamH, 3);
  assert.equal(mix.downwindH, 2);
  assert.equal(mix.motorH, 2);
  assert.equal(mix.totalH, 10);
});

test("passage waves splits relative wave angle and takes period at peak height", () => {
  const waves = passageWaves({
    departure: 0, arrival: 8, peakWave: 1.8,
    legs: [
      { start: 0, end: 2, course: 0, wind: 12, wave: 1.2,
        midpoint: { wind: 12, wave: 1.2, windFrom: 10, waveFrom: 0, period: 6 } }, // head
      { start: 2, end: 4, course: 0, wind: 12, wave: 1.5,
        midpoint: { wind: 12, wave: 1.5, windFrom: 10, waveFrom: 70, period: 5 } }, // beam
      { start: 4, end: 6, course: 0, wind: 10, wave: 1.8,
        midpoint: { wind: 10, wave: 1.8, windFrom: 10, waveFrom: 120, period: 7 } }, // quartering / peak
      { start: 6, end: 8, course: 0, wind: 8, wave: 1.0,
        midpoint: { wind: 8, wave: 1.0, windFrom: 10, waveFrom: 180, period: 4 } }, // following
    ] as never,
  });
  assert.ok(waves);
  assert.equal(waves!.headH, 2);
  assert.equal(waves!.beamH, 2);
  assert.equal(waves!.quarterH, 2);
  assert.equal(waves!.followH, 2);
  assert.equal(waves!.peakWaveM, 1.8);
  assert.equal(waves!.minPeriodS, 7, "period at max wave, not the route-wide minimum");
});

test("passage wave heights band by significant height and report max steepness", () => {
  assert.equal(waveSteepnessPercent(1.8, 7)?.toFixed(2), (100 * 1.8 / (9.81 * 49 / (2 * Math.PI))).toFixed(2));
  assert.equal(waveSteepnessPercent(0, 7), undefined);
  const heights = passageWaveHeights({
    departure: 0, arrival: 10, peakWave: 2.1,
    legs: [
      { start: 0, end: 2, course: 0, wind: 10, wave: 0.3,
        midpoint: { wind: 10, wave: 0.3, period: 5 } },
      { start: 2, end: 4, course: 0, wind: 10, wave: 0.8,
        midpoint: { wind: 10, wave: 0.8, period: 6 } },
      { start: 4, end: 6, course: 0, wind: 12, wave: 1.2,
        midpoint: { wind: 12, wave: 1.2, period: 5 } },
      { start: 6, end: 8, course: 0, wind: 14, wave: 1.7,
        midpoint: { wind: 14, wave: 1.7, period: 6 } },
      { start: 8, end: 10, course: 0, wind: 16, wave: 2.1,
        midpoint: { wind: 16, wave: 2.1, period: 7 } },
    ] as never,
  });
  assert.ok(heights);
  assert.equal(heights!.calmH, 2);
  assert.equal(heights!.slightH, 2);
  assert.equal(heights!.moderateH, 2);
  assert.equal(heights!.roughH, 2);
  assert.equal(heights!.highH, 2);
  assert.equal(heights!.peakWaveM, 2.1);
  assert.equal(heights!.maxSteepnessPct, waveSteepnessPercent(1.2, 5));
});

test("route map paint colours legs and marks tacks and gybes", () => {
  const positions = [
    { latitude: 38.9, longitude: 20.7 },
    { latitude: 39.1, longitude: 20.5 },
    { latitude: 39.3, longitude: 20.3 },
    { latitude: 39.4, longitude: 20.2 },
  ];
  const paint = buildRouteMapPaint(positions, {
    legs: [
      { start: 0, end: 2, course: 0, wind: 8, wave: 0.5, motorHours: 0, manoeuvre: "Tack",
        midpoint: { wind: 8, wave: 0.5, windFrom: 0, waveFrom: 0, period: 5 } },
      { start: 2, end: 4, course: 0, wind: 22, wave: 1.2, motorHours: 0, manoeuvre: "Gybe",
        midpoint: { wind: 22, wave: 1.2, windFrom: 180, waveFrom: 180, period: 6 } }, // downwind / following
      { start: 4, end: 6, course: 90, wind: 12, wave: 0.8, motorHours: 2,
        midpoint: { wind: 12, wave: 0.8, windFrom: 0, waveFrom: 90, period: 5 } },
    ] as never,
  });
  assert.ok(paint);
  assert.equal(paint!.sail.length, 3);
  assert.equal(paint!.sail[0].label, "Close");
  assert.equal(paint!.sail[1].label, "Downwind");
  assert.equal(paint!.sail[2].label, "Motor");
  assert.equal(paint!.waves[0].label, "Head seas");
  assert.equal(paint!.waves[1].label, "Following seas");
  assert.equal(paint!.waveHeight[0].label, "0.5–1 m");
  assert.equal(paint!.waveHeight[0].cls, "wz-mix-yellow");
  assert.equal(paint!.waveHeight[1].label, "1–1.5 m");
  assert.equal(paint!.waveHeight[1].cls, "wz-mix-orange");
  assert.equal(paint!.wind[0].label, "Light 0–10 kn");
  assert.equal(paint!.wind[1].label, "Strong 20–30 kn");
  assert.deepEqual(paint!.manoeuvres.map(m => m.kind), ["Tack", "Gybe"]);
  assert.deepEqual(paint!.manoeuvres[0].at, positions[0]);
  assert.deepEqual(paint!.manoeuvres[1].at, positions[1]);
  assert.equal(paint!.windBarbs.length, 3);
  assert.equal(paint!.windBarbs[0].fromDeg, 0);
  assert.equal(paint!.windBarbs[0].towardDeg, 180);
  assert.equal(paint!.windBarbs[0].courseDeg, 0);
  assert.equal(paint!.windBarbs[0].color, windArrowColor(8));
  assert.equal(paint!.windBarbs[1].fromDeg, 180);
  assert.equal(paint!.windBarbs[1].towardDeg, 0);
  assert.equal(paint!.windBarbs[1].color, windArrowColor(22));
  assert.equal(paint!.windBarbs[2].courseDeg, 90);
  assert.equal(paint!.waveMarks.length, 3);
  assert.equal(paint!.waveMarks[0].meters, 0.5);
  assert.equal(paint!.waveMarks[0].color, waveHeightColor(0.5));
  assert.equal(paint!.waveMarks[0].periodS, 5);
  assert.equal(paint!.waveMarks[0].fromDeg, 0);
  assert.equal(paint!.waveMarks[0].towardDeg, 180);
  assert.equal(paint!.waveMarks[1].meters, 1.2);
  assert.equal(paint!.waveMarks[1].color, waveHeightColor(1.2));
  assert.equal(paint!.waveMarks[1].towardDeg, 0);
  assert.match(windArrowColor(0), /^rgb\(/);
  assert.match(windArrowColor(40), /^rgb\(/);
  assert.notEqual(windArrowColor(4), windArrowColor(22));
  assert.notEqual(windArrowColor(22), windArrowColor(36));
  assert.notEqual(waveHeightColor(0.3), waveHeightColor(1.8));
  assert.equal(windBarbSide(0, 90), 1, "wind from starboard → starboard side");
  assert.equal(windBarbSide(0, 270), -1, "wind from port → port side");
  assert.equal(windBarbSide(0, 0), -1, "dead ahead defaults to port");
});

test("passage currents split head/tail/cross and track max opposing flow", () => {
  assert.equal(currentRelative(0, { speed: 1, toward: 0 }), "tail");
  assert.equal(currentRelative(0, { speed: 1, toward: 180 }), "head");
  assert.equal(currentRelative(0, { speed: 1, toward: 90 }), "cross");
  const currents = passageCurrents({
    departure: 0, arrival: 6,
    legs: [
      { start: 0, end: 2, course: 0, wind: 12, wave: 0.5,
        current: { speed: 0.8, toward: 180 },
        opposition: { time: 1, component: 0.6, weather: {} as never, flow: { speed: 0.8, toward: 180 } } },
      { start: 2, end: 4, course: 0, wind: 10, wave: 0.4,
        current: { speed: 0.5, toward: 0 } },
      { start: 4, end: 6, course: 0, wind: 10, wave: 0.4,
        current: { speed: 0.7, toward: 90 } },
    ] as never,
  });
  assert.ok(currents);
  assert.equal(currents!.headH, 2);
  assert.equal(currents!.tailH, 2);
  assert.equal(currents!.crossH, 2);
  assert.equal(currents!.maxCurrentKn, 0.8);
  assert.equal(currents!.maxOpposingKn, 0.6);
  const paint = buildRouteMapPaint(
    [{ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 }, { latitude: 2, longitude: 0 }, { latitude: 3, longitude: 0 }],
    { legs: [
      { start: 0, end: 2, course: 0, wind: 12, wave: 0.5, current: { speed: 0.8, toward: 180 },
        opposition: { time: 1, component: 0.6, weather: {} as never, flow: { speed: 0.8, toward: 180 } } },
      { start: 2, end: 4, course: 0, wind: 10, wave: 0.4, current: { speed: 0.5, toward: 0 } },
      { start: 4, end: 6, course: 0, wind: 10, wave: 0.4, current: { speed: 0.7, toward: 90 } },
    ] as never },
  );
  assert.equal(paint!.current.length, 3);
  assert.equal(paint!.current[0].emphasis, true);
  assert.equal(paint!.current[1].emphasis, undefined);
  assert.match(paint!.current[0].label, /wind against current/);
});

test("passage winds splits speed bands and keeps optional gust separate", () => {
  const winds = passageWinds({
    departure: 0, arrival: 8, peakWind: 32,
    legs: [
      { start: 0, end: 2, course: 0, wind: 8, wave: 0.5,
        midpoint: { wind: 8, wave: 0.5, windFrom: 0, waveFrom: 0, period: 5 } }, // light
      { start: 2, end: 4, course: 0, wind: 15, wave: 0.8,
        midpoint: { wind: 15, wave: 0.8, windFrom: 0, waveFrom: 0, period: 5 } }, // moderate
      { start: 4, end: 6, course: 0, wind: 24, wave: 1.2,
        midpoint: { wind: 24, wave: 1.2, windFrom: 0, waveFrom: 0, period: 5 } }, // strong
      { start: 6, end: 8, course: 0, wind: 32, wave: 1.6,
        midpoint: { wind: 32, wave: 1.6, windFrom: 0, waveFrom: 0, period: 5, gust: 40 } }, // gale + gust
    ] as never,
  });
  assert.ok(winds);
  assert.equal(winds!.lightH, 2);
  assert.equal(winds!.moderateH, 2);
  assert.equal(winds!.strongH, 2);
  assert.equal(winds!.galeH, 2);
  assert.equal(winds!.peakWindKn, 32);
  assert.equal(winds!.peakGustKn, 40);
  assert.equal(passageWinds({ departure: 0, arrival: 2, peakWind: 12, legs: [
    { start: 0, end: 2, course: 0, wind: 12, wave: 0.5 } as never,
  ] })!.peakGustKn, undefined);
});

test("passage weather uses peak-leg directions and omits missing bearings", () => {
  const withDir = passageWeather({
    peakWind: 20, peakWave: 1.5,
    legs: [
      { wind: 10, wave: 0.5 } as never,
      { wind: 20, wave: 1.5, midpoint: { wind: 20, wave: 1.5, windFrom: 90, waveFrom: 110, period: 7 } } as never,
    ],
  });
  assert.equal(withDir.peakWindFrom, 90);
  assert.equal(withDir.peakWaveFrom, 110);
  const noDir = passageWeather({
    peakWind: 15, peakWave: 1,
    legs: [{ wind: 15, wave: 1 } as never],
  });
  assert.equal(noDir.peakWindFrom, undefined);
  assert.equal(noDir.peakWaveFrom, undefined);
  assert.match(cardWeather({
    id: "x", label: "t", selected: true, leaveUtc: "2026-12-15T08:00:00.000Z",
    arriveUtc: "2026-12-15T12:00:00.000Z", miles: 20, hours: 4, weatherUsed: true,
    peakWind: 15, peakWave: 1,
  }), /wind direction unavailable/);
  assert.equal(cardWeather({
    id: "x", label: "t", selected: true, leaveUtc: "2026-12-15T08:00:00.000Z",
    arriveUtc: "2026-12-15T12:00:00.000Z", miles: 20, hours: 4, weatherUsed: true,
    peakWind: 15, peakWave: 1,
    winds: { lightH: 0, moderateH: 4, strongH: 0, galeH: 0, totalH: 4, peakWindKn: 15 },
  }), "");
  assert.equal(cardWeather({
    id: "x", label: "t", selected: true, leaveUtc: "2026-12-15T08:00:00.000Z",
    arriveUtc: "2026-12-15T12:00:00.000Z", miles: 20, hours: 4, weatherUsed: false,
  }), "");
});

test("leave-anytime comparison cards merge duplicate winners and note sampling", () => {
  const preferred = {
    departureUtc: "2026-12-15T08:00:00.000Z", arrivalUtc: "2026-12-15T14:00:00.000Z",
    durationMinutes: 360, polarSource: "example" as const,
    route: {
      miles: 28, peakWind: 16, peakWave: 0.9, motorHours: 0,
      legs: [{ wind: 16, wave: 0.9, midpoint: { wind: 16, wave: 0.9, windFrom: 210, waveFrom: 200, period: 5 } }],
    } as never,
  };
  const summary = summarizeDepartureWindow({
    status: "compared", stepMinutes: 60, horizonUtc: "2026-12-19T12:00:00.000Z",
    preferred, earliest: preferred, fastest: preferred,
    gentlest: {
      ...preferred, departureUtc: "2026-12-15T10:00:00.000Z", arrivalUtc: "2026-12-15T17:00:00.000Z",
      durationMinutes: 420,
      route: {
        miles: 29, peakWind: 12, peakWave: 0.6, motorHours: 1,
        legs: [{ wind: 12, wave: 0.6, midpoint: { wind: 12, wave: 0.6, windFrom: 190, waveFrom: 185, period: 5 } }],
      } as never,
    },
    slots: [
      { departureUtc: "2026-12-15T08:00:00.000Z", status: "available" },
      { departureUtc: "2026-12-15T09:00:00.000Z", status: "no-passage", reasons: ["waves"] },
      { departureUtc: "2026-12-15T10:00:00.000Z", status: "available" },
    ],
  }, { speedKn: 5, windLimitKn: 25, waveLimitM: 2, includeCurrents: true });
  assert.equal(summary.cards.length, 2);
  assert.match(summary.cards[0].label, /Preferred/);
  assert.match(summary.cards[0].label, /Earliest arrival/);
  assert.match(summary.cards[0].label, /Fastest underway/);
  assert.equal(summary.cards[1].label, "Gentlest");
  assert.match(summary.sourceNote, /sampled every 60 min/);
  assert.match(summary.sourceNote, /2 of 3 leave times worked/);
  assert.match(summary.diagNote!, /waves over 2 m/);
  assert.match(summary.polarNote!, /example polar/);
  assert.equal(summary.cards[0].peakWindFrom, 210);
  assert.equal(summary.cards[0].peakWaveFrom, 200);
  assert.equal(cardWeather(summary.cards[0]), "");
  assert.equal(summary.cards[0].winds?.peakWindKn, 16);
});

test("leave-anytime failure explains slot classes, constraint codes and examples", () => {
  const dig = describeWindowSlots([
    { departureUtc: "2026-12-15T08:00:00.000Z", status: "no-passage", reasons: ["waves"] },
    { departureUtc: "2026-12-15T09:00:00.000Z", status: "no-passage", reasons: ["wind", "waves"] },
    { departureUtc: "2026-12-15T10:00:00.000Z", status: "forecast-gap" },
    { departureUtc: "2026-12-16T20:00:00.000Z", status: "beyond-forecast" },
  ], { windLimitKn: 25, waveLimitM: 2 });
  assert.match(dig.countsLine, /0 of 4 sampled leave times worked/);
  assert.match(dig.countsLine, /blocked by weather/);
  assert.match(dig.countsLine, /beyond downloaded forecast/);
  assert.match(dig.reasonsLine!, /2× waves over 2 m/);
  assert.match(dig.reasonsLine!, /1× wind over 25 kn/);
  assert.match(dig.examplesLine!, /2026-12-15 08:00 UTC — wave limit/);
  assert.match(dig.suggestion, /Weather limits blocked/);

  const summary = summarizeDepartureWindow({
    status: "unavailable", stepMinutes: 60, horizonUtc: "2026-12-19T12:00:00.000Z",
    slots: [
      { departureUtc: "2026-12-15T08:00:00.000Z", status: "no-passage", reasons: ["waves"] },
      { departureUtc: "2026-12-15T09:00:00.000Z", status: "no-passage", reasons: ["waves"] },
    ],
  }, { speedKn: 5, windLimitKn: 25, waveLimitM: 2 });
  assert.equal(summary.cards.length, 0);
  assert.match(summary.emptyReason!, /No sampled leave time met the limits/);
  assert.match(summary.diagNote!, /0 of 2/);
  assert.match(summary.diagNote!, /2× waves over 2 m/);
  assert.match(summary.diagNote!, /Examples:/);
});

test("schedule errors get plain wizard wording and never invent a simulated fallback", () => {
  assert.match(scheduleErrorText(new ScheduleError("missing-forecast", "Download a matching forecast before planning.")), /No matching forecast/);
  assert.match(scheduleErrorText(new ScheduleError("beyond-forecast", "Requested time exceeds the downloaded forecast.", "2026-12-19T12:00:00.000Z")), /beyond the downloaded forecast.*2026-12-19 12:00 UTC/);
  assert.match(scheduleErrorText(new ScheduleError("no-passage", "No evaluated departure met the passage limits and time window.")), /No evaluated departure/);
  assert.match(scheduleErrorText(new ScheduleError("forecast-gap", "Forecast coverage was incomplete along the passage.")), /gap/);
  const abort = new Error("aborted");
  abort.name = "AbortError";
  assert.match(scheduleErrorText(abort), /cancelled/);
});

// ---- E01: uncertainty flows into result cards ------------------------------------------------

test("summarizePassage carries per-option stress and ensemble counts onto each card", () => {
  const route = {
    miles: 28, peakWind: 18, peakWave: 1.2, motorHours: 0,
    departure: 8, arrival: 14,
    legs: [{ wind: 18, wave: 1.2 }],
  };
  const altRoute = { ...route, miles: 30, peakWind: 15, peakWave: 0.9 };
  const summary = summarizePassage({
    weatherUsed: true,
    departureUtc: "2026-12-15T08:00:00.000Z",
    arrivalUtc: "2026-12-15T14:00:00.000Z",
    miles: 28,
    route: route as never,
    plan: { options: [
      { label: "Preferred", route: route as never,
        uncertainty: { stress: { total: 6, met: 5, failed: 0, unknown: 1 } } },
      { label: "More robust", route: altRoute as never,
        uncertainty: {
          stress: { total: 6, met: 6, failed: 0, unknown: 0 },
          ensemble: { total: 40, met: 30, failed: 6, unknown: 4 },
        } },
    ], preferred: route as never },
    midnightUtc: "2026-12-15T00:00:00.000Z",
    horizonUtc: "2026-12-19T12:00:00.000Z",
  }, { speedKn: 5 });
  assert.equal(summary.cards.length, 2);
  assert.deepEqual(summary.cards[0].uncertainty, { stress: { total: 6, met: 5, failed: 0, unknown: 1 } });
  assert.deepEqual(summary.cards[1].uncertainty, {
    stress: { total: 6, met: 6, failed: 0, unknown: 0 },
    ensemble: { total: 40, met: 30, failed: 6, unknown: 4 },
  });
});

test("summarizeDepartureWindow carries uncertainty from both highlight and pick paths", () => {
  const route = {
    miles: 28, peakWind: 16, peakWave: 0.9, motorHours: 0,
    departure: 8, arrival: 14,
    legs: [{ wind: 16, wave: 0.9 }],
  };
  const stress = { total: 6, met: 4, failed: 1, unknown: 1 };
  const ensemble = { total: 40, met: 32, failed: 4, unknown: 4 };

  // Picks path: no highlights field; uncertainty sits directly on the picked rows.
  const picks = summarizeDepartureWindow({
    status: "compared", stepMinutes: 60, horizonUtc: "2026-12-19T12:00:00.000Z",
    preferred: {
      departureUtc: "2026-12-15T08:00:00.000Z", arrivalUtc: "2026-12-15T14:00:00.000Z",
      durationMinutes: 360, route: route as never, uncertainty: { stress },
    },
    earliest: {
      departureUtc: "2026-12-15T07:00:00.000Z", arrivalUtc: "2026-12-15T13:30:00.000Z",
      durationMinutes: 390, route: { ...route, miles: 30 } as never,
      uncertainty: { stress: { total: 6, met: 6, failed: 0, unknown: 0 }, ensemble },
    },
    slots: [
      { departureUtc: "2026-12-15T07:00:00.000Z", status: "available" },
      { departureUtc: "2026-12-15T08:00:00.000Z", status: "available" },
    ],
  }, { speedKn: 5 });
  assert.equal(picks.cards.length, 2);
  // preferred (selected card) → stress only
  const preferredCard = picks.cards.find(c => c.selected)!;
  assert.deepEqual(preferredCard.uncertainty, { stress });
  // earliest → stress + ensemble
  const earliestCard = picks.cards.find(c => !c.selected)!;
  assert.deepEqual(earliestCard.uncertainty, {
    stress: { total: 6, met: 6, failed: 0, unknown: 0 }, ensemble,
  });

  // Highlights path: uncertainty on row.option.
  const highlights = summarizeDepartureWindow({
    status: "compared", stepMinutes: 60, horizonUtc: "2026-12-19T12:00:00.000Z",
    preferred: {
      departureUtc: "2026-12-15T08:00:00.000Z", arrivalUtc: "2026-12-15T14:00:00.000Z",
      durationMinutes: 360, route: route as never,
    },
    highlights: [
      { labels: ["Earliest arrival"], withinAllowance: true,
        option: {
          route: route as never, departureUtc: "2026-12-15T08:00:00.000Z",
          arrivalUtc: "2026-12-15T14:00:00.000Z", uncertainty: { stress, ensemble },
        } },
      { labels: ["More robust"], withinAllowance: true,
        option: {
          route: { ...route, peakWind: 18 } as never, departureUtc: "2026-12-15T09:00:00.000Z",
          arrivalUtc: "2026-12-15T15:00:00.000Z",
          uncertainty: { stress: { total: 6, met: 6, failed: 0, unknown: 0 } },
        } },
    ],
    slots: [{ departureUtc: "2026-12-15T08:00:00.000Z", status: "available" }],
  }, { speedKn: 5 });
  assert.equal(highlights.cards.length, 2);
  assert.deepEqual(highlights.cards[0].uncertainty, { stress, ensemble });
  assert.deepEqual(highlights.cards[1].uncertainty, { stress: { total: 6, met: 6, failed: 0, unknown: 0 } });
});

test("a card without uncertainty keeps the field undefined so the Compare dialog can skip the row", () => {
  const route = {
    miles: 28, peakWind: 16, peakWave: 0.9, motorHours: 0,
    departure: 8, arrival: 14,
    legs: [{ wind: 16, wave: 0.9 }],
  };
  const summary = summarizePassage({
    weatherUsed: true,
    departureUtc: "2026-12-15T08:00:00.000Z",
    arrivalUtc: "2026-12-15T14:00:00.000Z",
    miles: 28,
    route: route as never,
    plan: { options: [{ label: "Preferred", route: route as never }], preferred: route as never },
    midnightUtc: "2026-12-15T00:00:00.000Z",
    horizonUtc: "2026-12-19T12:00:00.000Z",
  }, { speedKn: 5 });
  assert.equal(summary.cards[0].uncertainty, undefined);
});
