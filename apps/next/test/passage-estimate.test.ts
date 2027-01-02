import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SNAPSHOT, useLand } from "../src/passage-geography/land.js";
import { mount } from "../src/view.js";
import { supplied } from "./helpers.js";
import { parseHTML } from "linkedom";
import { resolveLocal, validity } from "../src/passage-weather/reuse.js";
import { forecastPanel } from "../src/passage-weather/panel.js";
import { fixture } from "../src/passage-weather/fixture.js";
import { expectedSources } from "../src/passage-weather/index.js";
import { hour, readCohort } from "../src/passage-weather/cohort.js";
import { corridorOf, demandForRoute, estimate } from "../src/passage-weather/estimate.js";
import { flexible } from "../src/passage-timing/schedule.js";
import { archiveService } from "../server/weather/archive-service.js";
import { routeWeather } from "../server/weather/route.js";
import { practiceDraft } from "../src/passage-draft/index.js";

const now = Math.floor(Date.now()/hour)*hour;
const frame = {
  project: ([x,y]:readonly number[]) => [(x!-25)*89000,(y!-37)*111000] as const,
  geographic: ([x,y]:readonly number[]) => [25+x!/89000,37+y!/111000] as const,
};
const route = corridorOf(frame,"v1",[{id:"one",places:[[25.22,37.22],[25.22,37.28]]}]);
const bounds = { ...flexible, earliestDeparture:now+hour, latestDeparture:now+4*hour };
const demand = demandForRoute(route,now,bounds,null);
const id = "02345678-0000-4000-8000-000000000001";
const criteria = practiceDraft(now).criteria;
const open = () => true;
function saved() {
  const sources = expectedSources(route.points);
  const primary = JSON.parse(JSON.parse(fixture().snapshot.raw).primary);
  delete primary.simulatedBench;
  delete primary.currents;
  delete primary.currentSource;
  primary.retrieved = now;
  primary.windSource = sources.wind;
  primary.waveSource = sources.waves;
  for (const layer of ["wind","waves"]) {
    const { fixture: _meta, run_id, ...cell } = primary[layer][0];
    for (const k in cell.hourly) {
      const pair = cell.hourly[k];
      cell.hourly[k] = Array.from({length:14},(_,i) => k === "time" ? (now+i*hour)/1000 :
        k === "wave_direction" ? i%2 ? 350 : 10 : k === "wind_speed_10m" ? 7+i : pair[i%2]);
    }
    primary[layer] = route.points.map((p,i) => ({...cell,...p,location_id:i}));
  }
  const raw = JSON.stringify({origin:"open-meteo/icon_global/v1",key:JSON.stringify([route.points,false,false]),primary:JSON.stringify(primary)});
  return {id,raw,retrieved:now,version:1,sha256:createHash("sha256").update(raw).digest("hex")};
}


test("nearby route uses one supported acquisition without playback, mixing or expiry extension",async()=>{
  const edited = corridorOf(frame,"v2",[{id:"near",places:[[25.225,37.22],[25.225,37.28]]}]);
  const d = {...demandForRoute(edited,now,bounds,null),local:true as const};
  const signal = new AbortController().signal;
  const check = routeWeather(async()=>[saved()],{} as never);
  const local = await check(d,signal);
  assert.equal(local?.units,0);
  assert.equal(await check({...d,validityHours:7},signal),null);
  const c=local!.nearby![0]!;
  assert.equal(c.pairs.length,2);
  assert.equal(await readCohort(saved(),{...d,validityHours:1},now+hour),null);
  const other=structuredClone(c);
  other.retrieved++;
  other.expiresAt++;
  for (const pair of other.pairs) pair.wind.returned.longitude+=1;
  const at=c.assessedAt+1;
  const best=resolveLocal(edited,[other,c],at,6,bounds,criteria,open)!;
  assert.equal(best.cohort,c);
  assert.ok(best.samples.some(s=>s.estimate));
  const split=structuredClone(c);
  for (const pair of split.pairs) pair.waves.returned.longitude+=1;
  const partial=resolveLocal(edited,[other,split],at,6,bounds,criteria,open)!;
  assert.ok(partial.missing);
  assert.equal(partial.samples.some(s=>s.estimate),false);
  assert.equal(validity(c,6,at-1,at),"Clock changed");
  assert.equal(validity(c,6,now+6*hour,at),"Expired forecast");
  assert.equal(resolveLocal(edited,[c],now+hour,1,bounds,criteria,open),null);
});

