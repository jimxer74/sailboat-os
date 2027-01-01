import assert from "node:assert/strict";
import { test } from "node:test";
import { inkOn, slotsOf, slotTimes, writeFrom } from "../src/details.js";
import type { Moment } from "../src/inspect.js";
import { WAVE_STOPS, waveColour, WIND_STOPS, windColour } from "../src/ramp.js";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const moment = (from: number, until: number, more: Partial<Moment> = {}): Moment => ({ from, until, sail: "Beam", windAngleDeg: 90, windFromBowDeg: 90, windKn: 10, gustKn: 15, waveM: 1, waveSide: "Beam", waveAngleDeg: 90, periodS: 7, over: [], gaps: [], ...more });

test("the cells cover all of the passage, and are never more than have room for a value", () => {
  for (const minutes of [1, 24, 193, 196, 480, 4320, 30 * 1440]) {
    const cells = slotTimes(0, minutes * MINUTE);
    assert.ok(cells.length >= 1 && cells.length <= 8, `${minutes} min`);
    assert.deepEqual([cells[0]!.from, cells.at(-1)!.until], [0, minutes * MINUTE]);
    cells.forEach(({ from, until }, index) => assert.ok(until > from && from === (cells[index - 1]?.until ?? 0)));
  }
});

test("a cell has what to look out for, and says when a part of it is not known", () => {
  const [cell] = slotsOf([moment(0, 1 * MINUTE), moment(1 * MINUTE, 2 * MINUTE, { windKn: 24, gustKn: 31, waveM: 1.6, periodS: 4, windFromBowDeg: -40, windAngleDeg: 40 }), moment(2 * MINUTE, 3 * MINUTE, { gustKn: null })], []);
  assert.deepEqual([cell!.wind, cell!.gust, cell!.wave, cell!.period], [{ value: 24, partly: false }, { value: 31, partly: true }, { value: 1.6, partly: false }, { value: 4, partly: false }]);
  assert.equal(writeFrom(cell!.windFrom, true), "40°P", "from where the strongest wind comes");
  assert.deepEqual(cell!.apparent, { value: null, partly: true }, "not made up without a course");
  const [gap] = slotsOf([moment(0, HOUR, { windKn: null })], []);
  assert.deepEqual([gap!.wind, writeFrom(gap!.windFrom, true)], [{ value: null, partly: true }, null]);
});

test("the same wind and waves against the bow and against north", () => {
  const leg = { from: 0, until: HOUR, headingDeg: 350, courseDeg: 350, stwKn: 6, sogKn: 6, windFromDeg: 80, waveFromDeg: 300 };
  const [cell] = slotsOf([moment(0, HOUR, { waveAngleDeg: 50 })], [leg]);
  assert.deepEqual([cell!.windFrom, cell!.waveFrom].map((from) => [writeFrom(from, true), writeFrom(from, false)]), [["90°S", "080°"], ["50°P", "300°"]]);
  assert.ok(Math.abs(cell!.apparent.value! - Math.hypot(10, 6)) < 1e-9);
  assert.deepEqual([writeFrom(cell!.apparentFrom, true), writeFrom(cell!.apparentFrom, false), writeFrom(cell!.apparentFrom, true, true)], ["59°S", "049°", "59° starboard"]);
});

test("every colour of the scales can be read", () => {
  const light = (colour: string) => colour.match(/\d+/g)!.map((each) => { const part = Number(each) / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; }).reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index]!, 0);
  for (const colour of [...WIND_STOPS.map(([at]) => windColour(at)), ...WAVE_STOPS.map(([at]) => waveColour(at))]) {
    const ratio = inkOn(colour) === "#000" ? (light(colour) + 0.05) / 0.05 : 1.05 / (light(colour) + 0.05);
    assert.ok(ratio >= 4.5, `${colour}: ${ratio.toFixed(1)}`);
  }
});
