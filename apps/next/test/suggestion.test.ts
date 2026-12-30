import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceRules } from "../src/assess.js";
import type { Evidence } from "../src/evidence.js";
import { clock } from "../src/format.js";
import { viewPassage } from "../src/passage.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { suggestPassage, type Seen } from "../src/suggestion.js";
import { supplied } from "./helpers.js";

const HOUR = 3_600_000;
const see = (name: string, steps: number, seen: Seen | null, open = false, change: (evidence: Evidence) => void = () => {}) => {
  let run = startRun(supplied(name));
  for (let n = 0; n < steps; n += 1) run = step(run);
  const evidence = structuredClone(evidenceOf(run));
  change(evidence);
  return suggestPassage(viewPassage(evidence, null, resourceRules(evidence).staleAfterMs)!, (time) => clock(time, evidence.utcOffsetMinutes), seen, open);
};
const says = (suggestion: ReturnType<typeof see>) => suggestion && [suggestion.text.replace("East to Vathy Cove (fictional) · ", ""), suggestion.mark];
/** All the weather of the latest forecast comes later. */
const shift = (hours: number) => (evidence: Evidence) => evidence.passage!.forecasts.at(-1)!.intervals.forEach((row) => { row.from += hours * HOUR; row.until += hours * HOUR; });

test("it is new until opened, and changed only when something important did", () => {
  const first = see("passage-idea", 0, null)!;
  assert.deepEqual(says(first), ["best Tue 06:00–13:00", "New"]);
  assert.equal(see("passage-idea", 0, null, true)!.mark, null, "nothing is new while it is open");
  assert.equal(see("passage-idea", 4, first.seen)!.mark, null, "hours that have passed are no change");
  assert.deepEqual(says(see("passage-idea", 0, first.seen, false, shift(1))), ["best Tue 07:00–14:00", null], "an hour later is said and not marked");
  const second = see("passage-idea", 5, first.seen)!;
  assert.deepEqual(says(second), ["best Tue 12:00–17:00", "Changed"]);
  assert.equal(see("passage-idea", 9, second.seen)!.mark, null);
});

test("what is not possible is not suggested, but a crew that had looked is told once", () => {
  assert.equal(see("passage-idea", 11, null), null);
  const seen = see("passage-idea", 5, null)!.seen;
  const expired = see("passage-idea", 11, seen)!;
  assert.deepEqual(says(expired), ["forecast expired", "Changed"]);
  assert.equal(see("passage-idea", 11, expired.seen), null);
  assert.deepEqual(says(see("passage-idea", 11, expired.seen, true)), ["forecast expired", null], "open, it stays until it is closed");
  const windy = (evidence: Evidence) => evidence.passage!.forecasts.at(-1)!.intervals.forEach((row) => { row.gustKn = 40; row.until += 24 * HOUR * (row.windKn === 22 ? 1 : 0); });
  assert.deepEqual(says(see("passage-idea", 5, seen, false, windy)), ["no longer possible", "Changed"]);
});

test("the catch is in the line", () => {
  const start = see("passage-reserves", 0, null)!;
  assert.deepEqual(says(start), ["possible Mon 23:00–Tue 19:00 · fuel may be short", "New"]);
  const less = see("passage-reserves", 0, start.seen, false, (evidence) => { evidence.resources.water!.level!.value = 40; });
  assert.deepEqual(says(less), ["possible Mon 23:00–Wed 11:00 · water short · fuel may be short", "Changed"]);
  const unknown = see("passage-reserves", 0, start.seen, false, (evidence) => { evidence.resources.fuel!.report = null; });
  assert.deepEqual(says(unknown), ["weather fits Mon 23:00–Wed 11:00 · fuel on arrival not known", "Changed"]);
  const both = see("passage-reserves", 0, null, false, (evidence) => { evidence.resources.fuel!.report = null; evidence.resources.water!.level!.value = 40; });
  assert.deepEqual(says(both), ["weather possible Mon 23:00–Wed 11:00 · water short · fuel on arrival not known", "New"], "what is known is still said");
  const plenty = see("passage-reserves", 0, null, false, (evidence) => { evidence.resources.water!.level!.value = 200; evidence.resources.fuel!.report!.litres = 100; });
  assert.deepEqual(says(plenty), ["best Mon 23:00–Wed 11:00", "New"]);
});
