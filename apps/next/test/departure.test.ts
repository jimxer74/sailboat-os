import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, resourceRules } from "../src/assess.js";
import { chooseDeparture, viewDeparture } from "../src/departure.js";
import { clock } from "../src/format.js";
import { viewPassage } from "../src/passage.js";
import { evidenceOf, report, rewind, startRun, step, type Run } from "../src/run.js";
import type { Scenario } from "../src/scenario.js";
import { supplied } from "./helpers.js";

const HOUR = 3_600_000;
const scenario = supplied("passage-idea");
const at = (hour: number) => scenario.start + (hour - 5) * HOUR;
const write = (time: number) => clock(time, 180);
const passageOf = (run: Run) => viewPassage(evidenceOf(run), null, resourceRules(evidenceOf(run)).staleAfterMs);
const see = (run: Run) => viewDeparture(evidenceOf(run), passageOf(run));
const to = (run: Run, hour: number): Run => { while (run.now < at(hour)) run = step(run); return run; };
const choose = (run: Run, hour: number): Run => {
  const view = passageOf(run)!;
  const found = view.periods.flatMap(({ hours }) => hours).find(({ departure }) => departure === at(hour))!;
  return report(run, { kind: "departure-choice", value: chooseDeparture(evidenceOf(run), view, found) });
};
const brief = (run: Run) => { const { choice, status, reasons, canKeep } = see(run); return [choice && write(choice.departure), status, reasons, canKeep]; };
const changed = (change: (idea: NonNullable<Scenario["passage"]>) => void): Scenario => {
  const copy = structuredClone(scenario);
  change(copy.passage!);
  return copy;
};
// Tuesday 06:00 is the best start on the first forecast. The next one closes it and moves the best to 12:00.
const TUE = 24;

test("only a time that is possible can be chosen, and nothing is chosen by itself", () => {
  const run = startRun(scenario);
  assert.deepEqual(brief(run), [null, "none", [], false]);
  assert.deepEqual(brief(choose(run, 12)), [null, "none", [], false], "today is over a limit");
  assert.deepEqual(brief(choose(run, 2 * TUE + 20)), [null, "none", [], false], "not known");
  assert.deepEqual(brief(choose(run, TUE + 6)), ["Tue 06:00", "tentative", [], false]);
});

test("a new forecast asks for a review and never moves the choice to the new best time", () => {
  const run = to(choose(startRun(scenario), TUE + 6), 7.5);
  assert.equal(write(passageOf(run)!.best!.best.departure), "Tue 12:00");
  assert.deepEqual(brief(run), ["Tue 06:00", "review", ["New forecast since you chose", "Not possible any more", "Gusts 27 kn, limit 22", "Waves 1.1 m, limit 1"], false]);
  assert.deepEqual([see(run).earlier, see(run).later].map((hour) => hour && write(hour.departure)), ["Tue 03:00", "Tue 12:00"]);
});

test("a time that is still possible after a new forecast can be kept, which starts from that forecast", () => {
  const run = to(choose(startRun(scenario), TUE + 13), 7.5);
  assert.deepEqual([brief(run)[1], brief(run)[3]], ["review", true]);
  assert.deepEqual(brief(choose(run, TUE + 13)), ["Tue 13:00", "tentative", [], false]);
});

test("an expired forecast, a passed time and a changed plan ask for a review", () => {
  assert.deepEqual(brief(to(choose(startRun(scenario), TUE + 6), 10.5)), ["Tue 06:00", "unknown", ["Forecast expired"], false]);
  const reserves = supplied("passage-reserves");
  let run = startRun(reserves);
  run = report(run, { kind: "departure-choice", value: chooseDeparture(evidenceOf(run), passageOf(run)!, passageOf(run)!.best!.best) });
  while (run.now <= see(run).choice!.departure) run = step(run);
  assert.deepEqual(brief(run), ["Mon 23:00", "review", ["This time has passed"], false]);

  const plans = (plan: object) => changed((idea) => idea.plans.push({ ...structuredClone(idea.plans[0]!), enteredAt: at(6), ...plan }));
  const first = scenario.passage!.plans[0]!;
  for (const [plan, said] of [
    [{ routeRevision: "another-route" }, "The route has changed"],
    [{ assumptionsRevision: "another-speed" }, "What is assumed about speed or engine has changed"],
    [{ criteria: { ...first.criteria, revision: "other-limits" } }, "Your limits have changed"],
  ] as const) {
    const after = see(to(choose(startRun(plans(plan)), TUE + 6), 6));
    assert.notEqual(after.status, "tentative", said);
    assert.ok(after.reasons.includes(said), said);
  }
});

test("what is left to settle comes from the water and fuel on arrival", () => {
  assert.deepEqual(see(choose(startRun(scenario), TUE + 6)).toSettle, ["Water and fuel for the passage"]);
  const run = startRun(supplied("passage-reserves"));
  const chosen = report(run, { kind: "departure-choice", value: chooseDeparture(evidenceOf(run), passageOf(run)!, passageOf(run)!.best!.best) });
  assert.deepEqual(see(chosen).toSettle, ["Fuel: where to refill, or how to use less"]);
});

test("a replay shows the choice only from when it was made, and it changes no advice", () => {
  const before = to(startRun(scenario), 6);
  const run = choose(before, TUE + 6);
  const back = rewind(run);
  assert.equal(see(back).choice, null);
  assert.deepEqual(see(to(back, 6)), see(run));
  assert.deepEqual(assess(evidenceOf(run)), assess(evidenceOf(before)));
  const { passage: _, ...rest } = evidenceOf(run);
  const { passage: __, ...same } = evidenceOf(before);
  assert.deepEqual(rest, same, "position, plan, context and anchor alarm stay");
});
