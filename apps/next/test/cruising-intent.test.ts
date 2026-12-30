import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activeSummary, createIntent, editIntent, intentAt, restoreIntent, serializeIntent,
} from "../src/cruising-intent/index.js";
import { evidenceOf, report, rewind, startRun, step } from "../src/run.js";
import { supplied } from "./helpers.js";

const time = (effectiveAt: number, reportedAt = effectiveAt) => ({ effectiveAt, reportedAt });
const objective = "Cruise from Motril towards the Ionian";
const first = createIntent("summer", { objective }, time(10), 10);
const revised = editIntent(first, 1, {
  kind: "revise",
  changes: { objective: "Explore the northern Ionian", preferredPeriod: "Late summer",
    constraints: "Daylight arrivals", preferences: "Rest between legs" },
}, time(20, 25), 25);
const paused = editIntent(revised, 2, { kind: "pause" }, time(30), 30);
const resumed = editIntent(paused, 3, { kind: "resume" }, time(40), 40);
const archived = editIntent(resumed, 4, { kind: "archive" }, time(50), 50);

test("undated intent needs no committed passage and late reports do not rewrite earlier knowledge", () => {
  assert.equal(activeSummary(first, 10), objective + " · Flexible timing");
  assert.deepEqual(intentAt(first, 10)?.goal, { objective, preferredPeriod: null, preferences: null, constraints: null });
  assert.equal(intentAt(archived, 9), null);
  assert.equal(intentAt(archived, 24)?.goal.objective, objective);
  assert.equal(intentAt(archived, 25)?.effectiveAt, 20);
  assert.equal(intentAt(archived, 25)?.goal.preferredPeriod, "Late summer");
  for (const [i, version] of archived.revisions.entries()) {
    assert.equal(intentAt(archived, version.reportedAt - 1)?.revision ?? 0, i);
    assert.deepEqual(intentAt(archived, version.reportedAt), version);
  }
  assert.equal(activeSummary(archived, 30), null);
  assert.equal(activeSummary(archived, 40), "Explore the northern Ionian · Prefer Late summer · Flexible timing");
  assert.equal(activeSummary(archived, 50), null);
  assert.equal(intentAt(resumed, Date.UTC(2099, 0, 1))?.status, "active");
});

test("edits preserve inputs, no-ops preserve identity and equal timestamps retain every revision", () => {
  const changes = { objective: "  Explore another region  ", preferredPeriod: null };
  const changed = editIntent(paused, 3, { kind: "revise", changes }, time(30), 30);
  assert.equal(changes.objective, "  Explore another region  ");
  changes.objective = "Later form input";
  assert.equal(intentAt(changed, 30)?.goal.objective, "Explore another region");
  assert.equal(intentAt(changed, 30)?.goal.preferredPeriod, null);
  assert.equal(activeSummary(changed, 30), null);
  assert.equal(paused.revisions.length, 3);
  assert.ok(Object.isFrozen(changed.revisions[3]?.goal));
  assert.equal(editIntent(changed, 4, { kind: "revise", changes: { objective: "Explore another region " } }, time(32), 32), changed);
  assert.deepEqual(restoreIntent(serializeIntent(changed), 30), changed);
  assert.equal(intentAt(editIntent(paused, 3, { kind: "archive" }, time(31), 31), 31)?.status, "archived");
});

test("invalid edits, reversed clocks and stale editing sessions are rejected", () => {
  assert.throws(() => editIntent(first, 1, { kind: "resume" }, time(12), 12));
  assert.throws(() => editIntent(paused, 3, { kind: "pause" }, time(31), 31));
  assert.throws(() => editIntent(archived, 5, { kind: "resume" }, time(51), 51));
  assert.throws(() => editIntent(revised, 1, { kind: "pause" }, time(26), 26));
  for (const stamp of [time(19, 26), time(21, 24), time(26, 25), time(27), time(NaN), time(25.5)]) {
    assert.throws(() => editIntent(revised, 2, { kind: "pause" }, stamp, 26));
  }
  for (const value of ["  ", "x".repeat(201), "a\nb"]) {
    assert.throws(() => createIntent("test", { objective: value }, time(10), 10));
  }
  assert.throws(() => createIntent("test", { objective }, time(11), 10));
  assert.throws(() => intentAt(first, -1));
});

test("round-trip checks every revision and rejects unknown versions, corruption and missing tails", () => {
  const text = serializeIntent(archived);
  const restored = restoreIntent(text, 50)!;
  assert.deepEqual(restored, archived);
  assert.equal(serializeIntent(restored), text);
  assert.equal(restoreIntent(text, 49), null);
  const record = JSON.parse(text);
  for (const patch of [{ version: 2 }, { source: "live" }, { id: "" }, { route: [] },
    { revisions: record.revisions.slice(0, -1) }]) {
    assert.equal(restoreIntent(JSON.stringify({ ...record, ...patch }), 50), null);
  }
  for (const patch of [{ revision: 1 }, { status: "archived" }, { effectiveAt: 26 },
    { goal: record.revisions[0].goal }, { goal: { objective } }, { action: "auto" }]) {
    const copy = JSON.parse(text);
    Object.assign(copy.revisions[1], patch);
    assert.equal(restoreIntent(JSON.stringify(copy), 50), null);
  }
  for (const bad of ["{", "null", "[]", " ".repeat(400001)]) assert.equal(restoreIntent(bad, 50), null);
});

test("history limit rejects new edits without dropping the first revision", () => {
  let intent = first;
  for (let i = 1; i < 64; i++) {
    intent = editIntent(intent, i, { kind: i % 2 ? "pause" : "resume" }, time(10+i), 10+i);
  }
  assert.throws(() => editIntent(intent, 64, { kind: "archive" }, time(80), 80));
  assert.deepEqual(restoreIntent(serializeIntent(intent), 80), intent);
  assert.equal(intentAt(intent, 10)?.revision, 1);
});

test("tactical decisions, physical context, stepping and rewinding remain independent", () => {
  const run = startRun(supplied("settled-anchorage"));
  const goal = createIntent("summer", { objective }, time(run.now), run.now);
  const saved = serializeIntent(goal);
  const moved = report(run, { kind: "physical-context", value: "moored" });
  const tactical = report(moved, { kind: "intention", value: { kind: "leave", at: run.scenario.end } });
  assert.equal(evidenceOf(tactical).physicalContext.value, "moored");
  assert.equal(evidenceOf(tactical).intention.value.kind, "leave");
  const later = step(tactical);
  assert.deepEqual(intentAt(goal, later.now), intentAt(goal, rewind(later).now));
  assert.equal(serializeIntent(goal), saved);
  const before = structuredClone(tactical);
  editIntent(goal, 1, { kind: "archive" }, time(later.now), later.now);
  assert.deepEqual(tactical, before);
});
