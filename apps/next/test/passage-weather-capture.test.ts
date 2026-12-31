import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { singleRunCapture, verificationFile, type VerificationStore } from "../server/weather/capture.js";
import type { RunReceipt } from "../src/passage-weather/single-run.js";
import { weatherService } from "../../../scripts/weather-service.mjs";
import { weatherBudget } from "../../../scripts/weather-budget.mjs";

const hour = 3600000;
const run = Date.UTC(2026,11,15);
const raw = JSON.stringify([20.03,20.06].map((longitude,location_id) => ({
  longitude,location_id,latitude:39.23,timezone:"GMT",utc_offset_seconds:0,
  hourly_units:{ time:"unixtime",wind_speed_10m:"kn",wind_direction_10m:"°",wind_gusts_10m:"kn" },
  hourly:{ time:[78,79,80,81].map(h => run/1000+h*3600),wind_speed_10m:[8,9,10,11],
    wind_direction_10m:[15,30,45,60],wind_gusts_10m:[12,13,14,15] },
})));
function response(url:string, body = raw, status = 200) {
  return Object.defineProperty(new Response(body,{ status,headers:{
    "content-type":"application/json","retry-after":"7200",
  } }),"url",{ value:url });
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(),"single-run-test-"));
  const file = join(dir,"desktop-weather-budget.json");
  const ledger = weatherBudget(file);
  const history = () => JSON.parse(readFileSync(file,"utf8")).history;
  const store:VerificationStore = {
    occupied:() => readdirSync(dir).includes("receipt.json"),
    async writeOnce(row) {
      assert.ok(Object.isFrozen(row));
      writeFileSync(join(dir,"receipt.json"),JSON.stringify(row),{ flag:"wx" });
    },
  };
  const policy = { enabled:true,noncommercial:true,basis:"synthetic-contract" as const,store };
  const calls:string[] = [];
  const clock = { now:run+200*hour };
  const transport:typeof fetch = async (url,init) => {
    assert.equal(history().length,1);
    assert.equal(history()[0].units,2);
    assert.equal(init?.redirect,"error");
    assert.equal(init?.credentials,"omit");
    calls.push(String(url));
    clock.now += 123;
    return response(String(url));
  };
  const owner = { ledger,transport,now:() => clock.now,online:() => true,policy };
  return { dir,history,owner,calls,clock };
}

type Trial = ReturnType<typeof singleRunCapture>;
const action = ({ token,request,units,initializedAt }:ReturnType<Trial["quote"]>) =>
  ({ token,request,units,initializedAt,consent:true,noncommercial:true });
const signal = () => new AbortController().signal;
const attempt = (trial:Trial) => trial.capture(action(trial.quote()),signal());

test("closed by default, owner consent and access cannot come from an altered quote", async () => {
  const { owner,calls,dir,clock } = setup();
  const closed = singleRunCapture({ ...owner,policy:undefined });
  assert.equal(closed.quote().reason,"disabled");
  assert.equal(singleRunCapture({ ...owner,transport:globalThis.fetch }).quote().reason,"disabled");
  assert.deepEqual(await attempt(closed),{ reason:"disabled",routeEligible:false });
  assert.equal(singleRunCapture({ ...owner,online:() => false }).quote().reason,"offline");
  owner.policy.noncommercial = false;
  assert.equal(singleRunCapture(owner).quote().reason,"entitlement-required");
  owner.policy.noncommercial = true;
  const trial = singleRunCapture(owner);
  const quote = trial.quote();
  assert.equal(quote.first,run+78*hour);
  assert.equal(quote.last,run+81*hour);
  assert.equal(quote.units,2);
  assert.equal(quote.expiresAt,clock.now+60000);
  assert.match(quote.request,/latitude=39\.23,39\.23&longitude=20\.03,20\.06&models=dwd_icon_global&run=2026-12-15T00:00&/);
  const input = action(quote);
  for (const edit of [{ consent:false },{ noncommercial:false },{ units:1 },{ initializedAt:run-hour },
    { token:"other" },{ request:quote.request+"&key=x" },{ url:"https://example.com" }])
    assert.ok("reason" in await trial.capture({ ...input,...edit },signal()));
  clock.now += 60000;
  assert.ok("reason" in await trial.capture(input,signal()));
  assert.deepEqual(calls,[]);
  assert.deepEqual(readdirSync(dir),[]);
});

