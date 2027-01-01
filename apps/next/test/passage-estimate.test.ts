import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { fixture } from "../src/passage-weather/fixture.js";
import { expectedSources } from "../src/passage-weather/index.js";
import { hour, readCohort } from "../src/passage-weather/cohort.js";
import { corridorOf, demandForRoute, estimate } from "../src/passage-weather/estimate.js";
import { flexible } from "../src/passage-timing/schedule.js";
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

test("demand follows detours and ordered points, with finite edge and horizon bounds",()=>{
  const detour = corridorOf(frame,"revision",[{id:"via",places:[[25.22,37.22],[25.32,37.25],[25.22,37.28]]}]);
  assert.ok(detour.points.length>2 && detour.edges.length>2);
  assert.ok(demandForRoute(detour,now,bounds,null).last>demand.last);
  assert.throws(()=>demandForRoute(detour,now,{...bounds,latestDeparture:now+80*hour},null));
  assert.throws(()=>corridorOf(frame,"v",[{id:"far",places:[[25,37],[25,39]]}]));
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
    acquire:async()=>{calls++;rows.push(saved());return {now:Date.now(),outcome:"download",message:"",cost:{units:4,ensemble:false,replay:false,omitted:false}};},
  });
  const signal = new AbortController().signal;
  const quote = await check(demand,signal);
  assert.ok(quote?.token);
  assert.equal(await check({...demand,revision:"other"},signal,quote.token),null);
  blocked=true;
  assert.equal((await check(demand,signal,quote.token))?.token,null);
  assert.equal(calls,0);
  blocked=false;
  const token=(await check(demand,signal))!.token!;
  assert.ok((await check(demand,signal,token))?.cohort);
  assert.equal(await check(demand,signal,token),null);
  assert.equal(calls,1);
  assert.equal((await routeWeather(load)(demand,signal))?.cohort?.id,id);
});
