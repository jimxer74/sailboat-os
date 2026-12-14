import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CROSSER_ID,
  SECOND_ID,
  WATCHKEEPER_SCENARIOS,
  replayScenario,
  scenarioById,
  scenarioTotalS,
  stepScenario,
  type ScenarioFrame,
  type WatchkeeperScenario,
} from "../src/watchkeeper-scenarios.ts";

const ALL_CLEAR = { seaRoomVerified: true, depthClear: true, visibilityClear: true, windLimitsKnown: true };
const get = (id: string): WatchkeeperScenario => scenarioById(id)!;
const frameAt = (frames: ScenarioFrame[], elapsedS: number) => frames.find((f) => f.elapsedS === elapsedS)!;
const events = (frames: ScenarioFrame[]) => frames.flatMap((f) => f.output.events);
const option = (frame: ScenarioFrame, id: string) => frame.output.current!.options.find((o) => o.id === id)!;

test("the catalog has the four bench scenarios, all simulated and self-contained", () => {
  assert.deepEqual(WATCHKEEPER_SCENARIOS.map((s) => s.id), ["worked-example", "second-contact", "target-clears", "sensor-loss"]);
  for (const s of WATCHKEEPER_SCENARIOS) {
    assert.equal(s.origin, "simulated");
    assert.ok(s.title.length > 0 && s.summary.length > 0);
    assert.ok(s.steps.length >= 10);
    const times = s.steps.map((step) => (step.kind === "instant" ? step.instant.nowMs : step.nowMs));
    assert.deepEqual(times, [...times].sort((a, b) => a - b), s.id + " steps are in time order");
    assert.ok(scenarioTotalS(s) > 300);
  }
  assert.equal(scenarioById("nope"), undefined);
});

test("every scenario replays identically, and stepping from scratch matches the full replay", () => {
  for (const s of WATCHKEEPER_SCENARIOS) {
    const a = replayScenario(s, { constraints: ALL_CLEAR });
    const b = replayScenario(s, { constraints: ALL_CLEAR });
    assert.equal(JSON.stringify(a), JSON.stringify(b), s.id);
    for (const i of [0, 7, s.steps.length - 1]) {
      assert.equal(JSON.stringify(stepScenario(s, i, { constraints: ALL_CLEAR })), JSON.stringify(a[i]), s.id + " step " + i);
    }
    assert.equal(stepScenario(s, 999).stepIndex, s.steps.length - 1, "clamped high");
    assert.equal(stepScenario(s, -4).stepIndex, 0, "clamped low");
    assert.ok(a.every((f) => f.observation.origin === "simulated" && f.output.origin === "simulated"));
  }
});

test("worked-example: starboard 30° is listed first, withdrawn near a gybe, and starboard 15° replaces it", () => {
  const frames = replayScenario(get("worked-example"), { constraints: ALL_CLEAR });
  assert.equal(frameAt(frames, 150).output.current, null);
  const first = frameAt(frames, 180).output.current!;
  assert.equal(first.id, "worked-example#1");
  assert.equal(first.leadingOptionId, "starboard-30");
  assert.ok(Math.abs(first.primary!.cpaM! / 1852 - 0.35) < 0.01);
  const at270 = frameAt(frames, 270).output;
  assert.equal(at270.withdrawn[0].withdrawalReason, "option-invalid");
  assert.match(at270.withdrawn[0].withdrawalDetail!, /30° to starboard now projects near a possible gybe/);
  assert.equal(at270.current!.leadingOptionId, "starboard-15");
  assert.equal(at270.current!.supersedes, "worked-example#1");
  const last = frames[frames.length - 1].output.current!;
  assert.deepEqual(last.concerns.map((c) => c.kind), ["contact-closing", "contact-course-change", "wind-rising", "wind-shift"]);
  assert.equal(events(frames).filter((e) => e.type === "advisory-opened").length, 2);
});

test("second-contact: Second conflicts with starboard 30° while starboard 15° and half speed stay clear", () => {
  const frames = replayScenario(get("second-contact"), { constraints: ALL_CLEAR });
  for (const t of [180, 210, 240, 270, 300]) {
    const f = frameAt(frames, t);
    const stbd30 = option(f, "starboard-30");
    assert.equal(stbd30.outcome, "conflicted", String(t));
    assert.equal(stbd30.conflicts[0].contactId, SECOND_ID);
    assert.equal(stbd30.conflicts[0].label, "Second");
    assert.ok(stbd30.conflicts[0].cpaM < 0.5 * 1852);
    assert.equal(option(f, "starboard-15").outcome, "clear");
    assert.equal(option(f, "reduce-speed").outcome, "clear");
    assert.equal(f.output.current!.leadingOptionId, "starboard-15");
    assert.equal(f.output.current!.primary!.id, CROSSER_ID);
  }
  assert.equal(option(frameAt(frames, 360), "starboard-30").outcome, "clear", "once Second has passed");
  assert.equal(events(frames).filter((e) => e.type === "advisory-withdrawn").length, 0);
});

