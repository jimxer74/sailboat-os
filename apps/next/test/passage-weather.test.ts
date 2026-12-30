import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { qualify } from "../src/passage-weather/index.js";
import { fixture } from "../src/passage-weather/fixture.js";

const hour = 3_600_000;
async function changed(change: (primary: any) => void) {
  const { snapshot, demand } = fixture();
  const envelope = JSON.parse(snapshot.raw);
  const primary = JSON.parse(envelope.primary);
  change(primary);
  envelope.primary = JSON.stringify(primary);
  return qualify({ ...snapshot, raw: JSON.stringify(envelope) },demand);
}

test("immutable five-day primary envelope and synthetic point support are separate from route eligibility", async () => {
  const input = fixture();
  const copy = structuredClone(input);
  const { snapshot, demand } = input;
  const sha256 = createHash("sha256").update(snapshot.raw).digest("hex");
  const result = await qualify({ ...snapshot, version: 1, sha256 },demand);
  assert.deepEqual(input,copy);
  assert.deepEqual(result,await qualify(snapshot,demand));
  assert.equal(result.status,"supported-synthetic-points");
  assert.equal(result.routeEligible,false);
  assert.ok("sha256" in result);
  assert.equal(result.sha256,sha256);
  assert.equal(result.retrieved,demand.now);
  assert.equal(result.expiresAt,demand.now+6*hour);
  assert.equal(result.gustInterval,"preceding-hour-maximum");
  const wind = result.evidence[0]!.rows[0]!;
  assert.equal(wind.issuedAt,demand.now-hour);
  assert.equal(wind.run,"icon_global-fixture-1");
  assert.equal(wind.direction,"from");
  assert.deepEqual(wind.valid,[demand.first,demand.last]);
  assert.deepEqual(wind.requested,wind.returned);
  assert.deepEqual(result.evidence[2]!.rows[0]!.fields[0]!.values,[0,1]);
  assert.deepEqual((await qualify({ ...snapshot, version: 1, sha256: "wrong" },demand)).reasons,["digest-mismatch"]);
});

test("archive cannot self-assert fixture metadata or derive issuance from retrieval, timestamps or a run id", async () => {
  const archive = await changed(p => { delete p.simulatedBench; });
  assert.equal(archive.status,"unavailable");
  assert.ok(archive.reasons.includes("no-verified-provider-run-contract"));
  assert.ok(archive.reasons.includes("five-day-gust-research-only"));
  assert.ok(archive.evidence.every(layer => layer.rows.every(r => r.issuedAt === null && r.direction === null)));
  const missing = await changed(p => {
    delete p.wind[0].run_id;
    delete p.wind[0].fixture.issuedAt;
  });
  assert.ok(missing.reasons.includes("wind:missing-run"));
  assert.ok(missing.reasons.includes("wind:missing-issue"));
  assert.deepEqual(missing.evidence[0]!.rows[0]!.fields[0]!.values,[10,11]);
});

test("no future payload, invalid receipt binding or expired eligibility", async () => {
  const { demand, snapshot } = fixture();
  const future = await qualify(snapshot,{ ...demand, now: demand.now-1 });
  assert.deepEqual(future.evidence,[]);
  assert.equal("id" in future,false);
  assert.deepEqual((await changed(p => p.retrieved--)).reasons,["retrieval-mismatch"]);
  assert.deepEqual((await changed(p => p.wind[0].fixture.issuedAt = p.retrieved+1)).evidence,[]);
  const expired = await qualify(snapshot,{ ...demand, now: demand.now + 6*hour });
  assert.equal(expired.status,"unavailable");
  assert.ok(expired.reasons.includes("expired"));
});

test("model, original source, cohort, returned location, units and direction must match", async () => {
  for (const [reason,modify] of [
    ["waves:model-mismatch",p => p.waves[0].fixture.model = "other"],
    ["wind:source-mismatch",p => p.windSource += "&models=other"],
    ["wind:mixed-run",p => p.wind[1].run_id = "another"],
    ["waves:mixed-run",p => p.waves[1].fixture.issuedAt--],
    ["wind:conflicting-run",p => p.wind[0].model_run = "conflict"],
    ["wind:returned-cell-offset",p => p.wind[0].longitude += .0001],
    ["currents:direction-mismatch",p => p.currents[1].fixture.direction = "from"],
    ["wind:units:wind_speed_10m",p => p.wind[0].hourly_units.wind_speed_10m = "km/h"],
    ["invalid-evidence",p => p.wind[1].location_id = 0],
    ["invalid-evidence",p => p.wind[1].utc_offset_seconds = 3600],
  ] as [string,(p: any) => void][]) {
    const r = await changed(modify);
    assert.equal(r.status,"unavailable");
    assert.ok(r.reasons.includes(reason),reason);
  }
});

test("partial layers keep known values without filling gaps", async () => {
  const r = await changed(p => {
    p.wind[0].hourly.wind_gusts_10m[1] = null;
    delete p.waves[0].hourly.wave_period;
    delete p.currents;
  });
  assert.ok(r.reasons.includes("wind:missing:wind_gusts_10m"));
  assert.ok(r.reasons.includes("waves:missing:wave_period"));
  assert.ok(r.reasons.includes("currents:missing-current"));
  assert.deepEqual(r.evidence[0]!.rows[0]!.fields[2]!.values,[18,null]);
  assert.deepEqual(r.evidence[1]!.rows[0]!.fields[0]!.values,[1,1.3]);
});

test("exact point occurrences and every requested hour required, no extrapolation", async () => {
  const { demand, snapshot } = fixture();
  const a = demand.points[0]!;
  for (const points of [[a,a],[{ ...a, latitude: a.latitude+.00001 }]])
    assert.ok((await qualify(snapshot,{ ...demand,points })).reasons.includes("spatial-gap"));
  assert.equal((await qualify(snapshot,{ ...demand,points: [a] })).status,"supported-synthetic-points");
  const longer = await qualify(snapshot,{ ...demand,last: demand.last+hour });
  assert.ok(longer.reasons.includes("waves:temporal-gap"));
  assert.deepEqual((await qualify(snapshot,{ ...demand,last: demand.first+120*hour })).reasons,["invalid-demand"]);
  assert.deepEqual((await qualify({ ...snapshot,raw: "{" },demand)).reasons,["invalid-evidence"]);
});
