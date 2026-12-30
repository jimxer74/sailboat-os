import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { changeGoals, goalAt, GoalError, goalLine, isLocked, readGoals, sessionOf, withoutGoals, writeGoals, type Goal } from "../src/goals.js";
import type { Command, Report } from "../src/link.js";
import { mount } from "../src/view.js";
import { supplied, SUPPLIED } from "./helpers.js";

const HOUR = 3_600_000;
const scenario = supplied("settled-anchorage");
const session = sessionOf(scenario);
const T = scenario.start;
const goal = (objective: string, more: Partial<Goal> = {}): Goal => ({ objective, preferredPeriod: null, preferences: null, constraints: null, ...more });
type List = ReturnType<typeof changeGoals>;
const change = (list: List, what: Parameters<typeof changeGoals>[2], now: number) => changeGoals(list, goalAt(list, now), what, now);
const first = change([], { kind: "save", goal: goal("Cruising towards the Ionian") }, T);
const revised = change(first, { kind: "save", goal: goal("Explore the Ionian", { preferredPeriod: "Late summer" }) }, T + HOUR);
const archived = change(change(revised, { kind: "pause" }, T + 2 * HOUR), { kind: "archive" }, T + 3 * HOUR);
const second = change(archived, { kind: "save", goal: goal("Winter in Crete") }, T + 4 * HOUR);

test("every time shows only what had been reported by then", () => {
  assert.deepEqual([-1, 0, 1, 2, 3, 4].map((hours) => goalLine(second, T + hours * HOUR)), [
    null, "Cruising towards the Ionian · Flexible timing", "Explore the Ionian · Prefer Late summer · Flexible timing", "Explore the Ionian · Paused", null, "Winter in Crete · Flexible timing",
  ]);
  assert.equal(second[0], archived[0], "an archived goal is kept as it was");
});

test("a change before the last one is refused, and so is one from an old editor", () => {
  assert.equal(isLocked(second, T + HOUR), true);
  assert.throws(() => change(second, { kind: "save", goal: goal("Other") }, T + HOUR), /changed later/);
  assert.throws(() => changeGoals(revised, goalAt(first, T), { kind: "pause" }, T + HOUR), /since you opened it/);
  assert.throws(() => change(first, { kind: "save", goal: goal("  ") }, T), /Write a goal/);
  assert.throws(() => change(first, { kind: "save", goal: goal("x".repeat(201)) }, T), GoalError);
  assert.equal(change(first, { kind: "save", goal: goal("Cruising towards the Ionian") }, T + HOUR)[0], first[0], "saving the same adds nothing");
});

test("saved goals come back in their own session only", () => {
  const other = sessionOf(supplied("changing-anchorage"));
  const raw = writeGoals(writeGoals(null, session, second), other, change([], { kind: "save", goal: goal("Elsewhere") }, other.start));
  assert.deepEqual(readGoals(raw, session), { list: second, problem: null });
  assert.equal(readGoals(raw, other).list.length, 1);
  assert.deepEqual(readGoals(raw, sessionOf({ ...scenario, seed: scenario.seed + 1 })), { list: [], problem: null }, "a changed file is another session");
  assert.equal(sessionOf(supplied("settled-anchorage")).id, session.id);
  assert.equal(readGoals(withoutGoals(raw, session), other).list.length, 1);
  assert.equal(withoutGoals(withoutGoals(raw, session), other), null);
});

test("damaged or unsupported storage gives no goal and says so", () => {
  const raw = writeGoals(null, session, second);
  for (const bad of ["{", "null", "[]", raw.replace('"version":1', '"version":2'), raw.replace('"source":"simulation"', '"source":"live"'), " ".repeat(1_000_001)]) {
    assert.deepEqual(readGoals(bad, session), { list: [], problem: "all" });
    assert.throws(() => writeGoals(bad, session, first), GoalError, "it is not written over");
  }
  const store = JSON.parse(raw);
  for (const patch of [{ horizon: session.end + 1 }, { horizon: T }, { horizon: null }, { goals: [] }, { goals: [store.sessions[0].goals[1]] }, { goals: [store.sessions[0].goals[0].replace("Ionian", "")] }, { goals: [...store.sessions[0].goals].reverse() }]) {
    assert.deepEqual(readGoals(JSON.stringify({ ...store, sessions: [{ ...store.sessions[0], ...patch }] }), session), { list: [], problem: "session" }, JSON.stringify(patch));
  }
});

