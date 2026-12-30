import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { assess, resourceRules } from "../src/assess.js";
import type { Current } from "../src/goals.js";
import type { Command, Report } from "../src/link.js";
import { clock } from "../src/format.js";
import { span, viewPassage as judge, writeOver, type PassageHour } from "../src/passage.js";
import type { Evidence } from "../src/evidence.js";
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
const viewPassage = (evidence: Evidence, goal: Current | null) => judge(evidence, goal, resourceRules(evidence).staleAfterMs);
const see = (hour: number, from?: Scenario, goal: Current | null = null) => viewPassage(evidenceOf(runTo(hour, from)), goal)!;
const windows = (view: ReturnType<typeof see>) => view.windows.map(({ from, until, level, catches }) => [`${level} ${span(from, until, (time) => clock(time, 180))}`, ...catches.map(({ short }) => short)].join(": "));
/** One letter for each hour of a day: good, catch, none or unknown. */
const day = (view: ReturnType<typeof see>, index: number, write = (hour: PassageHour) => hour.level[0]!) => view.days[index]!.hours.map(write).join("");
const changed = (change: (idea: NonNullable<Scenario["passage"]>) => void): Scenario => {
  const copy = structuredClone(scenario);
  change(copy.passage!);
  return copy;
};
const later = (idea: NonNullable<Scenario["passage"]>, hour: number, plan: Partial<PassagePlan>) => idea.plans.push({ ...structuredClone(idea.plans[0]!), enteredAt: at(hour), ...plan });
const goal = (status: "active" | "paused", id = "goal-1") => ({ id, revision: { status, goal: { objective: "Towards the Ionian" } } }) as unknown as Current;
/** The same weather all the time, on both legs. */
const steady = (weather: Partial<NonNullable<Scenario["passage"]>["forecasts"][number]["intervals"][number]>, first = weather) => see(6, changed((idea) => {
  const [forecast] = idea.forecasts;
  forecast!.intervals = ["Bay", "Coast"].map((segmentId) => ({ ...forecast!.intervals[0]!, segmentId, from: at(0), until: at(96), windKn: 14, gustKn: 18, waveM: 0.6, periodS: 7, ...(segmentId === "Bay" ? first : weather) }));
}));
const first = (view: ReturnType<typeof see>) => { const { level, catches, over } = view.days[0]!.hours[0]!; return [level, ...catches.map(({ short, detail }) => `${short}: ${detail}`), ...over.map(({ text }) => text)]; };

test("every full hour of three days is judged, for the whole passage of three hours", () => {
  const view = see(5);
  // Tuesday: light until 06:00, good until 16:00, gusts of 21 until 21:00, then too much until 09:00 on Wednesday. Known until 18:00.
  assert.equal(day(view, 0), "n".repeat(19));
  assert.equal(day(view, 1), "c".repeat(6) + "g".repeat(8) + "c".repeat(5) + "n".repeat(5));
  assert.equal(day(view, 2), "n".repeat(9) + "g".repeat(7) + "u".repeat(8));
  assert.deepEqual(windows(view), ["catch Tue 00:00–05:00: light wind", "good Tue 06:00–13:00", "catch Tue 14:00–18:00: gusts close to your limit", "good Wed 09:00–15:00"]);
  assert.deepEqual([view.best, view.problem, view.compared], [view.windows[1], null, null]);
  assert.deepEqual([view.best!.best.departure, view.best!.best.arrival], [at(30), at(33)], "the earliest when all are as good");
  assert.deepEqual(writeOver(view.days[0]!.hours), ["Gusts 28 kn, limit 22", "Waves 1.2 m, limit 1"]);
  assert.deepEqual(see(6.5).days[0]!.hours[0]!.departure, at(7), "hours that have passed are left out");
});

test("a new forecast moves the window, only once it is received", () => {
  assert.deepEqual(windows(see(7)), windows(see(5)));
  const view = see(7.5);
  assert.deepEqual(windows(view), ["catch Tue 00:00–03:00: light wind", "good Tue 12:00–17:00", "catch Tue 18:00–20:00: gusts close to your limit"]);
  assert.equal(day(view, 2), "n".repeat(20) + "u".repeat(4));
  assert.deepEqual(view.compared, { issuedAt: at(4) });
  const change = (hour: PassageHour) => hour.change?.[0] ?? ".";
  assert.equal(day(view, 1, change), "....cccccccc.......oo...");
  assert.equal(day(view, 2, change), ".........ccccccc........", "what was not known then is no change");
});