test("view changes detect newer local evidence without replacing examined options, lower validity retains only stale timings",async t=>{
  let time=now+1000;
  t.mock.method(Date,"now",()=>time);
  const {document}=parseHTML('<html><body><div id="weather-status"></div><section></section></body></html>');
  const host=document.querySelector("section")!;
  const badge=document.getElementById("weather-status")!;
  const c=(await readCohort(saved(),demand,time))!;
  const rows=[c];
  let probes=0;
  const panel=forecastPanel<number>(host,{list:async()=>assert.fail(),hour:async()=>null,passage:async d=>{
    assert.equal(d.local,true);
    probes++;
    return {nearby:rows,cohort:null,message:"",units:0,first:now,last:now+hour,until:now+hour,covered:2,token:null};
  }},()=>{},()=>{});
  t.after(()=>panel.reset());
  const read=(page:string)=>panel.read("a",{...bounds,earliestDeparture:now+3*hour},async()=>({
    route,criteria,water:async()=>open,project:v=>v.cohort.retrieved}),page);
  const wait=()=>new Promise(resolve=>setImmediate(resolve));
  read("map");
  host.querySelector("button")!.click();
  await wait();
  assert.equal(read("map"),now);
  assert.equal(probes,1);
  assert.ok(!host.textContent!.includes(c.sha256.slice(0,10)));
  assert.ok(badge.querySelector("details details")!.textContent!.includes(c.sha256));
  time+=60000;
  rows.push({...c,retrieved:time,expiresAt:time+6*hour,assessedAt:time,sha256:"1".repeat(64)});
  assert.equal(read("compare"),now);
  await wait();
  assert.equal(badge.querySelector("button")!.hidden,false);
  assert.equal(read("simulate"),now);
  badge.querySelector("button")!.click();
  await wait();
  assert.equal(read("simulate"),time);
  time+=hour;
  panel.setValidity(1);
  assert.equal(read("map"),null);
  assert.equal(panel.marks().length,0);
  assert.match(badge.textContent!,/Expired forecast.*Previous estimates only/);
  panel.setValidity(6);
  assert.equal(read("map"),null);
});

test("partial support preserves markers through denied acquisition and quotes only the fixed path",async t=>{
  const extended=corridorOf(frame,"long",[
    {id:"fixed",places:[[25.22,37.22],[25.22,37.54]]},
    {id:"detour",places:[[25.22,37.22],[25.30,37.38],[25.22,37.54]]},
  ]);
  assert.ok(extended.points.length>extended.fixedCount);
  const c=(await readCohort(saved(),demand,Date.now()))!;
  const {document}=parseHTML("<html><body><section></section></body></html>");
  const host=document.querySelector("section")!;
  const calls:string[]=[];
  const panel=forecastPanel<number>(host,{list:async()=>[],hour:async()=>null,passage:async (d,_signal,token)=>{
    const base={cohort:null,units:0,first:now,last:now+hour,until:Date.now()+60000,covered:1,token:null,message:""};
    calls.push(d.local?"local":token??"quote");
    if (d.local) return {...base,nearby:[c]};
    assert.deepEqual(d.points,extended.points.slice(0,extended.fixedCount));
    if (token) throw Error("denied");
    return {...base,token:"once",units:d.points.length*2};
  }},()=>{},()=>{});
  t.after(()=>panel.reset());
  panel.read("a",bounds,async()=>({route:extended,criteria,water:async()=>open,project:()=>1}));
  host.querySelector("button")!.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["local","quote"]);
  assert.ok(panel.marks().length);
  [...host.querySelectorAll("button")].find(b=>b.textContent!.includes("Confirm"))!.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["local","quote","local","once"]);
  assert.match(host.textContent!,/Showing local points/);
  assert.ok(panel.marks().length);
});

