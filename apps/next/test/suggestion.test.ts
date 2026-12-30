import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceRules } from "../src/assess.js";
import type { Evidence } from "../src/evidence.js";
import { clock } from "../src/format.js";
import { viewPassage } from "../src/passage.js";
import { viewReserves } from "../src/passage-reserves.js";
import { evidenceOf, startRun, step } from "../src/run.js";
import { suggestPassage, type Seen } from "../src/suggestion.js";
import { supplied } from "./helpers.js";

const see = (name: string, steps: number, seen: Seen | null, open = false, change: (evidence: Evidence) => void = () => {}) => {
  let run = startRun(supplied(name));
  for (let n = 0; n < steps; n += 1) run = step(run);
  const evidence = structuredClone(evidenceOf(run));
  change(evidence);
  const view = viewPassage(evidence, null)!;
  const reserves = new Map(view.rows.map((row) => [row, viewReserves(evidence, view.plan, row.departure, row.arrival, resourceRules(evidence).staleAfterMs)]));
  return suggestPassage(view, reserves, (time) => clock(time, evidence.utcOffsetMinutes), seen, open);
};
const says = (suggestion: ReturnType<typeof see>) => suggestion && [suggestion.text.replace("East to Vathy Cove (fictional) · ", ""), suggestion.mark];

test("it is new until opened, and changed only when something important did", () => {
  const first = see("passage-idea", 0, null)!;
  assert.deepEqual(says(first), ["weather fits Mon 09:00, 15:00", "New"]);
  assert.equal(see("passage-idea", 0, null, true)!.mark, null, "nothing is new while it is open");
  assert.equal(see("passage-idea", 4, first.seen)!.mark, null);
  const second = see("passage-idea", 5, first.seen)!;
  assert.deepEqual(says(second), ["weather fits Mon 12:00", "Changed"]);
  assert.equal(see("passage-idea", 9, second.seen)!.mark, null, "09:00 has passed, which is no change");
});

test("what does not fit is not suggested, but a crew that had looked is told once", () => {
  assert.equal(see("passage-idea", 11, null), null);
  const seen = see("passage-idea", 5, null)!.seen;
  const expired = see("passage-idea", 11, seen)!;
  assert.deepEqual(says(expired), ["forecast expired", "Changed"]);
  assert.equal(see("passage-idea", 11, expired.seen), null);
  assert.deepEqual(says(see("passage-idea", 11, expired.seen, true)), ["forecast expired", null], "open, it stays until it is closed");
  const windy = (evidence: Evidence) => evidence.passage!.forecasts.at(-1)!.intervals.forEach((row) => { row.from -= 3_600_000 * 24; row.until += 3_600_000 * 24; row.gustKn = 40; }) ;
  const calmer = (evidence: Evidence) => { windy(evidence); const latest = evidence.passage!.forecasts.at(-1)!; latest.intervals = latest.intervals.filter((row, index, all) => all.findIndex(({ segmentId }) => segmentId === row.segmentId) === index); };
  assert.deepEqual(says(see("passage-idea", 5, seen, false, calmer)), ["weather no longer fits", "Changed"]);
});

test("the catch is in the line, and for which start times", () => {
  const start = see("passage-reserves", 0, null)!;
  assert.deepEqual(says(start), ["weather fits Tue, Wed · water may be short Wed · fuel may be short", "New"]);
  const less = see("passage-reserves", 0, start.seen, false, (evidence) => { evidence.resources.water!.level!.value = 80; });
  assert.deepEqual(says(less), ["weather fits Tue, Wed · water short Wed · fuel may be short", "Changed"]);
  const unknown = see("passage-reserves", 0, start.seen, false, (evidence) => { evidence.resources.fuel!.report = null; });
  assert.deepEqual(says(unknown), ["weather fits Tue, Wed · water may be short Wed · fuel not known", "Changed"]);
  const plenty = see("passage-reserves", 0, null, false, (evidence) => { evidence.resources.water!.level!.value = 200; evidence.resources.fuel!.report!.litres = 100; });
  assert.deepEqual(says(plenty), ["weather fits Tue, Wed", "New"]);
});
