import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSolar, type SolarComparison } from "../src/energy-inputs/charging-performance.js";

// Typed Energy Now example. All IDs, readings and limits are fictional.
const now = 100_000;
const stamp = {
  quality: "valid" as const, arrayId: "roof", observedAt: now - 500,
  receivedAt: now, expiresAt: now + 30_000,
};
const sample = {
  mode: "simulation", now,
  config: {
    ...stamp, source: "fixture inventory", observedAt: 1, receivedAt: 2,
    controllers: ["port", "starboard"], boundary: "house-dc",
    ratedWp: 700, retainedLow: 0.75, retainedHigh: 0.85,
    capW: 500, minimumSignalW: 30, toleranceW: 5,
  },
  irradiance: {
    ...stamp, source: "plane sensor", kind: "measurement", representative: true,
    unit: "POA W/m2", value: 600, expiresAt: now + 3000,
  },
  outputs: ["port", "starboard"].map(controller => ({
    ...stamp, controller, source: controller, reference: "solar-to-house-dc" as const,
    unit: "W" as const, value: 165,
  })),
  harvest: {
    ...stamp, source: "fixture charge and load monitor", boundary: "house-dc",
    stage: "bulk", bms: "accepting", controller: "tracking",
    availableChargeW: 300, remainingLoadW: 60,
  },
} satisfies SolarComparison;

const assess = (patch: Partial<SolarComparison>) => assessSolar({ ...sample, ...patch });
const measured = (watts: number) => assess({ outputs: sample.outputs.map(m => ({ ...m, value: watts / 2 })) });

test("700 Wp at 600 W/m² gives 420 W before losses, with explicit tolerance", () => {
  const before = structuredClone(sample);
  const result = assessSolar(sample);
  assert.deepEqual(result.expected, { lowW: 315, highW: 357 });
  assert.equal(result.actualW, 330);
  assert.equal(result.deviationW, 0);
  assert.equal(result.validUntil, now + 3000);
  assert.equal(result.status, "within-expected");
  assert.equal(measured(310).status, "within-expected");
  assert.equal(measured(362).status, "within-expected");
  assert.equal(measured(309).status, "below-expected");
  assert.equal(measured(309).deviationW, -6);
  assert.equal(measured(363).status, "above-expected");
  assert.equal(measured(363).deviationW, 6);
  assert.deepEqual(assessSolar(sample), result);
  assert.deepEqual(sample, before);
});

test("qualified cap constrains the range but unverified curtailment blocks it", () => {
  const limited = assess({
    config: { ...sample.config, capW: 330 },
    harvest: { ...sample.harvest, controller: "configured-cap", availableChargeW: 270 },
  });
  assert.deepEqual(limited.expected, { lowW: 315, highW: 330 });
  assert.equal(limited.status, "within-expected");
  for (const harvest of [null, ...([
    { stage: "full" }, { stage: "float" }, { stage: "absorption" }, { stage: "unknown" },
    { bms: "limited" }, { bms: "unknown" }, { controller: "curtailed" },
    { controller: "unknown" }, { controller: "configured-cap" }, { boundary: "unverified" },
    { remainingLoadW: null }, { availableChargeW: 296 }, { observedAt: now - 1501 },
  ] as const).map(change => ({ ...sample.harvest, ...change }))]) {
    const result = assess({ harvest });
    assert.equal(result.status, "unassessed");
    assert.deepEqual(result.potential, { lowW: 315, highW: 357 });
    assert.equal(result.expected, null);
    assert.equal(result.deviationW, null);
  }
});

test("observed zero differs from absent, incomplete, duplicate or wrong-boundary output", () => {
  assert.equal(measured(0).actualW, 0);
  assert.equal(measured(0).status, "below-expected");
  const [a,b] = sample.outputs;
  for (const outputs of [null, [a!], [a!,a!], [a!,{ ...b!, value: null }],
    [a!,{ ...b!, reference: "shunt" as "solar-to-house-dc" }], [a!,{ ...b!, unit: "A" as "W" }],
    [a!,{ ...b!, value: NaN }], [a!,{ ...b!, arrayId: "other" }]]) {
    const result = assess({ outputs });
    assert.equal(result.status, "unassessed");
    assert.equal(result.actualW, null);
  }
});

test("stale, invalid, future or unsynchronized samples cannot qualify either side", () => {
  for (const change of [{ observedAt: now - 20001 }, { expiresAt: now }, { receivedAt: now + 1 },
    { observedAt: now + 1 }, { receivedAt: now - 501 }, { observedAt: now - 1501 },
    { source: "" }, { quality: "estimated" }, { quality: "invalid" }] as const) {
    const sun = assess({ irradiance: { ...sample.irradiance, ...change } });
    assert.equal(sun.status, "unassessed");
    assert.equal(sun.actualW, 330);
    assert.equal(assess({ outputs: sample.outputs.map(m => ({ ...m, ...change })) }).status, "unassessed");
  }
  const aligned = assess({ irradiance: { ...sample.irradiance, observedAt: now - 1500 } });
  assert.equal(aligned.status, "within-expected");
});

test("night, weak signal, forecast, mismatched shading or units and invalid settings", () => {
  for (const change of [{ value: 0 }, { value: 20 }, { value: null }, { representative: false },
    { kind: "forecast" }, { arrayId: "other" }, { unit: "GHI" as "POA W/m2" }] as const) {
    assert.equal(assess({ irradiance: { ...sample.irradiance, ...change } }).status, "unassessed");
  }
  for (const change of [{ ratedWp: 0 }, { capW: Infinity }, { retainedLow: 0.9 },
    { retainedHigh: 1.1 }, { toleranceW: -1 }, { minimumSignalW: 0 }, { controllers: ["x","x"] },
    { expiresAt: now }, { boundary: "unverified" }] as const) {
    assert.equal(assess({ config: { ...sample.config, ...change } }).status, "unassessed");
  }
});