test("actual point adapter binds a single receipt, preserves unknowns and retimes each strategy",async () => {
  const row = saved();
  assert.equal(await readCohort({...row,sha256:"0".repeat(64)},demand,now),null);
  assert.equal(await readCohort(row,demand,now+6*hour),null);
  assert.equal(await readCohort(row,{...demand,archive:"other"},now),null);
  const cohort = (await readCohort(row,demand,now))!;
  const result = estimate(route,cohort,now,bounds,criteria,open);
  assert.equal(result.routeEligible,false);
  assert.equal(result.search.vintage?.issuedAt,null);
  assert.equal(new Set(result.samples.map(s=>s.id)).size,12);
  const sailing = result.samples.filter(s=>s.strategy==="reef-on-way");
  assert.ok(sailing.every(s=>s.estimate && s.unknown.includes("Gust") && s.unknown.includes("Wave period")));
  assert.notEqual(sailing[0]!.estimate!.durationH,sailing.at(-1)!.estimate!.durationH);
  assert.equal(sailing[0]!.steps[0]!.waveFromDeg,0);
  assert.throws(()=>estimate(route,cohort,now+6*hour,bounds,criteria,open));
  assert.equal(estimate(route,cohort,now,bounds,criteria,()=>false).samples.length,0);
  const changed = estimate({...route,revision:"v2"},cohort,now,bounds,criteria,open);
  assert.notEqual(result.samples[0]!.id,changed.samples[0]!.id);
  for (const pair of cohort.pairs) pair.valid.splice(2,1);
  assert.ok(!estimate(route,cohort,now,bounds,criteria,open).search.departures.includes(now+hour));
});

test("gaps during a crossing leave partial steps and never an arrival, including on replay",async()=>{
  const row=saved();
  const c=(await readCohort(row,{ ...demand,archive:id },now+9*hour))!;
  const late={ ...bounds, earliestDeparture:now+hour+59*60000 };
  for (const pair of c.pairs) {
    const data=pair.wind.fields.find(f=>f.name==="wind_speed_10m")!;
    data.values[3]=null;
  }
  const trial=estimate(route,c,now+9*hour,late,criteria,open);
  assert.equal(trial.cohort.historical,true);
  assert.equal(trial.asOf,now);
  const start=trial.samples.filter(s=>s.departure===late.earliestDeparture);
  assert.ok(start.some(s=>s.steps.length===1 && s.failure?.reason==="forecast-gap"));
  assert.ok(start.every(s=>!s.estimate));
  for (const pair of c.pairs) pair.waves.returned.latitude += 1;
  assert.equal(estimate(route,c,now+9*hour,late,criteria,open).samples.length,0);
});

test("overlapping cells can split a span but cannot bridge distance, land or missing time",async()=>{
  const cohort=(await readCohort(saved(),demand,now))!;
  const [a,b]=cohort.pairs;
  a!.wind.returned.latitude=37.16;
  b!.wind.returned.latitude=37.34;
  const before=JSON.stringify(route);
  const result=estimate(route,cohort,now,bounds,criteria,open);
  assert.equal(result.splits,1);
  assert.equal(result.used.size,2);
  assert.equal(result.gaps.length,0);
  const motor=result.samples.find(s=>s.strategy==="bare")!;
  assert.ok(motor.estimate);
  assert.deepEqual(motor.steps[0]!.end,motor.steps[1]!.start);
  assert.equal(JSON.stringify(route),before);
  const blocked=estimate(route,cohort,now,bounds,criteria,(_,p)=>p[1]!==37.34);
  assert.equal(blocked.splits,0);
  assert.ok(!blocked.samples.some(s=>s.estimate));
  const apart=structuredClone(cohort);
  apart.pairs[1]!.wind.returned.latitude=37.38;
  const gap=estimate(route,apart,now,bounds,criteria,open);
  assert.equal(gap.splits,0);
  assert.match(gap.gaps[0]!,/Wind point .*maximum 12 km/);
  b!.wind.fields.find(f=>f.name==="wind_speed_10m")!.values[1]=null;
  const noTime=estimate(route,cohort,now,bounds,criteria,open);
  assert.ok(noTime.samples.some(s=>s.strategy==="bare" && s.steps.length===1 && !s.estimate));
});

test("demand follows detours and ordered points, with finite edge and horizon bounds",()=>{
  const detour = corridorOf(frame,"revision",[{id:"via",places:[[25.22,37.22],[25.32,37.25],[25.22,37.28]]}]);
  assert.ok(detour.points.length>2 && detour.edges.length>2);
  assert.ok(demandForRoute(detour,now,bounds,null).last>demand.last);
  assert.throws(()=>demandForRoute(detour,now,{...bounds,latestDeparture:now+80*hour},null));
  assert.throws(()=>corridorOf(frame,"v",[{id:"far",places:[[25,37],[25,39]]}]));
});

