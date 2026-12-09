import assert from "node:assert/strict";
import { test } from "node:test";
import { trueWindFromApparent } from "../../../apps/web/src/units.ts";
import { sampleAt } from "../src/scenario.ts";

test("the fake-boat breeze is the true wind behind the apparent wind it publishes", () => {
  for (const t of [0, 12, 40, 70, 100, 130, 159]) {
    const sample = sampleAt(t);
    const derived = trueWindFromApparent(sample.awaRad, sample.awsMps, sample.stwMps);
    assert.ok(Math.abs(derived.twaRad - sample.twaRad) < 1e-6, `twa at t=${t}`);
    assert.ok(Math.abs(derived.twsMps - sample.twsMps) < 1e-6, `tws at t=${t}`);
    assert.ok(sample.awsMps > 1);
    assert.ok(sample.depthSurfaceM > sample.depthM);
  }
  const early = sampleAt(5).twaRad;
  const later = sampleAt(40).twaRad;
  assert.notEqual(early.toFixed(3), later.toFixed(3));
});
