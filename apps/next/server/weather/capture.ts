import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectWindRun, windRequest, type RunReceipt } from "../../src/passage-weather/single-run.js";
import type { Budget } from "../../../web/src/voyage-weather-contract.js";

const hour = 3600000;
const initializedAt = Date.UTC(2026,11,15);
const points = [20.03,20.06].map(longitude => ({ longitude,latitude:39.23 }));
const request = windRequest(initializedAt,points);
const first = initializedAt+78*hour, last = initializedAt+81*hour;
const units = 2, maxBytes = 512*1024, timeoutMs = 15000;
// One reservation identity across restarts for this one fixed experiment.
const reservation = "bb9514cc-3a93-40f3-afbf-943c15db1512";
const fixed = { request,initializedAt,first,last,units,maxBytes,timeoutMs,
  historical:true,routeEligible:false as const,attribution:"Open-Meteo / DWD ICON · CC BY 4.0" };

type Ledger = {
  (units:number,cooldown?:number,quoteOnly?:boolean,id?:string): unknown;
  known(id:string):boolean;
};
export type VerificationStore = {
  occupied():boolean;
  writeOnce(receipt:Readonly<RunReceipt>):Promise<void>;
};
/** One non-evicting receipt beside playback-v1. Never create anything on quote.
 * A hard link publishes the flushed bytes atomically and refuses any existing
 * destination, including another writer's receipt. No overwrite fallback. */
export function verificationFile(dataDir:string):VerificationStore {
  const dir = join(dataDir,"voyage-weather");
  const file = join(dir,"single-run-v1.json");
  function occupied() {
    const parent = lstatSync(dir,{ throwIfNoEntry:false });
    return !!parent && (!parent.isDirectory() || !!lstatSync(file,{ throwIfNoEntry:false }));
  }
  return { occupied, async writeOnce(receipt) {
    const bytes = Buffer.from(JSON.stringify({ version:1,receipt }));
    // Escaping a JSON response string can double its size inside the envelope.
    if (bytes.length > 2*maxBytes+4096 || occupied()) throw Error("Verification slot unavailable");
    mkdirSync(dir,{ recursive:true });
    if (occupied()) throw Error("Verification slot unavailable");
    const temp = join(dir,"."+randomUUID()+".tmp");
    const fd = openSync(temp,"wx",0o600);
    try {
      try { writeFileSync(fd,bytes); fsyncSync(fd); }
      finally { closeSync(fd); }
      linkSync(temp,file);
    } finally { unlinkSync(temp); }
  } };
}
export type CapturePolicy = { enabled:boolean; noncommercial:boolean; basis:RunReceipt["basis"] };
type Owner = {
  ledger:Ledger;
  transport:typeof fetch;
  now:()=>number;
  online:()=>boolean;
  // Trusted service configuration only. No request parameter enables this.
  policy?: CapturePolicy & { store:VerificationStore };
};

async function read(response:Response, signal:AbortSignal) {
  if (!response.body || Number(response.headers.get("content-length")) > maxBytes ||
      !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) throw Error();
  const reader = response.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done,value } = await reader.read();
      if (done) break;
      if (length+value.byteLength > maxBytes) throw Error();
      bytes.set(value,length);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  // Preserve BOMs rather than silently dropping bytes from the digest.
  return new TextDecoder("utf-8",{ fatal:true,ignoreBOM:true }).decode(bytes.subarray(0,length));
}

const stopped = (reason:string) => ({ routeEligible:false as const,reason });