test("the panel waits for selection, clears a result on edits and ignores cancelled reads",async()=>{
  const {document}=parseHTML("<body><section></section></body>") as unknown as { document:Document };
  const host=document.querySelector("section")!;
  const entry={id,retrieved:now,expiresAt:now+6*hour,bounds:[25,37,26,38] as const,hours:[now]};
  const cohort=(await readCohort(saved(),{...demand,archive:id},now))!;
  let count=0;
  let release:()=>void=()=>{};
  const pending=new Promise<void>(resolve=>{release=resolve;});
  let wait=false;
  const panel=forecastPanel<number>(host,{
    list:async()=>[entry],hour:async()=>null,passage:async (d,_signal,token)=>{
      count++;
      assert.equal(token,undefined);
      assert.equal(d.archive,id);
      if (wait) await pending;
      return {cohort,message:"",units:0,first:now,last:now+hour,until:now+hour,covered:2,token:null};
    },
  },()=>{},()=>{});
  const read=(key:string)=>panel.read(key,bounds,async()=>({route,criteria,water:async()=>open,project:v=>v.samples.length}));
  const choose=async()=>{
    host.querySelectorAll("button")[1]!.click();
    await new Promise(resolve=>setImmediate(resolve));
    [...host.querySelectorAll("button")].at(-1)!.click();
    await new Promise(resolve=>setImmediate(resolve));
  };
  assert.equal(read("a"),null);
  assert.equal(count,0);
  await choose();
  assert.match(host.textContent!,/Retrospective/);
  assert.equal(read("a"),12);
  assert.ok(panel.marks().length);
  assert.equal(read("b"),null);
  assert.equal(panel.marks().length,0);
  for (const pair of cohort.pairs) pair.wind.returned.latitude+=.2;
  await choose();
  assert.equal(read("b"),null);
  assert.match(host.textContent!,/No passage estimate.*Wind point/);
  assert.match(panel.credit(),/Retrospective/);
  assert.ok(panel.marks().length>0);
  assert.equal(read("next"),null);
  assert.equal(panel.marks().length,0);
  wait=true;
  await choose();
  assert.equal(count,3);
  assert.equal(read("c"),null);
  release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(read("c"),null);
  assert.doesNotMatch(host.textContent!,/Retrospective/);
});

test("Map, Compare and Simulate share one retrospective estimate until the route changes",async t=>{
  // Deliberately empty test coastline. No dependency on real cells, snapshots or provider.
  useLand(async(x,y)=>["sailboat-land-1",SNAPSHOT,x,y,0,createHash("sha256").update("").digest("hex")].join(" ")+"\n");
  t.after(()=>useLand(null));
  const {document}=parseHTML(readFileSync(new URL("../index.html",import.meta.url),"utf8")) as unknown as { document:Document };
  const entry={id,retrieved:now,expiresAt:now+6*hour,bounds:[25,37,26,38] as const,hours:[now]};
  const check=routeWeather(async()=>[saved()]);
  mount(document,[supplied("settled-anchorage")],{send(){},listen(){}},()=>{},{
    archive:{list:async()=>[entry],hour:async()=>null,passage:async (d,signal)=>{
      assert.equal(d.archive,id);
      return (await check(d,signal))!;
    }},
  });
  const get=(id:string)=>document.getElementById(id)!;
  const panel=get("route-forecast");
  get("page-plan").click();
  get("route-example").click();
  panel.querySelector<HTMLButtonElement>("details button")!.click();
  await new Promise(resolve=>setImmediate(resolve));
  [...panel.querySelectorAll("button")].at(-1)!.click();
  for(let n=0;n<150 && get("timeline").hidden;n++) await new Promise(resolve=>setTimeout(resolve,10));
  assert.match(panel.textContent!,/Retrospective/);
  assert.ok(get("timeline-chosen").querySelectorAll(".option").length>=3);
  get("view-compare").click();
  for(const i of [0,1]) (get("compare-which").children[i] as HTMLElement).click();
  assert.match(get("compare-rows").textContent!,/gust, wave period/i);
  assert.match(get("routes-basis").textContent!,/zero current/);
  const leave=get("compare-when-0").textContent;
  get("compare-later-0").click();
  assert.notEqual(get("compare-when-0").textContent,leave);
  get("view-simulate").click();
  assert.match(get("inspect-basis").textContent!,/Retrospective/);
  assert.match(get("inspect-summary").textContent!,/Retrospective/);
  assert.match(get("inspect-credit").textContent!,/Open-Meteo/);
  assert.doesNotMatch(get("inspect-credit").textContent!,/Simulated/);
  get("inspect-later").click();
  assert.match(get("inspect-at").textContent!,/markers .*UTC/);
  get("view-map").click();
  get("explore-clear").click();
  assert.ok(panel.hidden && get("timeline").hidden);
  assert.doesNotMatch(panel.textContent!,/Retrospective/);
});

