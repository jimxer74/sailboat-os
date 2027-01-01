import assert from "node:assert/strict";
import { test } from "node:test";
import type { Trace } from "../src/distribution.js";
import { projectRoutes } from "../src/passage-planning/projection.js";
import { choiceOf, lookAtRoute } from "../src/routes.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { describeSea, seaExposure, writeSea, type SeaFilter } from "../src/sea-exposure.js";
import { supplied } from "./helpers.js";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const HEAD: SeaFilter = { atLeastM: 1, periodBelowS: 5, sides: ["Head"] };
type Sea = { waveM: number | null; periodS: number | null; waveAngleDeg: number | null };
const ROUGH: Sea = { waveM: 1.5, periodS: 4, waveAngleDeg: 10 }, SWELL: Sea = { waveM: 3, periodS: 12, waveAngleDeg: 175 };
/** Hours one after the other. Null is an hour that nobody worked out. */
function way(seas: readonly (Sea | null)[]): Pick<Trace, "departure" | "arrival" | "encounters"> {
  return { departure: 0, arrival: seas.length * HOUR, encounters: seas.flatMap((sea, index) => (sea ? [{ segmentId: `${index}`, from: index * HOUR, until: (index + 1) * HOUR, windKn: 10, gustKn: 12, windAngleDeg: 60, limits: [], unknown: [], ...sea }] : [])) };
}
const look = (seas: readonly (Sea | null)[], filter = HEAD, arrives = true) => {
  const found = seaExposure(way(seas), filter, arrives)!;
  // Whatever is asked, the parts make the whole.
  assert.equal(found.matchMs + found.otherMs + found.unknownMs, seas.length * HOUR);
  assert.ok(found.parts.every((part, index) => part.from === (found.parts[index - 1]?.until ?? 0)) && found.parts.at(-1)!.until === seas.length * HOUR);
  return found;
};
const hours = ({ matchMs, otherMs, unknownMs, longest, betweenMs, complete }: ReturnType<typeof look>) => [matchMs / HOUR, otherMs / HOUR, unknownMs / HOUR, longest && [longest.from / HOUR, longest.until / HOUR], betweenMs / HOUR, complete];

test("the same time in a sea is told apart when it is at one stretch and when it is not", () => {
  assert.deepEqual(hours(look([SWELL, ROUGH, ROUGH, SWELL])), [2, 2, 0, [1, 3], 0, true]);
  assert.deepEqual(hours(look([ROUGH, SWELL, SWELL, ROUGH])), [2, 2, 0, [0, 1], 2, true], "the first of two that are as long");
  // Other figures of the same kind of sea do not break it.
  assert.deepEqual(hours(look([ROUGH, { waveM: 2, periodS: 3, waveAngleDeg: 40 }])), [2, 0, 0, [0, 2], 0, true]);
});

test("all of the description has to be true at once, with the edges that Compare has", () => {
  const kind = (sea: Partial<Sea>, filter = HEAD) => look([{ ...ROUGH, ...sea }], filter).parts[0]!.kind;
  assert.deepEqual([kind({}), kind({ waveM: 1 }), kind({ waveM: 0.9 })], ["match", "match", "other"]);
  assert.deepEqual([kind({ periodS: 4.9 }), kind({ periodS: 5 })], ["match", "other"]);
  assert.deepEqual([kind({ waveAngleDeg: 44.9 }), kind({ waveAngleDeg: 45 }), kind({ waveAngleDeg: 45 }, { ...HEAD, sides: ["Head", "Beam"] })], ["match", "other", "match"]);
  assert.equal(kind({ periodS: null }, { ...HEAD, periodBelowS: null }), "match", "a period that is not asked for need not be known");
});

test("what is not known is never counted as easy, and breaks a stretch", () => {
  assert.deepEqual(hours(look([ROUGH, null, ROUGH])), [2, 0, 1, [0, 1], 0, false]);
  for (const missing of [{ waveM: null }, { periodS: null }, { waveAngleDeg: null }]) assert.deepEqual(hours(look([ROUGH, { ...ROUGH, ...missing }, ROUGH])), [2, 0, 1, [0, 1], 0, false]);
  assert.equal(look([{ waveM: 0.2, periodS: null, waveAngleDeg: null }]).parts[0]!.kind, "other", "too low is enough to know");
  assert.deepEqual(hours(look([null, ROUGH, null])), [1, 0, 2, [1, 2], 0, false], "before the first and after the last as well");
  assert.deepEqual(hours(look([ROUGH, ROUGH], HEAD, false)), [2, 0, 0, [0, 2], 0, false], "without an arrival there may be more");
  assert.deepEqual(hours(look([null])), [0, 0, 1, null, 0, false]);
});

test("the words never turn what is not known into none of it", () => {
  const say = (seas: readonly (Sea | null)[], arrives = true) => { const { text, note } = writeSea(look(seas, HEAD, arrives)); return [text, note]; };
  assert.deepEqual(say([SWELL]), ["None", ""]);
  assert.deepEqual(say([SWELL, null]), ["None known", "1 h not known"]);
  assert.deepEqual(say([ROUGH, null, ROUGH]), ["2 h or more", "longest 1 h, in 2 stretches · 1 h not known"]);
  assert.deepEqual(say([ROUGH], false), ["1 h or more", "in one stretch · arrival not known"]);
  assert.deepEqual(describeSea({ atLeastM: 0.5, periodBelowS: null, sides: ["Head", "Beam"] }), { title: "Head or beam sea", note: "0.5 m or more" });
});

test("flat water is known, and comes from nowhere", () => {
  const flat: Sea = { waveM: 0, periodS: null, waveAngleDeg: null };
  const every: SeaFilter = { atLeastM: 0, periodBelowS: null, sides: ["Head", "Beam", "Quartering", "Following"] };
  assert.deepEqual(hours(look([flat, ROUGH], every)), [1, 1, 0, [1, 2], 0, true]);
});

test("nothing is said with an empty or impossible description, or with two stretches at once", () => {
  for (const wrong of [{ sides: [] }, { atLeastM: NaN }, { atLeastM: -1 }, { periodBelowS: 0 }, { periodBelowS: NaN }]) assert.equal(seaExposure(way([ROUGH]), { ...HEAD, ...wrong }, true), null);
  const { encounters, ...times } = way([ROUGH, ROUGH]);
  assert.equal(seaExposure({ ...times, encounters: [encounters[0]!, encounters[0]!] }, HEAD, true), null);
  assert.equal(seaExposure({ departure: 0, arrival: HOUR / 2, encounters: [encounters[0]!] }, HEAD, true), null);
});

test("on the routes of the wave example the short way is all head sea and the long way has none of it", () => {
  const run = step(step(startRun(supplied("wave-contrast"))));
  const routes = projectRoutes(evidenceOf(run), { endsAt: run.scenario.end, staleAfterMs: 10 * MINUTE, waterSoonMs: HOUR })!;
  const before = structuredClone(routes);
  const [short, long] = routes.samples.map((sample) => seaExposure(lookAtRoute(routes, choiceOf(routes, sample), String).trace!, HEAD, sample.estimate !== null)!);
  assert.deepEqual([short!.matchMs, short!.otherMs, short!.complete], [HOUR, 0, true]);
  assert.deepEqual([long!.matchMs, long!.otherMs, long!.longest], [0, 2 * HOUR, null]);
  assert.deepEqual(routes, before, "it only reads");
});