test("storage is bounded, and a full history can still be archived", () => {
  let raw: string | null = null;
  for (let n = 0; n < 20; n += 1) raw = writeGoals(raw, { ...session, id: `s${n}` }, first);
  assert.throws(() => writeGoals(raw, session, first), /too many scenarios/);
  let list: List = first;
  for (let n = 1; n < 63; n += 1) list = change(list, { kind: n % 2 ? "pause" : "resume" }, T + n);
  assert.throws(() => change(list, { kind: "save", goal: goal("Other") }, T + 99), /Archive it/);
  list = change(list, { kind: "archive" }, T + 99);
  for (let n = 1; n < 10; n += 1) list = change(change(list, { kind: "save", goal: goal(`Goal ${n}`) }, T + 100), { kind: "archive" }, T + 100);
  assert.throws(() => change(list, { kind: "save", goal: goal("One more") }, T + 101), /already has 10/);
  assert.deepEqual(readGoals(writeGoals(null, session, list), session).list, list);
});

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
/** The app with storage that can be made to refuse. */
function withApp(use: (open: () => App, kept: Map<string, string>, refuse: (value: boolean) => void) => void): void {
  const kept = new Map<string, string>();
  let refused = false;
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const write = (action: () => void) => { if (refused) throw new Error("full"); action(); };
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => write(() => kept.set(key, value)), removeItem: (key: string) => write(() => kept.delete(key)) }, configurable: true });
  try {
    use(openApp, kept, (value) => (refused = value));
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}
type App = ReturnType<typeof openApp>;
function openApp() {
  const { document } = parseHTML(page) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, SUPPLIED.map(supplied), { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const get = (id: string) => document.getElementById(id)!;
  const fire = (id: string, type = "click") => {
    const event = document.createEvent("Event");
    event.initEvent(type, true, true);
    get(id).dispatchEvent(event);
  };
  return {
    get, fire, send: (command: Command) => send(command), run: () => state!.run,
    text: (id: string) => get(id).textContent ?? "",
    set: (objective: string) => {
      fire("goal-toggle");
      (get("goal-objective") as HTMLInputElement).value = objective;
      fire("goal-panel", "submit");
    },
  };
}

test("a goal stays through pages, plans and a reload, and changes none of them", () => {
  withApp((open) => {
    const app = open();
    app.send({ kind: "scenario", index: 1 });
    const message = () => ["headline", "details", "limits", "anchor-status"].map((id) => app.text(id)).join("|");
    const [before, run] = [message(), app.run()];
    app.set("Cruising towards the Ionian");
    assert.deepEqual([app.text("goal-line"), message()], ["Cruising towards the Ionian · Flexible timing", before]);
    assert.equal(app.run(), run, "the run does not know the goal");
    for (const context of ["moored", "departure", "underway", "approach", "at-anchor"]) {
      app.fire(`context-button-${context}`);
      assert.equal(app.text("goal-line"), "Cruising towards the Ionian · Flexible timing");
    }
    app.send({ kind: "intention", value: "stay" });
    app.send({ kind: "step" });
    assert.equal(app.text("goal-line"), "Cruising towards the Ionian · Flexible timing");
    const again = open();
    assert.equal(again.text("goal-line"), "Not set", "the first scenario has none");
    again.send({ kind: "scenario", index: 1 });
    assert.equal(again.text("goal-line"), "Cruising towards the Ionian · Flexible timing");
  });
});

test("long-term settings have their own page, which hides no warning and leads back", () => {
  withApp((open) => {
    const app = open();
    const shown = () => ["front", "weather", "settings"].filter((id) => !app.get(id).hidden).join();
    app.send({ kind: "scenario", index: 1 });
    for (let n = 0; n < 32; n += 1) app.send({ kind: "step" });
    assert.equal(app.get("front").querySelector("[id^=goal]"), null, "the goal takes no room on the front page");
    app.fire("open-settings");
    assert.deepEqual([shown(), app.get("open-settings").getAttribute("aria-expanded"), app.text("readings-chosen")], ["settings", "true", "AWS, Depth, House"]);
    assert.deepEqual([app.get("settings-message").hidden, app.text("settings-message")], [false, `Alert: ${app.text("headline")}`]);
    app.fire("edit-readings");
    app.fire("choose-sog");
    assert.match(app.text("readings-chosen"), /SOG/);
    app.fire("close-settings");
    assert.equal(shown(), "front");
    (app.get("days").querySelector(".day") as HTMLElement).id = "first-day";
    app.fire("first-day");
    app.fire("open-settings");
    app.fire("open-settings");
    assert.equal(shown(), "weather", "the icon also closes it, back to where it was opened");
    app.fire("open-settings");
    app.fire("context-button-moored");
    assert.deepEqual([shown(), app.get("open-settings").getAttribute("aria-expanded")], ["front", "false"]);
  });
});

test("the gear counts what is not set yet, but not what comes later in the run", () => {
  withApp((open, kept) => {
    const app = open();
    const count = () => (app.get("settings-count").hidden ? null : app.text("settings-count"));
    assert.deepEqual([count(), app.get("open-settings").getAttribute("aria-label"), app.get("goal-toggle").dataset.unfinished], ["1", "Settings, 1 to finish", "true"]);
    app.send({ kind: "step" });
    app.set("Cruising towards the Ionian");
    assert.deepEqual([count(), app.get("open-settings").getAttribute("aria-label")], [null, "Settings"]);
    app.fire("goal-toggle");
    app.fire("goal-pause");
    assert.equal(count(), null, "a paused goal is a choice");
    app.send({ kind: "reset" });
    assert.deepEqual([app.text("goal-line"), count()], ["Not set", null]);
    kept.set("sailboat-next-goals", "{damaged");
    assert.equal((() => { const again = open(); return again.text("settings-count"); })(), "1");
  });
});

test("cancel forgets what was typed, and deleting never takes more than it names", () => {
  withApp((open, kept) => {
    const app = open();
    app.set("First");
    app.fire("goal-toggle");
    (app.get("goal-objective") as HTMLInputElement).value = "Typed only";
    app.fire("goal-cancel");
    assert.doesNotMatch(kept.get("sailboat-next-goals")!, /Typed/);
    app.fire("goal-toggle");
    assert.equal((app.get("goal-objective") as HTMLInputElement).value, "First");
    app.fire("goal-cancel");
    app.send({ kind: "step" });
    app.set("Second");
    app.send({ kind: "reset" });
    app.fire("goal-toggle");
    app.fire("goal-delete");
    kept.set("sailboat-next-goals", "{damaged elsewhere");
    app.fire("goal-delete");
    assert.equal(kept.get("sailboat-next-goals"), "{damaged elsewhere");
    assert.match(app.text("goal-error"), /Not deleted/);
  });
});

test("going back shows the goal as it was, without editing it", () => {
  withApp((open, kept) => {
    const app = open();
    app.set("First");
    app.send({ kind: "step" });
    app.set("Second");
    const saved = kept.get("sailboat-next-goals");
    app.send({ kind: "reset" });
    assert.equal(app.text("goal-line"), "First · Flexible timing");
    app.fire("goal-toggle");
    assert.match(app.text("goal-state"), /Changed later in this run, last at/);
    assert.doesNotMatch(app.get("goal-panel").outerHTML, /Second/, "what comes later is not told");
    app.fire("goal-panel", "submit");
    assert.equal(kept.get("sailboat-next-goals"), saved);
    app.send({ kind: "step" });
    assert.deepEqual([app.text("goal-line"), app.get("goal-save").hidden, (app.get("goal-objective") as HTMLInputElement).value], ["Second · Flexible timing", false, "Second"]);
  });
});

test("a goal that cannot be kept is not shown as saved", () => {
  withApp((open, kept, refuse) => {
    const app = open();
    refuse(true);
    app.set("Cruising towards the Ionian");
    assert.deepEqual([app.text("goal-line"), app.text("goal-error"), app.get("goal-panel").hidden], ["Not set", "Not saved. This browser would not keep it.", false]);
    refuse(false);
    app.fire("goal-panel", "submit");
    assert.equal(app.text("goal-line"), "Cruising towards the Ionian · Flexible timing");
    const other = open();
    app.fire("goal-toggle");
    other.set("From the other tab");
    app.fire("goal-pause");
    assert.match(app.text("goal-error"), /another tab/);
    assert.match(kept.get("sailboat-next-goals")!, /From the other tab/);
  });
});