test("route endpoints are loopback-only, reject cross-origin requests and never expose the raw receipt",async()=>{
  const handle=archiveService(async()=>[saved()]);
  async function ask(headers={},path="check",remoteAddress="127.0.0.1",body=JSON.stringify(demand)) {
    const res={ statusCode:200,text:"",setHeader(){},once(){},end(text=""){this.text=text;} };
    await handle({ url:"/weather-archive/route/"+path,method:"POST",
      socket:{remoteAddress,localPort:5180},headers:{host:"127.0.0.1:5180",origin:"http://127.0.0.1:5180",
        "content-type":"application/json","sec-fetch-site":"same-origin",...headers},
      setEncoding(){},async *[Symbol.asyncIterator](){yield body;} } as never,res as never,()=>assert.fail());
    return res;
  }
  assert.equal((await ask({},"check","192.168.1.1")).statusCode,403);
  assert.equal((await ask({origin:"https://other.invalid"})).statusCode,403);
  assert.equal((await ask({"x-forwarded-host":"localhost"})).statusCode,403);
  assert.equal((await ask({},"obtain")).statusCode,403);
  assert.equal((await ask({},"check",undefined,"x".repeat(8193))).statusCode,413);
  const local=await ask();
  assert.equal(JSON.parse(local.text).cohort.routeEligible,false);
  assert.doesNotMatch(local.text,/windSource|https:|primary|raw/);
});

test("quote only, stale consent, backoff, single dispatch and offline restart",async () => {
  const rows: ReturnType<typeof saved>[] = [];
  let calls = 0, blocked = false;
  const load = async () => rows;
  const check = routeWeather(load,{
    access:async()=>({version:1,service:"playback",role:"owner",read:true,download:true,now:Date.now()}),
    quote:async()=>({now:Date.now(),cost:{units:4,ensemble:false,replay:false,omitted:false},
      coverage:{covered:0,matches:[],reason:"",unavailable:false},
      budget:{units:4,now:Date.now(),allowances:[],binding:[],admissibleAt:Date.now(),providerUntil:blocked ? Date.now()+hour : null}}),
    read:async()=>{throw Error("unexpected");},
    acquire:async()=>{calls++;const row=saved();rows.push(row);return {now:Date.now(),snapshot:{...row,used:now,saved:true},outcome:"download",message:"",cost:{units:4,ensemble:false,replay:false,omitted:false}};},
  });
  const signal = new AbortController().signal;
  await assert.rejects(check(demand,AbortSignal.abort()),{name:"AbortError"});
  const quote = await check(demand,signal);
  assert.ok(quote?.token);
  assert.equal(await check({...demand,revision:"other"},signal,quote.token),null);
  blocked=true;
  assert.equal((await check(demand,signal,quote.token))?.token,null);
  assert.equal(calls,0);
  blocked=false;
  const token=(await check(demand,signal))!.token!;
  assert.equal((await check({...demand,local:true},signal))?.token,null);
  assert.equal(await check({...demand,validityHours:1},signal,token),null);
  const responses = await Promise.all([check(demand,signal,token),check(demand,signal,token)]);
  assert.equal(responses.filter(r=>r?.cohort).length,1);
  assert.equal(await check(demand,signal,token),null);
  assert.equal(calls,1);
  assert.equal((await routeWeather(load)(demand,signal))?.cohort?.id,id);
});
