import assert from "node:assert/strict";
import { test } from "node:test";
import { daylightAt } from "../src/daylight.js";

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

test("unknown outside the regional and time bounds, including missing and nonfinite evidence", () => {
  const at = Date.UTC(2027, 0);
  for (const t of [undefined, null, NaN, Infinity, at + 0.5, Date.UTC(2020, 0) - 1, Date.UTC(2036, 0)])
    assert.equal(daylightAt(t, corfu), null);
  for (const p of [undefined, null, [NaN, 39], [20, Infinity], [20, 89], [20, 38.99], [18.99, 39], [21.01, 40], [39, 20]] as const)
    assert.equal(daylightAt(at, p), null);
  for (const p of [[19, 39], [21, 40]] as const) {
    assert.equal(daylightAt(Date.UTC(2020, 0), p)?.daylight, false);
    assert.equal(daylightAt(Date.UTC(2036, 0) - 1, p)?.daylight, false);
  }
});
