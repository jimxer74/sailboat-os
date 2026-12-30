import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { acquisitionDecision, inspectArchive, weatherSession, type Inquiry, type CacheReader } from "../server/weather/index.js";
import { fixture } from "../src/passage-weather/fixture.js";
import { expectedSources } from "../src/passage-weather/index.js";
import { practiceDraft } from "../src/passage-draft/index.js";
import { requestCost } from "../../web/src/voyage-weather-engine.js";

const { demand:{ now,first,last },snapshot } = fixture();
const hour = 3600000;
const input: Inquiry = { mode:"actual-planning",first,last,
  origin:[20.02,39.1],destination:[20.022,39.102],marginM:0 };

// Tiny diagonal in the SW corner produces one candidate edge. Mock a
// provider-shaped row without any asserted issue metadata.
function bench() {
  const points = [input.origin,input.destination].map(([longitude,latitude]) => ({ latitude,longitude }));
  const cost = requestCost("batch",{ points,currents:true,ensemble:false,window:true });
  const envelope = JSON.parse(snapshot.raw);
  const primary = JSON.parse(envelope.primary);
  const sources = expectedSources(points);
  envelope.key = JSON.stringify([points,true,false]);
  Object.assign(primary,{ windSource:sources.wind,waveSource:sources.waves,currentSource:sources.currents });
  for (const layer of ["wind","waves","currents"])
    points.forEach((point,i) => Object.assign(primary[layer][i],point));
  const synthetic = primary.simulatedBench;
  delete primary.simulatedBench;
  const hit = { id:"local",retrieved:now, projected:false, gaps:0,horizon:2,message:"" };
  const coverage = { hit,matches:[hit],covered:2,reason:"",unavailable:false };
  const budget = { units:cost.units, now, providerUntil:null as number|null,
    admissibleAt:now,allowances:[],binding:[] };
  const quote = { cost,coverage,budget,now };
  const calls = { quotes:0,reads:0 };
  const row = () => ({ id:"local",retrieved:now,used:now,saved:true,
    raw:JSON.stringify({ ...envelope,primary:JSON.stringify(primary) }) });
  const reader: CacheReader = {
    async quote(body) {
      calls.quotes++;
      assert.deepEqual(body,{ points,currents:true,ensemble:false,window:true });
      return quote;
    },
    async read(body) {
      calls.reads++;
      assert.equal(body.selected,"local");
      return { now:quote.now,cost,reason:"",snapshot:row() };
    },
  };
  return { reader,quote,calls,primary,synthetic,row };
}

test("single-flight exact cache read remains diagnostic, no replay mutation or response reuse", async () => {
  const { reader,calls } = bench();
  const session = weatherSession(reader);
  const draft = practiceDraft(now);
  const copy = structuredClone(draft);
  const read = session.inspect(input);
  assert.equal(session.inspect(structuredClone(input)),read);
  const view = await read;
  assert.equal(view.cache,"exact");
  assert.equal(view.edgeCount,1);
  assert.equal(view.preflight.cost.units,6);
  assert.equal(view.acquisition?.retrieved,now);
  assert.ok(view.reasons.includes("wind:missing-issue"));
  assert.ok(view.reasons.includes("whole-edge-coverage-unverified"));
  assert.equal(view.estimate,null);
  assert.equal(view.routeEligible,false);
  assert.equal("raw" in view,false);
  assert.equal(acquisitionDecision(view,"acquire",false).reason,"consent-required");
  assert.deepEqual(acquisitionDecision(view,"refresh",true),{ action:"refresh",allowed:false,reason:"unqualified" });
  assert.deepEqual(calls,{ quotes:1,reads:1 });
  await session.inspect(input);
  assert.deepEqual(calls,{ quotes:2,reads:2 });
  await assert.rejects(session.inspect(draft as unknown as Inquiry),RangeError);
  assert.deepEqual(draft,copy);
});

test("incomplete coverage never reads, local denial stays distinct from 429 provider cooldown", async () => {
  const { reader,quote,calls } = bench();
  quote.coverage.covered = 1;
  quote.budget.admissibleAt = now+hour;
  const session = weatherSession(reader);
  const miss = await session.inspect(input);
  assert.equal(miss.cache,"miss");
  assert.equal(acquisitionDecision(miss,"acquire",true).reason,"local-limit");
  quote.budget.providerUntil = now+hour;
  assert.equal((await session.inspect(input)).preflight.downloadBlockedBy,"provider-backoff");
  assert.equal(calls.reads,0);
  await assert.rejects(session.inspect({ ...input,last:first+120*hour }),RangeError);
  await assert.rejects(session.inspect({ ...input,origin:[19,39] }),RangeError);
  assert.equal(calls.quotes,2);
});

test("changed ID, expiry, partial hours and incompatible simulated cohorts cannot yield route inputs", async () => {
  const { reader,quote,synthetic } = bench();
  const session = weatherSession(reader);
  quote.coverage.hit.id = "changed";
  reader.read = async () => ({ now,cost:quote.cost,reason:"",snapshot:{ ...snapshot,used:now,saved:true } });
  assert.deepEqual((await session.inspect(input)).reasons,["snapshot-changed"]);
  const b = bench();
  const other = weatherSession(b.reader);
  b.quote.now = now+6*hour;
  assert.ok((await other.inspect(input)).reasons.includes("expired"));
  b.quote.now = now;
  const gap = await other.inspect({ ...input,last:last+hour });
  assert.ok(gap.reasons.includes("wind:temporal-gap"));
  assert.equal(gap.routeEligible,false);
  b.primary.simulatedBench = synthetic;
  const simulated = await other.inspect(input);
  assert.equal(simulated.acquisition,null);
  assert.deepEqual(simulated.reasons,["whole-edge-coverage-unverified","simulation-excluded"]);
  b.primary.wind[0].fixture.model = "other";
  b.primary.wind[1].fixture.issuedAt -= hour;
  const mixed = await other.inspect(input);
  assert.ok(mixed.reasons.includes("wind:model-mismatch"));
  assert.ok(mixed.reasons.includes("wind:mixed-run"));
  assert.equal(mixed.estimate,null);
});

test("cancel and superseding geometry discard even a late quote", async () => {
  const { reader,quote,calls } = bench();
  let resolve!: (value:typeof quote) => void;
  const pending = new Promise<typeof quote>(done => { resolve = done; });
  const session = weatherSession({ ...reader, quote:async () => pending });
  const old = session.inspect(input);
  const moved = session.inspect({ ...input,marginM:1 });
  await assert.rejects(old,{ name:"AbortError" });
  session.cancel();
  await assert.rejects(moved,{ name:"AbortError" });
  resolve(quote);
  await pending;
  assert.equal(calls.reads,0);
});

test("disk import checks digest and actual clock without accepting a simulated time", async () => {
  const row = bench().row();
  const disk = { ...row,version:1,sha256:createHash("sha256").update(row.raw).digest("hex") };
  const before = Date.now();
  const result = await inspectArchive(input,disk);
  assert.ok(result.now >= before && result.now <= Date.now());
  assert.equal(result.routeEligible,false);
  const bad = await inspectArchive(input,{ ...disk,raw:disk.raw+" " });
  assert.equal(bad.acquisition,null);
  assert.ok(bad.reasons.includes("digest-mismatch") || bad.reasons.includes("not-received"));
});
