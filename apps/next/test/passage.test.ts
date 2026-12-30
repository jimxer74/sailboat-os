import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { assess } from "../src/assess.js";
import type { Current } from "../src/goals.js";
import type { Command, Report } from "../src/link.js";
import { viewPassage } from "../src/passage.js";
import { evidenceOf, report, rewind, startRun, step, type Run } from "../src/run.js";
import { parseScenario, type PassagePlan, type Scenario } from "../src/scenario.js";
import { mount } from "../src/view.js";
import { scenarioText, SUPPLIED, supplied } from "./helpers.js";

const HOUR = 3_600_000;
const scenario = supplied("passage-idea");
/** Local time on the first day. */
const at = (hour: number) => scenario.start + (hour - 5) * HOUR;
const runTo = (hour: number, from: Scenario = scenario): Run => {
  let run = startRun(from);
  while (run.now < at(hour)) run = step(run);
  return run;
};
const see = (hour: number, from?: Scenario, goal: Current | null = null) => viewPassage(evidenceOf(runTo(hour, from)), goal);
const results = (hour: number, from?: Scenario) => see(hour, from)!.rows.map(({ result, reasons }) => [result, ...reasons].join(": "));
const changed = (change: (idea: NonNullable<Scenario["passage"]>) => void): Scenario => {
  const copy = structuredClone(scenario);
  change(copy.passage!);
  return copy;
};
const later = (idea: NonNullable<Scenario["passage"]>, hour: number, plan: Partial<PassagePlan>) => idea.plans.push({ ...structuredClone(idea.plans[0]!), enteredAt: at(hour), ...plan });
const goal = (status: "active" | "paused", id = "goal-1") => ({ id, revision: { status, goal: { objective: "Towards the Ionian" } } }) as unknown as Current;

test("a new forecast changes which start times fit, only once it is received", () => {
  assert.deepEqual(results(7), ["Weather fits", "Weather does not fit: Waves 1.5 m, limit 1", "Weather fits"]);
  assert.equal(see(7)!.status.text, "Weather fits 2 of 3 times");
  assert.equal(see(7)!.compared, null, "there was no forecast before");
  assert.deepEqual(results(7.5), ["Weather no longer fits: Gusts 28 kn, limit 22", "Weather now fits", "Weather no longer known: No forecast Mon 17:00–18:00"]);
  assert.deepEqual(see(7.5)!.status, { text: "Weather fits Mon 12:00", fits: true });
  assert.deepEqual(see(7.5)!.compared, { issuedAt: at(4) });
  assert.deepEqual(see(7.5)!.rows[0]!.parts.map(({ state }) => state), ["fits", "fits", "outside", "fits"]);
});

test("start times that have passed are dropped, and with none left there is nothing to show", () => {
  assert.equal(see(9)!.rows.length, 3);
  assert.deepEqual(see(9.5)!.rows.map(({ departure }) => departure), [at(12), at(15)]);
  assert.equal(see(15)!.rows.length, 1);
  assert.equal(see(15.5), null);
});

test("an expired forecast offers nothing, and an older one never takes its place", () => {
  assert.equal(see(10)!.status.fits, true);
  const old = see(10.5)!;
  assert.deepEqual([old.status, old.vintage, old.compared], [{ text: "Forecast expired", fits: false }, null, null]);
  assert.ok(old.rows.every(({ result, parts }) => result === "Weather not known" && parts.every(({ state }) => state === "unknown")));
  const longer = changed((idea) => (idea.forecasts[0]!.expiresAt = at(20)));
  assert.equal(see(10.5, longer)!.status.text, "Forecast expired");
  assert.equal(see(6, changed((idea) => (idea.forecasts = [])))!.status.text, "No forecast");
});

test("a known restriction stays visible when something else is missing", () => {
  const partly = changed((idea) => idea.forecasts[1]!.intervals.forEach((row) => { if (row.gustKn === 28) row.waveM = null; }));
  assert.equal(results(7.5, partly)[0], "Weather no longer known: Gusts 28 kn, limit 22. Not usable: wave height".replace(". ", ": "));
});

