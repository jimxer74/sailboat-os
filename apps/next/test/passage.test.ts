import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { assess, resourceRules } from "../src/assess.js";
import type { Current } from "../src/goals.js";
import type { Command, Report } from "../src/link.js";
import { clock } from "../src/format.js";
import { mostlyMotoring, span, splitHours, summary, viewPassage as judge, writeOver, type PassageHour } from "../src/passage.js";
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
const write = (time: number) => clock(time, 180);
/** Each window, and in it the best hours and what they come to. */
const windows = (view: ReturnType<typeof see>) => view.windows.map(({ from, until, core, best }) => `${span(from, until, write)}, best ${span(core.from, core.until, write)} ${summary(best)}`);
const hoursOf = (view: ReturnType<typeof see>) => view.periods.flatMap(({ hours }) => hours);
/** One letter for each hour of a day: good, catch, none or unknown. */
const day = (view: ReturnType<typeof see>, index: number, letter = (hour: PassageHour) => hour.level[0]!) => hoursOf(view).filter(({ departure }) => departure >= view.days[index]! && departure < view.days[index + 1]!).map(letter).join("");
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
const first = (view: ReturnType<typeof see>) => { const { level, catches, missing, over } = hoursOf(view)[0]!; return [level, ...missing, ...catches.map(({ short, detail }) => `${short}: ${detail}`), ...over.map(({ text }) => text)]; };

test("every full hour of three days is judged, for the whole passage of three hours", () => {
  const view = see(5);
  // Tuesday: light until 06:00, which is no limit, good until 16:00, gusts of 21 until 21:00, then too much until 09:00 on Wednesday. Known until 18:00.
  assert.equal(day(view, 0), "n".repeat(19));
  assert.equal(day(view, 1), "g".repeat(14) + "c".repeat(5) + "n".repeat(5));
  assert.equal(day(view, 2), "n".repeat(9) + "g".repeat(7) + "u".repeat(8));
  assert.deepEqual(windows(view), ["Tue 00:00–18:00, best Tue 05:00–13:00 good", "Wed 09:00–15:00, best Wed 09:00–15:00 good"]);
  assert.deepEqual([view.best, view.problem, view.compared], [view.windows[0], null, null]);
  assert.deepEqual(view.periods.map(({ kind }) => kind), ["none", "window", "none", "window", "unknown"], "one unbroken time is one window");
  assert.deepEqual([view.best!.best.departure, view.best!.best.arrival], [at(30), at(33)], "the least motoring, and the earliest of those");
  assert.deepEqual(writeOver(view.periods[0]!.hours), ["Gusts 28 kn, limit 22", "Waves 1.2 m, limit 1"]);
  assert.deepEqual(see(6.5).periods[0]!.from, at(7), "hours that have passed are left out");
});

test("a new forecast moves the window, only once it is received", () => {
  assert.deepEqual(windows(see(7)), windows(see(5)));
  const view = see(7.5);
  assert.deepEqual(windows(view), ["Tue 00:00–03:00, best Tue 00:00–03:00 good, mostly motoring", "Tue 12:00–20:00, best Tue 12:00–17:00 good"]);
  assert.equal(day(view, 2), "n".repeat(20) + "u".repeat(4));
  assert.deepEqual(view.compared, { issuedAt: at(4) });
  const change = (hour: PassageHour) => hour.change?.[0] ?? ".";
  assert.equal(day(view, 1, change), "....cccccccc.......oo...");
  assert.equal(day(view, 2, change), ".........ccccccc........", "what was not known then is no change");
});

test("the colour is only about the limits", () => {
  assert.deepEqual(first(steady({})), ["good"]);
  assert.deepEqual(first(steady({ gustKn: 22.1 })), ["none", "Gusts 22.1 kn, limit 22"]);
  assert.deepEqual(first(steady({ gustKn: 22 })), ["catch", "gusts close to your limit: Gusts 22 kn, limit 22"]);
  assert.deepEqual(first(steady({ waveM: 0.9 })), ["catch", "waves close to your limit: Waves 0.9 m, limit 1"], "exactly a tenth is close");
  assert.deepEqual(first(steady({ waveM: 0.89 })), ["good"]);
  assert.deepEqual(first(steady({ periodS: 5.5 })), ["catch", "wave spacing close to your limit: Waves 5.5 s apart, limit 5"]);
  assert.deepEqual(first(steady({ periodS: 4 })), ["none", "Waves 4 s apart, limit 5"]);
  for (const weather of [{ windKn: 19, gustKn: 19 }, { windKn: 5, gustKn: 7 }, { windFromDeg: 90 }]) assert.deepEqual(first(steady(weather)), ["good"], "the wind that is preferred is no limit");
});