test("one debit precedes one request, immutable binding, duplicate and restart refusal", async () => {
  const { owner,dir,calls,history } = setup();
  const trial = singleRunCapture(owner);
  const input = action(trial.quote());
  const [result,duplicate] = await Promise.all([trial.capture(input,signal()),trial.capture(input,signal())]);
  assert.ok("sha256" in result);
  assert.equal(result.routeEligible,false);
  assert.equal(result.gustGap,true);
  assert.equal(result.publishedAt,null);
  assert.ok(!JSON.stringify(result).includes("hourly_units"));
  assert.equal(result.receivedAt-result.retrievedAt,123);
  const row:RunReceipt = JSON.parse(readFileSync(join(dir,"receipt.json"),"utf8"));
  assert.equal(row.raw,raw);
  const tuple = ["single-run-v1","synthetic-contract",input.request,row.retrievedAt,row.receivedAt,raw];
  assert.equal(result.sha256,createHash("sha256").update(JSON.stringify(tuple)).digest("hex"));
  assert.ok("reason" in duplicate);
  assert.deepEqual(calls,[input.request]);
  assert.equal(history().length,1);
  const restarted = weatherBudget(join(dir,"desktop-weather-budget.json"));
  assert.equal(singleRunCapture({ ...owner,ledger:restarted }).quote().reason,"already-reserved");
});

test("quota is rechecked and HTTP 429 extends the same ledger backoff", async () => {
  const { owner,calls,history } = setup();
  const trial = singleRunCapture(owner);
  const input = action(trial.quote());
  owner.ledger(598);
  assert.deepEqual(await trial.capture(input,signal()),{ reason:"quota",routeEligible:false });
  assert.equal(history().length,1);
  assert.equal(calls.length,0);
  const second = setup();
  second.owner.now = Date.now;
  const limited = singleRunCapture({ ...second.owner,transport:async url => response(String(url),"",429) });
  const start = Date.now();
  assert.deepEqual(await attempt(limited),{ reason:"provider-backoff",routeEligible:false });
  assert.ok(second.owner.ledger(2,0,true).providerUntil >= start+2*hour);
  assert.equal(second.history().length,1);
});

test("failures keep their reservation and never write unusable responses or retry", async () => {
  for (const send of [
    () => { throw Error("offline"); }, () => response("https://example.com"),
    (url:string) => response(url,"",302), (url:string) => response(url,"{"),
    (url:string) => response(url," ".repeat(512*1024)+raw),
    (url:string) => response(url,raw.replace("unixtime","unexpected")),
  ]) {
    const { owner,history } = setup();
    let count = 0;
    const trial = singleRunCapture({ ...owner,transport:async url => { count++; return send(String(url)); } });
    assert.ok("reason" in await attempt(trial));
    assert.equal(history().length,1);
    assert.equal(count,1);
    assert.equal(owner.policy.store.occupied(),false);
    assert.equal(trial.quote().reason,"already-reserved");
  }
  const { owner,history } = setup();
  owner.policy.store.writeOnce = async () => { throw Error("full"); };
  assert.deepEqual(await attempt(singleRunCapture(owner)),{ reason:"storage-failed",routeEligible:false });
  assert.equal(history().length,1);
});

test("abort before dispatch costs nothing, cancellation and timeout after dispatch keep the debit", async (t:TestContext) => {
  const { owner,dir,history } = setup();
  const pending:typeof fetch = () => new Promise(() => {});
  const trial = singleRunCapture({ ...owner,transport:pending });
  const input = action(trial.quote());
  await trial.capture(input,AbortSignal.abort());
  assert.deepEqual(readdirSync(dir),[]);
  const controller = new AbortController();
  const result = trial.capture(input,controller.signal);
  controller.abort();
  assert.deepEqual(await result,{ reason:"cancelled",routeEligible:false });
  assert.equal(history().length,1);
  const another = setup();
  const deadline = new AbortController();
  t.mock.method(AbortSignal,"timeout",(ms:number) => { assert.equal(ms,15000); return deadline.signal; });
  const waiting = attempt(singleRunCapture({ ...another.owner,transport:pending }));
  deadline.abort();
  assert.deepEqual(await waiting,{ reason:"timeout",routeEligible:false });
  assert.equal(another.history().length,1);
});