test("a changed route or changed criteria is never reported as a change in the weather", () => {
  const stricter = changed((idea) => later(idea, 8, { criteria: { ...idea.plans[0]!.criteria, revision: "p2", maxGustKn: 15 } }));
  assert.deepEqual(see(7.5, stricter)!.compared, { issuedAt: at(4) });
  assert.deepEqual(see(8, stricter)!.compared, { problem: "Criteria changed" });
  assert.deepEqual(results(8, stricter), ["Weather does not fit: Gusts 28 kn, limit 15", "Weather does not fit: Gusts 18 kn, limit 15", "Weather not known: Gusts 18 kn, limit 15: No forecast Mon 17:00–18:00"]);
  const moved = changed((idea) => later(idea, 8, { routeRevision: "r2" }));
  assert.deepEqual([see(8, moved)!.status, see(8, moved)!.vintage, see(8, moved)!.mismatch], [{ text: "No forecast", fits: false }, null, true]);
});

test("it is shown only while lying still, and only when there is an idea", () => {
  const run = runTo(8);
  for (const [context, shown] of [["at-anchor", true], ["moored", true], ["departure", false], ["underway", false], ["approach", false], ["unknown", false]] as const)
    assert.equal(viewPassage(evidenceOf(report(run, { kind: "physical-context", value: context })), null) !== null, shown, context);
  assert.equal(viewPassage(evidenceOf(startRun(supplied("settled-anchorage"))), null), null);
});

test("a goal is named only when it is active and the crew linked it", () => {
  const run = runTo(8);
  const named = (from: Run, current: Current | null) => viewPassage(evidenceOf(from), current)!.goal;
  assert.equal(named(run, goal("active")), null, "nothing is read into the words of a goal");
  const linked = report(run, { kind: "passage-goal", value: "goal-1" });
  assert.equal(named(linked, goal("active")), "Towards the Ionian");
  assert.deepEqual([named(linked, goal("paused")), named(linked, null), named(linked, goal("active", "goal-2"))], [null, null, null]);
  assert.equal(named(rewind(linked), goal("active")), null, "not before it was linked");
  assert.deepEqual(viewPassage(evidenceOf(linked), goal("active"))!.rows, viewPassage(evidenceOf(run), null)!.rows);
});

test("a replay gives the same, and the idea changes no advice", () => {
  const run = runTo(8);
  let again = rewind(run);
  assert.equal(viewPassage(evidenceOf(again), null)!.status.text, "Weather fits 2 of 3 times");
  while (again.now < run.now) again = step(again);
  assert.deepEqual(viewPassage(evidenceOf(again), null), viewPassage(evidenceOf(run), null));
  assert.deepEqual(assess(evidenceOf(run)), assess(evidenceOf(runTo(8, { ...scenario, passage: null }))));
});

test("a scenario with a wrong passage is refused, and older ones still run", () => {
  const errors = (change: (passage: any) => void) => {
    const raw = JSON.parse(scenarioText("passage-idea"));
    change(raw.passage);
    const result = parseScenario(JSON.stringify(raw));
    return result.ok ? "" : result.errors.join("\n");
  };
  assert.equal(errors(() => {}), "");
  for (const [change, expected] of [
    [(p: any) => (p.route = []), /passage\.route: is not a known field/],
    [(p: any) => (p.plans[0].departures[1] = p.plans[0].departures[0]), /departures: times must increase/],
    [(p: any) => (p.plans[0].criteria.preferredWindMinKn = 30), /preferredWindMinKn: must not be above/],
    [(p: any) => (p.plans[0].segments[1].id = "Bay"), /segments: must have different ids/],
    [(p: any) => (p.plans[0].segments[0].headingDeg = 360), /must be below 360/],
    [(p: any) => delete p.forecasts[0].intervals[0].gustKn, /gustKn: is missing\. Use null/],
    [(p: any) => (p.forecasts[0].intervals[0].segmentId = "Elsewhere"), /is not a segment of any plan/],
    [(p: any) => (p.forecasts[1].expiresAt = p.forecasts[1].receivedAt), /expiresAt: must be after receivedAt/],
    [(p: any) => p.forecasts.reverse(), /issuedAt: times must increase/],
  ] as const) assert.match(errors(change), expected);
  for (const name of SUPPLIED.slice(0, -2)) assert.equal(supplied(name).passage, null);
});