test("motoring is estimated from the wind on each leg, and less of it comes first", () => {
  const motoring = (view: ReturnType<typeof see>) => { const [hour] = hoursOf(view); return [hour!.motoringMs / HOUR, mostlyMotoring(hour!)]; };
  assert.deepEqual(motoring(steady({})), [0, false]);
  assert.deepEqual(motoring(steady({ windKn: 8.9 })), [3, true]);
  assert.deepEqual(motoring(steady({ windKn: 9 })), [0, false]);
  assert.deepEqual(motoring(steady({}, { windKn: 5 })), [1, false], "one hour in the bay");
  assert.deepEqual(motoring(steady({ windFromDeg: 90 })), [3, true], "wind on the bow");
  assert.deepEqual(motoring(steady({ windFromDeg: 260 })), [0, false], "wind from behind is for sailing");
  const engine = see(5, changed((idea) => (idea.plans[0]!.segments[1]!.propulsion = "motor")));
  assert.deepEqual([engine.best!.best.motoringMs / HOUR, mostlyMotoring(engine.best!.best)], [2, true], "a leg planned under engine");
  // Light until 06:00 on Tuesday, so 3, 3, 3, 3, 2, 1 and then no hours of motoring.
  const [tuesday] = see(5).windows;
  assert.deepEqual(tuesday!.hours.slice(0, 7).map(({ motoringMs }) => motoringMs / HOUR), [3, 3, 3, 3, 2, 1, 0]);
  assert.deepEqual(splitHours(tuesday!.hours).map(({ from, until, best }) => [span(from, until, write), write(best.departure)]), [["Tue 00:00–04:00", "Tue 04:00"], ["Tue 05:00–13:00", "Tue 06:00"], ["Tue 14:00–18:00", "Tue 14:00"]]);
});

test("what is missing is never possible, and a limit known to be broken still counts", () => {
  assert.deepEqual(first(steady({ waveM: null })), ["unknown", "Not usable: wave height"]);
  assert.deepEqual(first(steady({ waveM: null, gustKn: 28 })), ["none", "Gusts 28 kn, limit 22"]);
  assert.deepEqual(first(steady({ waveM: null, windKn: 5, gustKn: 7 })), ["unknown", "Not usable: wave height"], "missing a preference settles nothing");
  assert.equal(steady({ gustKn: null }).problem, "Not known");
  assert.equal(steady({ gustKn: 30 }).problem, "Not possible");
});

test("an expired forecast offers nothing, and an older one never takes its place", () => {
  assert.equal(see(10).problem, null);
  const old = see(10.5);
  assert.deepEqual([old.problem, old.best, old.windows, old.vintage, old.compared], ["Forecast expired", null, [], null, null]);
  assert.deepEqual(old.periods.map(({ kind }) => kind), ["unknown"]);
  assert.equal(see(10.5, changed((idea) => (idea.forecasts[0]!.expiresAt = at(20)))).problem, "Forecast expired");
  const none = see(6, changed((idea) => (idea.forecasts = [])));
  assert.deepEqual([none.problem, none.windows, none.periods, none.days.length], ["No forecast", [], [], 4]);
});

test("a changed route or changed criteria is never reported as a change in the weather", () => {
  const stricter = changed((idea) => later(idea, 8, { criteria: { ...idea.plans[0]!.criteria, revision: "p2", maxGustKn: 15 } }));
  assert.deepEqual(see(7.5, stricter).compared, { issuedAt: at(4) });
  assert.deepEqual(see(8, stricter).compared, { problem: "Criteria changed" });
  assert.deepEqual(windows(see(8, stricter)), ["Tue 00:00–03:00, best Tue 00:00–03:00 good, mostly motoring"]);
  assert.ok(hoursOf(see(8, stricter)).every(({ change }) => change === null));
  const moved = see(8, changed((idea) => later(idea, 8, { routeRevision: "r2" })));
  assert.deepEqual([moved.problem, moved.vintage, moved.mismatch], ["No forecast", null, true]);
});

