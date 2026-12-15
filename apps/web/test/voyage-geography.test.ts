import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateScenario, geographyReport, scenarios } from "./voyage-geography.ts";

test("geographical report separates unsupported regions from verified benchmark outcomes", async () => {
  assert.equal(new Set(scenarios.map(s => s.id)).size, scenarios.length);
  const { rows, summary } = await geographyReport();
  assert.equal(rows.length, 2 * scenarios.length);
  assert.deepEqual(rows.filter(r => r.status === "failed"), []);
  assert.deepEqual(summary.map(s => [s.region, s.routed, s.rejected, s.unsupported]), [
    ["Mediterranean", 44, 12, 0], ["Baltic", 14, 2, 0], ["Atlantic", 20, 2, 2], ["Synthetic", 0, 8, 0],
  ]);
  assert.ok(rows.every(r => r.status === "routed" ? Number.isFinite(r.ratio) : r.shortestNm === undefined));
});

test("an unsupported passage cannot pass an expected route assertion", async () => {
  const item = scenarios.find(s => s.id === "portugal-cape-verde")!;
  const result = await evaluateScenario({ ...item, expected: ["route", "route"] }, false);
  assert.equal(result.status, "failed");
  assert.equal(result.actual, "too-long");
});