test("limits end a window, preferences and coming close are a catch", () => {
  assert.deepEqual(first(steady({})), ["good"]);
  assert.deepEqual(first(steady({ gustKn: 22.1 })), ["none", "Gusts 22.1 kn, limit 22"]);
  assert.deepEqual(first(steady({ gustKn: 22 })), ["catch", "gusts close to your limit: Gusts 22 kn, limit 22"]);
  assert.deepEqual(first(steady({ waveM: 0.9 })), ["catch", "waves close to your limit: Waves 0.9 m, limit 1"], "exactly a tenth is close");
  assert.deepEqual(first(steady({ waveM: 0.89 })), ["good"]);
  assert.deepEqual(first(steady({ periodS: 5.5 })), ["catch", "wave spacing close to your limit: Waves 5.5 s apart, limit 5"]);
  assert.deepEqual(first(steady({ periodS: 4 })), ["none", "Waves 4 s apart, limit 5"]);
  assert.deepEqual(first(steady({ windKn: 19, gustKn: 19 })), ["catch", "more wind than preferred: Wind 14–19 kn, preferred 9–18"].map((text) => text.replace("14–", "")));
  assert.deepEqual(first(steady({ windKn: 5, gustKn: 7 }, {})), ["catch", "light wind: Wind 5–14 kn, preferred 9–18"], "one leg is enough");
  assert.deepEqual(first(steady({ windFromDeg: 90 })), ["catch", "wind from another angle than preferred: Wind not 80–140° off the bow"]);
});

test("what is missing is never possible, and a limit known to be broken still counts", () => {
  assert.deepEqual(first(steady({ waveM: null })), ["unknown"]);
  assert.deepEqual(first(steady({ waveM: null, gustKn: 28 })), ["none", "Gusts 28 kn, limit 22"]);
  assert.deepEqual(first(steady({ waveM: null, windKn: 5, gustKn: 7 })), ["unknown"], "missing a preference settles nothing");
  assert.equal(steady({ gustKn: null }).problem, "Not known");
  assert.equal(steady({ gustKn: 30 }).problem, "Not possible");
});

test("an expired forecast offers nothing, and an older one never takes its place", () => {
  assert.equal(see(10).problem, null);
  const old = see(10.5);
  assert.deepEqual([old.problem, old.best, old.windows, old.vintage, old.compared], ["Forecast expired", null, [], null, null]);
  assert.ok(old.days.every(({ hours }) => hours.every(({ level }) => level === "unknown")));
  assert.equal(see(10.5, changed((idea) => (idea.forecasts[0]!.expiresAt = at(20)))).problem, "Forecast expired");
  const none = see(6, changed((idea) => (idea.forecasts = [])));
  assert.deepEqual([none.problem, none.windows, none.days.length], ["No forecast", [], 3]);
});

test("a changed route or changed criteria is never reported as a change in the weather", () => {
  const stricter = changed((idea) => later(idea, 8, { criteria: { ...idea.plans[0]!.criteria, revision: "p2", maxGustKn: 15 } }));
  assert.deepEqual(see(7.5, stricter).compared, { issuedAt: at(4) });
  assert.deepEqual(see(8, stricter).compared, { problem: "Criteria changed" });
  assert.deepEqual(windows(see(8, stricter)), ["catch Tue 00:00–03:00: light wind"]);
  assert.ok(see(8, stricter).days.every(({ hours }) => hours.every(({ change }) => change === null)));
  const moved = see(8, changed((idea) => later(idea, 8, { routeRevision: "r2" })));
  assert.deepEqual([moved.problem, moved.vintage, moved.mismatch], ["No forecast", null, true]);
});

test("a window that may leave a tank short is a catch, and is told apart from one that does not", () => {
  const view = viewPassage(evidenceOf(startRun(supplied("passage-reserves"))), null)!;
  // At higher use 105 L lasts 75 L at 40 a day, less 10 L on the way: 39 h of waiting, until Tuesday 20:00.
  assert.deepEqual(windows(view), ["catch Mon 23:00–Tue 19:00: fuel may be short", "catch Tue 20:00–Wed 11:00: water may be short: fuel may be short"]);
  assert.deepEqual(view.days.map((found) => found.windows.length), [1, 2, 1], "a window over midnight belongs to both days");
  const evidence = structuredClone(evidenceOf(startRun(supplied("passage-reserves"))));
  evidence.resources.fuel!.report!.litres = 100;
  assert.equal(viewPassage(evidence, null)!.best!.level, "good");
  evidence.resources.fuel!.report = null;
  assert.deepEqual(viewPassage(evidence, null)!.best!.catches.map(({ short }) => short), ["fuel not known"]);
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
  assert.deepEqual(viewPassage(evidenceOf(linked), goal("active"))!.windows, viewPassage(evidenceOf(run), null)!.windows);
});