test("a tank that may be short is a catch, and one that is not known leaves it all not known", () => {
  const view = viewPassage(evidenceOf(startRun(supplied("passage-reserves"))), null)!;
  // At higher use 105 L lasts 75 L at 40 a day, less 10 L on the way: 39 h of waiting, until Tuesday 20:00.
  assert.deepEqual(windows(view), ["Mon 23:00–Wed 11:00, best Mon 23:00–Tue 19:00 catch, fuel may be short"]);
  assert.equal(hoursOf(view).filter((hour) => summary(hour) === "catch, water may be short, fuel may be short").length, 16);
  const evidence = structuredClone(evidenceOf(startRun(supplied("passage-reserves"))));
  evidence.resources.fuel!.report!.litres = 100;
  assert.equal(viewPassage(evidence, null)!.best!.best.level, "good");
  evidence.resources.fuel!.report = null;
  const unsure = viewPassage(evidence, null)!;
  assert.deepEqual([unsure.windows, unsure.problem], [[], "Not known"]);
  assert.ok(unsure.periods.some(({ kind, hours }) => kind === "unknown" && hours[0]!.missing.join() === "Fuel on arrival not known"));
});

test("a longer passage stretches the timeline as far as the forecast, and is known only where that covers all of it", () => {
  const view = viewPassage(evidenceOf(startRun(supplied("passage-long"))), null)!;
  // 72 h under way. Good weather from hour 48 to 132 and from 186 to the end of the forecast at 270, close to the limit until 150.
  const hour = (from: number, until: number) => [scenario.start + (from - 5) * HOUR, scenario.start + (until - 5) * HOUR];
  assert.equal(view.days.length - 1, 12);
  assert.deepEqual(view.periods.map(({ kind, from, until }) => [kind, from, until]), [["none", ...hour(5, 47)], ["window", ...hour(48, 78)], ["none", ...hour(79, 185)], ["window", ...hour(186, 198)], ["unknown", ...hour(199, 287)]]);
  assert.deepEqual([view.windows[0]!.core.from, view.windows[0]!.core.until], hour(48, 60));
  assert.deepEqual(view.periods.at(-1)!.hours[0]!.missing, ["No forecast for the whole passage"]);
  assert.equal(view.best!.best.motoringMs / HOUR, 12);
});

test("it is shown only before leaving, and only when there is an idea", () => {
  const run = runTo(8);
  for (const [context, shown] of [["at-anchor", true], ["moored", true], ["departure", true], ["underway", false], ["approach", false], ["unknown", false]] as const)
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
  for (const name of SUPPLIED.slice(0, -3)) assert.equal(supplied(name).passage, null);
});