/** Construct once inside the enabled playback service. No standalone writer. */
export function singleRunCapture({ ledger,transport,now,online,policy }:Owner) {
  let offer:{ token:string; at:number } | undefined;
  let spent = false;
  function check(budget:Budget) {
    if (policy?.enabled !== true) return "disabled";
    if (policy.basis !== "recorded" && policy.basis !== "synthetic-contract") return "invalid-basis";
    if (policy.basis === "synthetic-contract" && transport === globalThis.fetch) return "disabled";
    if (policy.noncommercial !== true) return "entitlement-required";
    if (spent || ledger.known(reservation)) return "already-reserved";
    if (!policy.store || policy.store.occupied()) return "storage-unavailable";
    if (!online()) return "offline";
    if (budget.providerUntil !== null && budget.providerUntil > budget.now) return "provider-backoff";
    if (budget.units !== units || !Number.isSafeInteger(budget.admissibleAt) ||
        budget.admissibleAt === null || budget.admissibleAt > budget.now) return "quota";
    return null;
  }

  function quote() {
    offer = undefined;
    try {
      const budget = ledger(units,0,true) as Budget;
      const reason = check(budget);
      if (!reason) offer = { token:randomUUID(),at:now() };
      return { ...fixed,budget,reason,token:offer?.token ?? null,expiresAt:offer ? offer.at+60000 : null };
    } catch { return { ...fixed,budget:null,reason:"preflight-unavailable",token:null,expiresAt:null }; }
  }

  async function capture(input:Record<string,unknown>, cancel:AbortSignal) {
    if (policy?.enabled !== true) return stopped("disabled");
    if (input.consent !== true || input.noncommercial !== true) return stopped("consent-required");
    if (!offer || input.token !== offer.token || input.request !== request || input.units !== units ||
        input.initializedAt !== initializedAt || Object.keys(input).length !== 6 ||
        now() < offer.at || now()-offer.at >= 60000) return stopped("quote-mismatch");
    if (cancel.aborted) return stopped("cancelled");
    offer = undefined;
    try {
      const reason = check(ledger(units,0,true) as Budget);
      if (reason) return stopped(reason);
      if (ledger(units,0,false,reservation) !== "") return stopped("reservation-denied");
      spent = true;
    } catch { return stopped("reservation-failed"); }

    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([cancel,deadline]);
    const retrievedAt = now();
    const aborted = new Promise<never>((_,reject) => {
      signal.addEventListener("abort",() => reject(signal.reason),{ once:true });
    });
    let response:Response | undefined;
    try {
      signal.throwIfAborted();
      response = await Promise.race([transport(request,{ method:"GET",redirect:"error",signal,
        credentials:"omit",cache:"no-store" }),aborted]);
      if (response.redirected || response.url !== request) return stopped("unexpected-source");
      if (response.status === 429) {
        const retry = response.headers.get("retry-after") ?? "";
        const at = now();
        const until = /^\d+$/.test(retry) ? at+Number(retry)*1000 : Date.parse(retry);
        ledger(0,Math.max(at+hour,Number.isSafeInteger(until) ? until : 0));
        return stopped("provider-backoff");
      }
      if (response.status !== 200) return stopped("provider-refused");
      const raw = await Promise.race([read(response,signal),aborted]);
      const receivedAt = now();
      const { basis } = policy;
      const payload = JSON.stringify(["single-run-v1",basis,request,retrievedAt,receivedAt,raw]);
      const sha256 = createHash("sha256").update(payload).digest("hex");
      const receipt = Object.freeze({ basis,request,retrievedAt,receivedAt,raw,sha256 });
      const result = await inspectWindRun(receipt,{ initializedAt,first,last,points,now:receivedAt });
      signal.throwIfAborted();
      if (result.status !== "wind-diagnostic") return stopped(result.reasons[0]!);
      try { await policy.store.writeOnce(receipt); }
      catch { return stopped("storage-failed"); }
      return { ...fixed,basis,sha256,retrievedAt,receivedAt,reasons:result.reasons,publishedAt:result.publishedAt,
        windGap:result.windGap,gustGap:result.gustGap,
        cells:result.cells.map(({ returned,samples }) => ({ returned,hours:samples.length })) };
    } catch {
      return stopped(cancel.aborted ? "cancelled" : deadline.aborted ? "timeout" : "capture-failed");
    } finally { void response?.body?.cancel().catch(() => {}); }
  }
  return { quote,capture };
}