test("a replay gives the same, and the idea changes no advice", () => {
  const run = runTo(8);
  let again = rewind(run);
  assert.deepEqual(windows(viewPassage(evidenceOf(again), null)!), windows(see(5)));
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
  assert.equal(errors((p) => (p.plans[0].departures = ["2027-06-14T06:00Z", "2027-06-14T09:00Z"])), "", "older files list start times");
  for (const [change, expected] of [
    [(p: any) => (p.route = []), /passage\.route: is not a known field/],
    [(p: any) => (p.plans[0].departures = ["2027-06-14T06:00Z", "2027-06-14T06:00Z"]), /departures: times must increase/],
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
  const steps = (count: number) => { for (let n = 0; n < count; n += 1) send({ kind: "step" }); };
  const rows = () => [...get("passage-days").children] as HTMLElement[];
  const choose = (index: number) => { const event = document.createEvent("Event"); event.initEvent("click", true, true); rows()[index]!.dispatchEvent(event); };
  assert.deepEqual(line(), [`${name} · best Tue 06:00–13:00`, "New", "false"]);
  assert.equal(get("passage").hidden, true, "closed until it is opened");
  press("suggestion-toggle");
  assert.deepEqual([line()![1], get("passage").hidden], ["", false]);
  assert.deepEqual(rows().map((row) => [row.textContent, row.getAttribute("aria-pressed")]), [["TodayNot possible", "false"], ["TuePossible 00:00–18:00", "true"], ["WedPossible 09:00–15:00", "false"]]);
  assert.equal(text("passage-windows"), "Leave 00:00–05:00Best 00:00, arrive 03:00Wind 5 kn, preferred 9–18Up to5 (7) knWaves 0.3 mLeave 06:00–13:00Best 06:00, arrive 09:00Up to14 (18) knWaves 0.6 mLeave 14:00–18:00Best 14:00, arrive 17:00Gusts 21 kn, limit 22Up to17 (21) knWaves 0.8 m");
  choose(0);
  assert.deepEqual([rows()[0]!.getAttribute("aria-pressed"), text("passage-windows"), text("passage-rest")], ["true", "", "Not possible: Gusts 28 kn, limit 22. Waves 1.2 m, limit 1"]);
  choose(2);
  assert.match(text("passage-rest"), /^Other times: Gusts 30 kn, limit 22\. Waves 1\.4 m, limit 1Not known: 16:00–23:00$/);
  press("suggestion-toggle");
  steps(5);
  assert.deepEqual(line(), [`${name} · best Tue 12:00–17:00`, "Changed", "false"]);
  press("suggestion-toggle");
  assert.equal(rows()[2]!.getAttribute("aria-pressed"), "true", "the chosen day stays");
  assert.match(text("passage-rest"), /No longer possible 09:00–15:00$/);
  choose(1);
  assert.match(text("passage-rest"), /No longer possible 04:00–11:00\. Now possible 19:00–20:00$/);
  assert.match(text("passage-notes"), /not a plan to go.*daylight are not checked, so green does not mean safe.*every full hour.*gusts up to 22 kn.*Bay 60 min sailing on 90° at 6 kn.*issued Mon 07:00, received Mon 07:30, valid until Mon 10:30.*since the forecast issued Mon 04:00/);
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
  steps(6);
  assert.deepEqual([text("suggestion-text"), get("passage-conditions").hidden, text("passage-windows"), text("passage-rest"), rows()[1]!.textContent], [`${name} · forecast expired`, true, "", "Forecast expired", "TueNot known"]);
  press("suggestion-toggle");
  assert.equal(line(), null, "gone once it has been seen");
  send({ kind: "scenario", index: 2 });
  assert.deepEqual(line(), [`${name} · possible Mon 23:00–Tue 19:00 · fuel may be short`, "New", "false"]);
  press("suggestion-toggle");
  choose(2);
  // 05:00 on Monday to 20:00 on Tuesday is 39 h: 105 − 48.75 − 7.5 and 105 − 65 − 10 litres.
  assert.match(text("passage-windows"), /^Leave Tue 20:00–Wed 11:00Best Tue 20:00, arrive Wed 01:00Up to14 \(18\) knWaves 0\.6 mWater 30–49 Lat reserve at higher useFuel 13–23 Lbelow reserve at higher use$/);
  assert.match(text("passage-stocks"), /Tue 20:0049 L \(\+19\)30 L \(0\)23 L \(\+8\)13 L \(−2\)$/);
  assert.match(text("passage-notes"), /battery use and daylight are not checked.*105 L now, reserve 30 L\. Use at anchor 30 L a day, higher 40 L a day\. On passage 36 L a day.*Engine on passage 3 h, higher 5 h.*No refill is counted\. Where you could refill has to be looked into/);
  send({ kind: "scenario", index: 1 });
  assert.equal(get("suggestion").hidden, true);
  assert.ok(state);
});