test("on the page: the times, the change, the details, the link to a goal, and quiet elsewhere", () => {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [scenario, supplied("settled-anchorage"), supplied("passage-reserves")], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const text = (id: string) => get(id).textContent ?? "";
  const press = (id: string) => { const event = document.createEvent("Event"); event.initEvent("click", true, true); get(id).dispatchEvent(event); };
  const line = () => (get("suggestion").hidden ? null : [text("suggestion-text"), text("suggestion-mark"), get("suggestion-toggle").getAttribute("aria-expanded")]);
  const name = "East to Vathy Cove (fictional)";
  assert.deepEqual(line(), [`${name} · weather fits Mon 09:00, 15:00`, "New", "false"]);
  assert.equal(get("passage").hidden, true, "closed until it is opened");
  press("suggestion-toggle");
  assert.deepEqual([line()![1], get("passage").hidden], ["", false]);
  press("suggestion-toggle");
  for (let n = 0; n < 5; n += 1) send({ kind: "step" });
  assert.deepEqual(line(), [`${name} · weather fits Mon 12:00`, "Changed", "false"]);
  press("suggestion-toggle");
  assert.deepEqual(line(), [`${name} · weather fits Mon 12:00`, "", "true"]);
  assert.match(text("passage-rows"), /Mon 09:00–12:00Weather no longer fitsGusts 28 kn, limit 22Mon 12:00–15:00Weather now fitsMon 15:00–18:00Weather no longer knownNo forecast Mon 17:00–18:00/);
  assert.match(text("passage-notes"), /not a plan to go.*not the times between them.*gusts up to 22 kn.*Bay 60 min sailing on 90° at 6 kn.*issued Mon 07:00, received Mon 07:30, valid until Mon 10:30.*since the forecast issued Mon 04:00/);
  assert.equal(get("passage-legs").children.length, 4 + 2 + 3);
  assert.equal(get("passage-toggle").hidden, true, "without a goal there is nothing to manage");

  const message = () => ["headline", "details", "limits", "anchor-status"].map(text).join("|");
  const before = message();
  (get("goal-objective") as HTMLInputElement).value = "";
  const kept = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) }, configurable: true });
  try {
    press("goal-toggle");
    (get("goal-objective") as HTMLInputElement).value = "Towards the Ionian";
    const submit = document.createEvent("Event");
    submit.initEvent("submit", true, true);
    get("goal-panel").dispatchEvent(submit);
    assert.deepEqual([get("passage-toggle").hidden, text("passage-name")], [false, ""]);
    press("passage-toggle");
    press("passage-link");
    assert.deepEqual([text("passage-name"), get("passage-link").getAttribute("aria-pressed")], ["Towards the Ionian", "true"]);
    assert.equal(message(), before);
    press("goal-toggle");
    press("goal-pause");
    assert.deepEqual([text("passage-name"), get("passage-toggle").hidden, get("passage-panel").hidden], ["", true, true]);
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
  press("context-button-underway");
  assert.equal(get("suggestion").hidden, true);
  press("context-button-moored");
  assert.deepEqual([get("suggestion").hidden, get("passage").hidden], [false, false], "still open");
  for (let n = 0; n < 6; n += 1) send({ kind: "step" });
  assert.deepEqual([text("suggestion-text"), get("passage-conditions").hidden, text("passage-rows")], [`${name} · forecast expired`, true, "Mon 12:00–15:00Mon 15:00–18:00"]);
  assert.deepEqual([get("passage-supplies").hidden, document.querySelectorAll(".stock").length], [true, 0], "nothing about tanks without given use");
  press("suggestion-toggle");
  assert.equal(line(), null, "gone once it has been seen");
  send({ kind: "scenario", index: 2 });
  assert.deepEqual(line(), [`${name} · weather fits Tue, Wed · water may be short Wed · fuel may be short`, "New", "false"]);
  assert.match(text("passage-rows"), /Wed 09:00–14:00Weather fitsArrive withWater 8–33 Lbelow reserve at higher useFuel 13–23 Lbelow reserve at higher use$/);
  assert.deepEqual([...document.querySelectorAll<HTMLElement>(".stock")].map(({ dataset }) => dataset.concern), ["false", "true", "false", "true", "true", "true"]);
  assert.match(text("passage-stocks"), /Wed 09:0033 L \(\+3\)8 L \(−22\)23 L \(\+8\)13 L \(−2\)$/);
  assert.match(text("passage-notes"), /battery use are not checked.*105 L now, reserve 30 L\. Use at anchor 30 L a day, higher 40 L a day\. On passage 36 L a day.*Engine on passage 3 h, higher 5 h.*No refill is counted\. Where you could refill has to be looked into/);
  send({ kind: "scenario", index: 1 });
  assert.equal(get("suggestion").hidden, true);
  assert.ok(state);
});
