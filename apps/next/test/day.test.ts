import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, lookAheadEnd, type OutlookPoint } from "../src/assess.js";
import { CARD, skyOfHour, summariseDays } from "../src/day.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { supplied, SUPPLIED } from "./helpers.js";

const HOUR = 3_600_000;
const MIDNIGHT = Date.parse("2027-06-14T00:00Z");
const base: OutlookPoint = { at: 0, directionDeg: 300, speedKn: 7, gustKn: 10, cloudPct: 0, rainMm: 0, thunderPct: 0, waveM: 0.3, waveFromDeg: 300, tempC: 25, exposure: "sheltered", verdict: "minor" };
const hourly = (changes: Record<number, Partial<OutlookPoint>> = {}, hours = 72): OutlookPoint[] => Array.from({ length: hours }, (_, hour) => ({ ...base, at: MIDNIGHT + hour * HOUR, ...changes[hour] }));
const range = (from: number, to: number, change: Partial<OutlookPoint>) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, change]));
const days = (changes: Record<number, Partial<OutlookPoint>> = {}, hours = 72, now = MIDNIGHT) => summariseDays(hourly(changes, hours), now, 0);

test("an even day has a picture, typical wind and no events", () => {
  assert.deepEqual(days()[0], { start: MIDNIGHT, coverage: "complete", sky: "sun", directionDeg: 300, speedKn: 7, gustKn: 10, waveM: 0.3, waveFromDeg: 300, highC: 25, review: false, events: [] });
});

test("one windy hour at any time of any day becomes an event and leaves the typical wind alone", () => {
  for (let hour = 0; hour < 72; hour += 1) {
    const day = days({ [hour]: { speedKn: 20, gustKn: 30, directionDeg: 180, verdict: "review" } })[Math.floor(hour / 24)]!;
    assert.equal(day.speedKn, 7);
    const at = MIDNIGHT + hour * HOUR;
    const night = hour % 24 < CARD.dayFromHour || hour % 24 >= CARD.dayToHour;
    assert.deepEqual(day.events, [{ kind: "wind", from: at, to: at + HOUR, night, review: true, directionDeg: 180, speedKn: 20, gustKn: 30 }]);
  }
});

test("stronger wind that needs no review is still shown, without a warning", () => {
  const [event] = days(range(22, 24, { speedKn: 14, gustKn: 18 }))[0]!.events;
  assert.ok(event?.kind === "wind" && event.night && !event.review);
});

test("wind that needs review most of the day is the day's weather, not an event", () => {
  const day = days(range(4, 22, { speedKn: 20, gustKn: 30, verdict: "review" }))[0]!;
  assert.deepEqual([day.review, day.speedKn, day.gustKn, day.events.length], [true, 20, 30, 0]);
});

test("higher waves for a few hours are an event, and missing waves stay missing", () => {
  const day = days(range(1, 4, { waveM: 1.2 }))[0]!;
  assert.deepEqual([day.waveM, day.events], [0.3, [{ kind: "waves", from: MIDNIGHT + HOUR, to: MIDNIGHT + 4 * HOUR, night: true, review: false, waveM: 1.2 }]]);
  const missing = days(range(0, 24, { waveM: null, waveFromDeg: null }))[0]!;
  assert.deepEqual([missing.waveM, missing.waveFromDeg], [null, null]);
});

test("the temperature is the highest left in the day, and unknown when an hour is missing", () => {
  assert.equal(days({ 15: { tempC: 31.4 }, 3: { tempC: 12 } })[0]!.highC, 31.4);
  assert.equal(days({ 10: { tempC: 31 } }, 72, MIDNIGHT + 12 * HOUR)[0]!.highC, 25, "what has passed does not count");
  assert.equal(days({ 15: { tempC: null } })[0]!.highC, null);
  assert.equal(days({}, 30)[1]!.highC, null, "the forecast ends before the day does");
  assert.equal(summariseDays(hourly().filter((_, hour) => hour % 3 === 0), MIDNIGHT, 0)[0]!.highC, 25, "a forecast every three hours is enough");
  assert.equal(days(range(0, 24, { tempC: 0 }))[0]!.highC, 0, "freezing is a value, not a gap");
});

test("a thunderstorm chance is an event with its hours", () => {
  const day = days(range(15, 18, { thunderPct: 40 }))[0]!;
  assert.deepEqual(day.events, [{ kind: "thunder", from: MIDNIGHT + 15 * HOUR, to: MIDNIGHT + 18 * HOUR, night: false, review: true }]);
  assert.equal(skyOfHour({ ...base, thunderPct: 40 }), "thunder");
});

test("short rain is an event and lasting rain is the day's weather", () => {
  const short = days(range(13, 15, { rainMm: 1, cloudPct: 90 }))[0]!;
  assert.deepEqual([short.sky, short.events.map((event) => event.kind)], ["sun", ["rain"]]);
  const lasting = days(range(8, 18, { rainMm: 1, cloudPct: 100 }))[0]!;
  assert.deepEqual([lasting.sky, lasting.events.length], ["rain", 0]);
});

test("missing hours or values make the day partial, and missing sky is not sunshine", () => {
  assert.equal(days({ 12: { gustKn: null } })[0]!.coverage, "partial");
  assert.equal(days({ 12: { cloudPct: null } })[0]!.sky, "unknown");
  assert.deepEqual(days({}, 30).map((day) => day.coverage), ["complete", "partial", "none"]);
  assert.equal(skyOfHour({ ...base, rainMm: null }), "unknown");
});

test("today covers only what is left of it, in the scenario's local time", () => {
  const late = days(range(8, 12, { speedKn: 25, gustKn: 35, verdict: "review" }), 72, MIDNIGHT + 13 * HOUR)[0]!;
  assert.equal(late.events.length, 0);
  assert.equal(summariseDays(hourly(), MIDNIGHT + 22 * HOUR, 180)[0]!.start, MIDNIGHT + 21 * HOUR);
  assert.equal(lookAheadEnd(MIDNIGHT + 10 * HOUR, 180), MIDNIGHT + 69 * HOUR);
  assert.equal(days({}, 72, MIDNIGHT + 23 * HOUR)[0]!.speedKn, 7, "after the daytime hours the rest of the night is used");
});

test("in every supplied run, no hour is much stronger than its card says, and a marked card always has a review headline", () => {
  for (const name of SUPPLIED) {
    let run = startRun(supplied(name));
    while (run.now < run.scenario.end) {
      const { outlook, tone } = assess(evidenceOf(run));
      const cards = summariseDays(outlook?.points ?? [], run.now, run.scenario.utcOffsetMinutes);
      for (const card of cards) {
        const shown = Math.max(card.gustKn ?? 0, ...card.events.map((event) => (event.kind === "wind" ? event.gustKn ?? 0 : 0)));
        for (const point of outlook?.points ?? []) {
          if (point.at < Math.max(card.start, run.now) || point.at >= card.start + 24 * HOUR) continue;
          assert.ok((point.gustKn ?? 0) < shown + CARD.extraGustKn, `${name} ${point.gustKn} against ${shown}`);
        }
        if (card.review || card.events.some((event) => event.review)) assert.equal(tone, "review");
      }
      run = step(run);
    }
  }
});