test("target-clears: the advisory is withdrawn as cleared and only a conditions brief remains", () => {
  const frames = replayScenario(get("target-clears"), { constraints: ALL_CLEAR });
  assert.equal(frameAt(frames, 270).output.current!.kind, "traffic");
  const f300 = frameAt(frames, 300);
  assert.equal(f300.output.withdrawn[0].withdrawalReason, "cleared");
  assert.equal(f300.advisor.history.length, 1);
  assert.equal(f300.output.current!.kind, "conditions");
  assert.deepEqual(f300.output.current!.options, []);
});

test("sensor-loss: heading loss withholds options, a stale fix withdraws, and the feed stop empties the picture", () => {
  const s = get("sensor-loss");
  const frames = replayScenario(s, { constraints: ALL_CLEAR });
  assert.equal(frameAt(frames, 240).output.current!.status, "options");
  const f270 = frameAt(frames, 270);
  assert.equal(f270.output.withdrawn[0].withdrawalReason, "input-missing");
  assert.equal(f270.output.current!.status, "suppressed");
  assert.deepEqual(f270.output.current!.suppressedReasons, ["heading-missing"]);
  assert.ok(f270.observation.degraded);
  assert.ok(f270.observation.withheld.some((w) => w.reason === "heading-missing"));
  const f360 = frameAt(frames, 360);
  assert.equal(f360.output.withdrawn[0].withdrawalReason, "input-stale");
  assert.deepEqual(f360.observation.sources.filter((x) => x.quality === "stale").map((x) => x.source), ["own-fix", "own-motion"]);
  assert.deepEqual(f360.output.current!.options, []);
  const expireSteps = s.steps.filter((step) => step.kind === "expire");
  assert.equal(expireSteps.length, 3, "the feed stop is explicit expire steps, not a special case");
  const f600 = frameAt(frames, 600);
  assert.equal(f600.kind, "expire");
  assert.equal(f600.observation.sources.find((x) => x.source === "ais")!.quality, "stale");
  assert.equal(f600.output.current, null, "the brief closes when its contact goes stale");
  const f1000 = frameAt(frames, 1000);
  assert.equal(f1000.observation.sources.find((x) => x.source === "ais")!.quality, "missing");
  assert.equal(f1000.observation.contacts.length, 0);
  assert.ok(frames.every((f, i) => i < 9 || f.observation.degraded), "coverage stays degraded after the heading is lost");
  assert.equal(f1000.advisor.history.length, 3, "withdrawn at 270, 360 and 600");
});

test("constraints and sail state change a step deterministically", () => {
  const s = get("second-contact");
  const bare = stepScenario(s, 8);
  assert.equal(bare.output.current!.status, "suppressed");
  assert.deepEqual(bare.output.current!.suppressedReasons, ["sea-room-unverified", "depth-unverified", "visibility-unverified", "wind-limits-unverified"]);
  const confirmed = stepScenario(s, 8, { constraints: ALL_CLEAR });
  assert.equal(confirmed.output.current!.status, "options");
  const motoring = stepScenario(s, 8, { constraints: ALL_CLEAR, sailState: { mode: "motoring" } });
  assert.equal(motoring.output.current!.provenance.sailState.mode, "motoring");
  const drifter = stepScenario(s, 8, { constraints: ALL_CLEAR, sailState: { mode: "sailing", mainsail: "full", drifter: true } });
  assert.equal(option(drifter, "starboard-15").sailingFlags.includes("sail-change-needed"), true);
  assert.equal(JSON.stringify(stepScenario(s, 8, { constraints: ALL_CLEAR })), JSON.stringify(confirmed));
});

test("the scenario module stays pure and inside the Watchkeeper import rule", () => {
  const source = readFileSync(new URL("../src/watchkeeper-scenarios.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  for (const spec of imports) assert.match(spec, /^(\.\/(ais|watchkeeper-[a-z-]+)|@sailboat\/data-quality)$/, spec);
  assert.doesNotMatch(source, /fetch\(|WebSocket|localStorage|setInterval|setTimeout|Date\.now|Math\.random/);
  assert.equal(source.includes("\r"), false);
  assert.doesNotMatch(JSON.stringify(WATCHKEEPER_SCENARIOS), /command|steer|autopilot|acknowledge/i);
});
