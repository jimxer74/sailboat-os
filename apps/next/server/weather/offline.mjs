// Run from the repository root. Read only the existing playback archive.
// No listener, provider transport, ledger, disk writes or scenario access.
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { weatherSnapshots } from "../../../../scripts/weather-snapshots.mjs";
import { limits, evictions } from "../../../web/src/voyage-weather-cache.ts";
import { weatherEngine } from "../../../web/src/voyage-weather-engine.ts";
import { weatherSession } from "./index.ts";

const directory = resolve("data/voyage-weather/playback-v1");
if (!statSync(directory,{ throwIfNoEntry:false })?.isDirectory())
  throw Error("Run at the Windows checkout root with an existing playback-v1 archive");
const archive = weatherSnapshots(directory,{ limits,evictions });
const disabled = () => { throw Error("Offline inspection only"); };
const engine = weatherEngine({
  store: { list:archive.list, touch:async () => {}, add:disabled, supplement:disabled },
  ledger: Object.assign(disabled,{ record:() => {}, known:disabled }),
  request:disabled, online:() => false, now:Date.now, id:() => "offline",
});
const session = weatherSession({ quote:engine.quote, read:engine.read });
const first = Math.ceil(Date.now()/3600000)*3600000;
const result = await session.inspect({ mode:"actual-planning", first, last:first+24*3600000,
  origin:[20.075,39.2], destination:[20.285,39.2], marginM:150 });
console.log({
  archiveRows:(await archive.list()).length, damaged:archive.damaged,
  first:new Date(first), last:new Date(result.last), vertices:result.vertexCount, edges:result.edgeCount,
  covered:result.preflight.covered, cache:result.cache, estimatedUnits:result.preflight.cost.units,
  spent:0, routeEligible:result.routeEligible, reasons:result.reasons,
});
