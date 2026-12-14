import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseBoatConfig } from "@sailboat/boat-config";
// The helm-load monitor and its bench scenarios from the web app. Only this test reaches across.
import { HELM_SCENARIOS, runHelmScenario } from "../../../apps/web/src/helm-load-scenarios.ts";
import { replayHelmLoad, type HelmSample, type Reading } from "../../../apps/web/src/helm-load.ts";
import { defaultRecorderConfig, type PathRule } from "../src/config.ts";
import { exportJsonl, parseJsonl } from "../src/export.ts";
import { patternRegex, Sampler, type LiveReading } from "../src/sampler.ts";
import { RecorderStore, type StoredSample } from "../src/store.ts";

const boat = parseBoatConfig(JSON.parse(readFileSync(new URL("../../../packages/boat-config/boats/hr38.json", import.meta.url), "utf8")));

const P = {
  rudder: "steering.rudderAngle",
  awa: "environment.wind.angleApparent",
  aws: "environment.wind.speedApparent",
  tws: "environment.wind.speedTrue",
  current: "electrical.dcload.autopilot.current",
  attitude: "navigation.attitude",
  pilot: "steering.autopilot.state",
};

/** Turn one scenario sample into what Signal K would hold. A missing reading is simply not there. */
function toSignalK(sample: HelmSample, into: Map<string, LiveReading>) {
  const put = (p: string, reading: Reading<unknown> | undefined, wrap: (v: any) => unknown = (v) => v) => {
    if (reading && reading.quality === "valid") into.set(p, { value: wrap(reading.value), source: "bench.helm", observedAt: sample.atMs, receivedAt: sample.atMs });
    else into.delete(p);
  };
  put(P.rudder, sample.rudderRad);
  put(P.awa, sample.awaRad);
  put(P.aws, sample.awsMps);
  put(P.tws, sample.twsMps);
  put(P.current, sample.currentA);
  put(P.attitude, sample.rollRad, (roll) => ({ roll, pitch: 0, yaw: 0 }));
  put(P.pilot, sample.pilotState);
}

function latest(rows: StoredSample[], atMs: number): StoredSample | undefined {
  let found: StoredSample | undefined;
  for (const row of rows) {
    if (row.t > atMs) break;
    found = row;
  }
  return found;
}

function reading<T>(row: StoredSample | undefined, pick: (v: any) => T = (v) => v): Reading<T> {
  if (!row || row.value == null) return { quality: row ? row.quality : "missing", value: null };
  return { quality: row.quality, value: pick(row.value) };
}

function record(scenarioId: string, rules: PathRule[]) {
  const scenario = HELM_SCENARIOS.find((s) => s.id === scenarioId)!;
  const { store } = RecorderStore.open(path.join(mkdtempSync(path.join(tmpdir(), "helm-replay-")), "rec.sqlite"), { now: scenario.sample(0).atMs });
  store.startSession({ now: scenario.sample(0).atMs, boatId: "hr38", simulated: true, configHash: "bench" });
  const sampler = new Sampler(rules, { estimatedSources: [], clockToleranceMs: 5000 });
  const live = new Map<string, LiveReading>();
  for (let t = 0; t <= scenario.durationS; t++) {
    const now = scenario.sample(0).atMs + t * 1000;
    if (t % scenario.stepS === 0) toSignalK(scenario.sample(t), live);
    const out = sampler.step(now, live, true);
    store.write(out.rows, out.gaps, now);
  }
  const end = scenario.sample(scenario.durationS).atMs + 1000;
  store.write([], sampler.closeAll(end), end);
  store.endSession(end, true);
  return { scenario, store };
}

/** Rebuild the helm-load input from stored rows only, at the scenario's own steps. */
function rebuild(store: RecorderStore, scenarioId: string) {
  const scenario = HELM_SCENARIOS.find((s) => s.id === scenarioId)!;
  const from = scenario.sample(0).atMs;
  const to = scenario.sample(scenario.durationS).atMs + 1000;
  const rows = Object.fromEntries(Object.entries(P).map(([key, p]) => [key, store.samples(p, from, to, 100_000).rows]));
  const inputs = [];
  for (let t = 0; t <= scenario.durationS; t += scenario.stepS) {
    const atMs = scenario.sample(t).atMs;
    const sample: HelmSample = {
      atMs,
      rudderRad: reading(latest(rows.rudder, atMs)),
      awaRad: reading(latest(rows.awa, atMs)),
      awsMps: reading(latest(rows.aws, atMs)),
      twsMps: reading(latest(rows.tws, atMs)),
      currentA: reading(latest(rows.current, atMs)),
      rollRad: reading(latest(rows.attitude, atMs), (v) => v.roll),
      pilotState: reading(latest(rows.pilot, atMs)),
    };
    inputs.push({ nowMs: atMs, sail: scenario.sail, sample });
  }
  return replayHelmLoad(inputs).assessments;
}

const exact = (): PathRule[] =>
  Object.values(P).map((p) => ({ path: p, kind: p === P.attitude ? "object" : p === P.pilot ? "text" : "number", group: "helm", intervalS: 1, deadband: 0, heartbeatS: 60, staleAfterS: 30 }) as PathRule);

for (const { id } of HELM_SCENARIOS) {
  test("helm-load on recorded data matches the live run: " + id, () => {
    const { store } = record(id, exact());
    // Through JSONL as well, so the open format carries everything the monitor needs.
    const lines = [...exportJsonl(store, { from: 0, to: 9e15, include: patternRegex([]) })];
    store.close();
    const copy = RecorderStore.open(path.join(mkdtempSync(path.join(tmpdir(), "helm-copy-")), "rec.sqlite"), { now: 0 }).store;
    copy.importRecords(parseJsonl(lines.join("\n")));
    const replayed = rebuild(copy, id);
    copy.close();
    const live = runHelmScenario(id).map((f) => f.assessment);
    assert.equal(replayed.length, live.length);
    assert.deepEqual(replayed.map((a) => [a.status, a.level, a.rawLevel]), live.map((a) => [a.status, a.level, a.rawLevel]));
  });
}

test("with the HR38 default recording rates the helm-load verdicts stay the same where it matters", () => {
  const rules = defaultRecorderConfig(boat).paths;
  for (const p of Object.values(P)) assert.ok(rules.some((r) => r.path === p), p + " is recorded by default");
  for (const { id } of HELM_SCENARIOS) {
    const { store } = record(id, rules);
    const replayed = rebuild(store, id);
    store.close();
    const live = runHelmScenario(id).map((f) => f.assessment);
    const last = (list: typeof live) => list.at(-1)!;
    assert.equal(last(replayed).status, last(live).status, id);
    assert.equal(last(replayed).level, last(live).level, id);
    const top = (list: typeof live) => Math.max(...list.map((a) => ["balanced", "watch", "advisory", "strong"].indexOf(a.level ?? "")));
    assert.equal(top(replayed), top(live), id + " highest level");
  }
});