test("the verification slot is bounded and refuses replacement before any new debit", async () => {
  const { owner,dir } = setup();
  const store = verificationFile(dir);
  assert.equal(store.occupied(),false);
  assert.deepEqual(readdirSync(dir),[]);
  const row:RunReceipt = { basis:"synthetic-contract",request:"test",raw,receivedAt:run,retrievedAt:run,sha256:"test" };
  await assert.rejects(store.writeOnce({ ...row,raw:"x".repeat(1100000) }));
  assert.equal(store.occupied(),false);
  await store.writeOnce(row);
  await assert.rejects(verificationFile(dir).writeOnce({ ...row,raw:"changed" }));
  assert.deepEqual(JSON.parse(readFileSync(join(dir,"voyage-weather","single-run-v1.json"),"utf8")),{ version:1,receipt:row });
  assert.equal(singleRunCapture({ ...owner,policy:{ ...owner.policy,store } }).quote().reason,"storage-unavailable");
  assert.deepEqual(readdirSync(dir),["voyage-weather"]);
});

test("shared service restricts both actions to loopback and preserves legacy budget semantics", async () => {
  const { owner,dir,calls } = setup();
  const cache = join(dir,"voyage-weather","playback-v1");
  mkdirSync(cache,{ recursive:true });
  writeFileSync(join(cache,"untouched.json"),"untouched");
  const handler = weatherService({ enabled:true,dataDir:dir,port:() => 4180,
    transport:owner.transport,now:owner.now,online:owner.online,singleRunPolicy:owner.policy });
  const post = (name:string,body:unknown,host = "127.0.0.1",service = handler) => new Promise<any>(resolve => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
      method:"POST",url:"/voyage-weather/"+name,socket:{ remoteAddress:host,localPort:4180 },
      headers:{ host:"localhost:4180",origin:"http://localhost:4180","content-type":"application/json","x-voyage-weather":"1" },
    });
    let status:number;
    service(req,Object.assign(new EventEmitter(),{
      writeHead(code:number) { status = code; },end(text:string) { resolve({ status,...JSON.parse(text) }); },
    }));
  });
  for (const name of ["single-run-quote","single-run-capture"])
    assert.equal((await post(name,{},"192.168.0.2")).status,403);
  const disabled = weatherService({ enabled:true,dataDir:dir,port:() => 4180,transport:owner.transport,online:owner.online });
  const closed = await post("single-run-quote",{},"127.0.0.1",disabled);
  assert.equal(closed.reason,"disabled");
  assert.equal(closed.token,null);
  assert.equal((await post("single-run-capture",{ enabled:true,consent:true },"127.0.0.1",disabled)).reason,"disabled");
  assert.equal(calls.length,0);
  const before = await post("budget",{ units:2 });
  const quote = await post("single-run-quote",{});
  assert.equal(quote.status,200);
  assert.equal(quote.budget.allowances[0].remaining,before.budget.allowances[0].remaining);
  const result = await post("single-run-capture",action(quote));
  assert.equal(result.cells.length,2);
  const saved = JSON.parse(readFileSync(join(dir,"voyage-weather","single-run-v1.json"),"utf8"));
  assert.equal(saved.version,1);
  assert.equal(saved.receipt.sha256,result.sha256);
  assert.equal(saved.receipt.raw,raw);
  assert.deepEqual(readdirSync(cache),["untouched.json"]);
  assert.equal(readFileSync(join(cache,"untouched.json"),"utf8"),"untouched");
  assert.deepEqual(readdirSync(join(dir,"voyage-weather")).sort(),["playback-v1","single-run-v1.json"]);
  assert.equal(calls.length,1);
  assert.equal((await post("budget",{ units:2 })).budget.allowances[0].remaining,before.budget.allowances[0].remaining-2);
});
