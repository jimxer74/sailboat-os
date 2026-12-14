import assert from "node:assert/strict";
import { test } from "node:test";
import { HELM_SCENARIOS, runHelmScenario } from "../src/helm-load-scenarios.ts";

const levels = (id: string) => runHelmScenario(id).map((f) => f.assessment.level);

test("every scenario is simulated and replays identically", () => {
  for (const s of HELM_SCENARIOS) {
    assert.equal(s.origin, "simulated");
    assert.deepEqual(runHelmScenario(s.id), runHelmScenario(s.id));
  }
  assert.throws(() => runHelmScenario("nope"), /Unknown helm scenario/);
});

test("balanced reach and gusty-but-balanced raise nothing", () => {
  for (const id of ["balanced-reach", "gusty-but-balanced"]) {
    assert.ok(levels(id).every((l) => l == null || l === "balanced"), id);
  }
});

test("a building wind goes balanced, then watch, then advisory", () => {
  const seq = levels("building-overpressed").filter((l) => l != null);
  assert.equal(seq[0], "balanced");
  assert.ok(seq.includes("watch"));
  assert.ok(seq.includes("advisory") || seq.includes("strong"));
  const order = ["balanced", "watch", "advisory", "strong"];
  const first = (l: string) => seq.indexOf(l as never);
  assert.ok(first("watch") < first("advisory"));
  assert.ok(order.indexOf(seq[seq.length - 1] as string) >= 2);
});

test("the advisory holds across the tack", () => {
  const frames = runHelmScenario("tack-while-overpressed");
  assert.equal(frames[frames.length - 1]?.assessment.level, "advisory");
  assert.equal(frames[frames.length - 1]?.assessment.evidence?.helm.windFrom, "port");
});

test("no current sensor still advises, with lower confidence", () => {
  const last = runHelmScenario("no-current-sensor").at(-1)?.assessment;
  assert.equal(last?.level, "advisory");
  assert.equal(last?.evidence?.current, null);
  assert.notEqual(last?.confidence, "high");
});

test("standby is never assessed", () => {
  assert.ok(runHelmScenario("standby-hand-steering").every((f) => f.assessment.status === "not-assessed"));
});