test("on the page: the times, the change, the details, the link to a goal, and quiet elsewhere", () => {
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [scenario, supplied("settled-anchorage"), supplied("passage-reserves"), supplied("passage-long")], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const text = (id: string) => get(id).textContent ?? "";
  const press = (id: string) => { const event = document.createEvent("Event"); event.initEvent("click", true, true); get(id).dispatchEvent(event); };
  const line = () => (get("suggestion").hidden ? null : [text("suggestion-text"), text("suggestion-mark")]);
  const name = "East to Vathy Cove (fictional)";
  const steps = (count: number) => { for (let n = 0; n < count; n += 1) send({ kind: "step" }); };
  const parts = () => [...get("passage-periods").children] as HTMLElement[];
  const choose = (index: number) => { const event = document.createEvent("Event"); event.initEvent("click", true, true); parts()[index]!.dispatchEvent(event); };
  assert.deepEqual(line(), [`${name} · best Tue 05:00–13:00`, "New"]);
  assert.equal(get("planning").hidden, true, "closed until it is opened");
  press("suggestion-toggle");
  assert.deepEqual([line(), get("planning").hidden, text("passage-title"), get("page-plan").getAttribute("aria-pressed")], [null, false, name, "true"]);
  assert.equal(text("passage-scale"), "TodayTueWed");
  assert.deepEqual(parts().map((part) => [part.textContent, part.getAttribute("aria-pressed")]), [["Possible Tue 00:00–18:00", "true"], ["Possible Wed 09:00–15:00", "false"], ["Not known Wed 16:00–23:00", "false"]]);
  assert.deepEqual([...parts()[0]!.querySelectorAll<HTMLElement>(".block span")].map(({ dataset }) => dataset.level), ["good", "good", "catch"]);
  assert.equal(text("passage-chosen"), "Leave Tue 00:00–04:00Best 04:00, arrive 07:00Up to14 (18) knWaves 0.6 mSail1 hMotor2 hCompare 04:00Leave Tue 05:00–13:00Best 06:00, arrive 09:00Up to14 (18) knWaves 0.6 mSail3 hCompare 06:00Leave Tue 14:00–18:00Best 14:00, arrive 17:00Gusts 21 kn, limit 22Up to17 (21) knWaves 0.8 mSail3 hCompare 14:00");
  const levels = () => ([...get("passage-chosen").children] as HTMLElement[]).map(({ dataset }) => dataset.level);
  assert.deepEqual([levels(), get("passage-changes").hidden], [["good", "good", "catch"], true]);
  choose(2);
  assert.deepEqual([text("passage-chosen"), levels(), get("passage-way").hidden], ["Not known Wed 16:00–23:00No forecast for the whole passage", ["unknown"], true]);
  choose(1);
  press("page-stay");
  assert.equal(line()![1], "", "seen");
  steps(5);
  assert.deepEqual(line(), [`${name} · best Tue 12:00–17:00`, "Changed"]);
  press("suggestion-toggle");
  assert.match(text("passage-chosen"), /^Leave Tue 12:00–17:00Best 12:00, arrive 15:00.*Leave Tue 18:00–20:00/, "the chosen window is gone, so the best is shown");
  assert.equal(text("passage-changes"), "No longer possible Tue 04:00–11:00, Wed 09:00–15:00. Now possible Tue 19:00–20:00");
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
  press("page-sail");
  assert.equal(get("suggestion").hidden, true);
  press("page-stay");
  press("hold-moored");
  assert.deepEqual([get("suggestion").hidden, get("planning").hidden], [false, true]);
  steps(6);
  assert.deepEqual([text("suggestion-text"), get("passage-conditions").hidden, text("passage-chosen"), parts().length], [`${name} · forecast expired`, true, "Not known Mon 11:00–Wed 23:00Forecast expired", 1]);
  press("suggestion-toggle");
  press("page-stay");
  assert.equal(line(), null, "gone once it has been seen");
  send({ kind: "scenario", index: 2 });
  assert.deepEqual(line(), [`${name} · possible Mon 23:00–Tue 19:00 · fuel may be short`, "New"]);
  press("suggestion-toggle");
  // 05:00 to 23:00 is 18 h: 105 − 22.5 − 7.5 and 105 − 30 − 10 litres.
  assert.match(text("passage-chosen"), /^Leave Mon 23:00–Tue 19:00Best Mon 23:00, arrive Tue 04:00Up to14 \(18\) knWaves 0\.6 mSail5 hWater 65–75 LFuel 13–23 Lbelow reserve at higher useCompare 23:00Leave Tue 20:00–Wed 11:00Best Tue 20:00, arrive Wed 01:00Up to14 \(18\) knWaves 0\.6 mSail5 hWater 30–49 Lat reserve at higher useFuel 13–23 Lbelow reserve at higher useCompare 20:00$/);
  assert.match(text("passage-stocks"), /Mon 23:0075 L \(\+45\)65 L \(\+35\)23 L \(\+8\)13 L \(−2\)$/);
  assert.match(text("passage-notes"), /battery use and daylight are not checked.*105 L now, reserve 30 L\. Use at anchor 30 L a day, higher 40 L a day\. On passage 36 L a day.*Engine on passage 3 h, higher 5 h.*No refill is counted\. Where you could refill has to be looked into/);
  press("page-stay");
  send({ kind: "scenario", index: 3 });
  assert.equal(line()![0], "Three days west (fictional) · best Wed 16 00:00–12:00 · 12 of 72 h motoring", "dated, because Wednesday comes twice");
  assert.equal(text("passage-scale"), "TodayThu 17Sun 20Wed 23");
  press("suggestion-toggle");
  assert.match(text("passage-chosen"), /^Leave Wed 16 00:00–12:00Best 00:00, arrive Sat 19 00:00.*Sail60 hMotor12 h.*Leave Wed 16 13:00–Thu 17 06:00/);
  press("page-stay");
  send({ kind: "scenario", index: 1 });
  assert.equal(get("suggestion").hidden, true);
  assert.ok(state);
});
