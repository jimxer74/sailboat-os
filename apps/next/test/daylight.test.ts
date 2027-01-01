import assert from "node:assert/strict";
import { test } from "node:test";
import { daylightAt, passageLight } from "../src/daylight.js";

const corfu = [19.92, 39.62] as const;
// Independent Corfu tables for 2026, local minutes converted explicitly to UTC.
// https://www.timeanddate.com/sun/greece/corfu?month=6&year=2026
// https://www.timeanddate.com/sun/greece/corfu?month=12&year=2026
// https://www.timeanddate.com/sun/greece/corfu?month=1&year=2026
test("Corfu rise and set agree within two minutes at the solstices and calendar boundaries", () => {
  for (const [date, rise, set] of [
    ["2026-01-01", "06:01", "15:26"], // UTC+2
    ["2026-06-21", "03:12", "18:11"], // UTC+3
    ["2026-12-21", "05:57", "15:19"], // UTC+2
    ["2026-12-31", "06:00", "15:25"], // UTC+2
  ] as const) {
    const utc = (time: string) => Date.parse(date + "T" + time + "Z");
    const result = daylightAt(utc("00:00"), corfu)!;
    assert.deepEqual(daylightAt(utc("23:59:59.999"), corfu), result);
    assert.equal(result.daylight, false);
    assert.ok(Math.abs(result.sunrise - utc(rise)) <= 120_000, date + " sunrise");
    assert.ok(Math.abs(result.sunset - utc(set)) <= 120_000, date + " sunset");
  }
});

test("light starts at rise, ends at set and follows the position and UTC date", () => {
  const at = Date.UTC(2027, 5, 14);
  const west = [20.03, 39.23] as const;
  const { sunrise, sunset } = daylightAt(at, west)!;
  assert.deepEqual([sunrise - 1, sunrise, sunset - 1, sunset].map(t => daylightAt(t, west)?.daylight),
    [false, true, true, false]);
  assert.equal(daylightAt(sunset - 1, [20.33, 39.23])?.daylight, false);
  assert.ok(daylightAt(at - 1, west)!.sunset < at);
  assert.ok(daylightAt(Date.UTC(2024, 1, 29), west)!.sunrise < Date.UTC(2024, 2, 1));
});

test("a moving trace crosses sunset between the endpoint sunsets and sunrise after UTC midnight", () => {
  const from = Date.UTC(2027, 5, 14, 17), turn = from + 2 * 3_600_000, until = turn + 10 * 3_600_000;
  const start = [20.03, 39.23] as const, end = [20.29, 39.23] as const;
  const first = { from, until: turn, start, end };
  const last = { from: turn, until, start: end, end };
  const bands = passageLight([first, last], from, until)!.days;
  assert.equal(bands.length, 2);
  assert.equal(bands[0]!.from, from);
  assert.ok(bands[0]!.until > daylightAt(from, end)!.sunset);
  assert.ok(bands[0]!.until < daylightAt(from, start)!.sunset);
  assert.deepEqual(bands[1], { from: daylightAt(until, end)!.sunrise, until });
  assert.equal(passageLight([first, last], from, null), null);
  assert.equal(passageLight([first], from, until), null);
  for (const change of [{ from: turn + 1 }, { start }, { end: [20, 75] as const }])
    assert.equal(passageLight([first, { ...last, ...change }], from, until), null);
});

test("rising and setting elsewhere, within three minutes of the almanac", () => {
  // Stockholm, Sydney, Auckland, Las Palmas and Bermuda, in UTC. Sydney's and Auckland's morning is on the day before.
  for (const [at, place, rise, set] of [
    [Date.UTC(2027, 5, 21, 12), [18.07, 59.33], Date.UTC(2027, 5, 21, 1, 31), Date.UTC(2027, 5, 21, 20, 8)],
    [Date.UTC(2027, 11, 21, 23), [151.21, -33.87], Date.UTC(2027, 11, 21, 18, 41), Date.UTC(2027, 11, 22, 9, 5)],
    [Date.UTC(2027, 11, 21, 23), [174.76, -36.85], Date.UTC(2027, 11, 21, 16, 58), Date.UTC(2027, 11, 22, 7, 39)],
  ] as const) {
    const sun = daylightAt(at, place)!;
    assert.ok(Math.abs(sun.sunrise - rise) <= 180_000 && Math.abs(sun.sunset - set) <= 180_000, `${place} ${new Date(sun.sunrise).toISOString()} ${new Date(sun.sunset).toISOString()}`);
  }
});

test("everywhere that is supported the Sun rises and sets once in its day", () => {
  for (const lat of [-60, -35, 0, 35, 60]) for (let lon = -179; lon <= 179; lon += 17.9) for (const month of [0, 2, 5, 8, 11]) {
    const at = Date.UTC(2027, month, 21, 7), sun = daylightAt(at, [lon, lat])!, half = 43_200_000;
    assert.ok(sun.sunrise < sun.sunset && at - sun.sunrise < 2 * half && sun.sunset - at < 2 * half);
    const length = sun.sunset - sun.sunrise, before = daylightAt(at - 2 * half, [lon, lat])!;
    assert.ok(length > 5 * 3_600_000 && length < 20 * 3_600_000, `${lon} ${lat} ${month}`);
    assert.ok(Math.abs(sun.sunrise - before.sunrise - 2 * half) < 360_000, "the day before is nearly the same");
  }
});

test("unknown outside the supported latitudes and time bounds, including missing and nonfinite evidence", () => {
  const at = Date.UTC(2027, 0);
  for (const t of [undefined, null, NaN, Infinity, at + 0.5, Date.UTC(2020, 0) - 1, Date.UTC(2036, 0)])
    assert.equal(daylightAt(t, corfu), null);
  for (const p of [undefined, null, [NaN, 39], [20, Infinity], [20, 89], [20, 60.01], [20, -60.01], [179.5, 0]] as const)
    assert.equal(daylightAt(at, p), null);
  for (const p of [[19, 39], [21, 40]] as const) {
    assert.equal(daylightAt(Date.UTC(2020, 0), p)?.daylight, false);
    assert.equal(daylightAt(Date.UTC(2036, 0) - 1, p)?.daylight, false);
  }
});
