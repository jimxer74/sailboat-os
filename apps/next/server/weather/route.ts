import { randomUUID } from "node:crypto";
import { playback, type Playback } from "./area.js";
import { hour, readCohort, type Demand, type Quote } from "../../src/passage-weather/cohort.js";
import type { Snapshot } from "../../src/passage-weather/index.js";

async function digest(raw: string) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw));
  return Buffer.from(bytes).toString("hex");
}

type Load = () => Promise<Required<Snapshot>[]>;
const integer = (n: number) => Number.isSafeInteger(n) && n > 0 && n % hour === 0;
export function validDemand(d: Demand) {
  return !!d && (d.local === undefined || d.local === true && d.archive === null) &&
    (d.validityHours === undefined || Number.isInteger(d.validityHours) && d.validityHours >= 1 && d.validityHours <= 6) &&
    typeof d.revision === "string" && d.revision.length > 0 && d.revision.length <= 2048 &&
    (d.archive === null || typeof d.archive === "string" && /^[a-f0-9-]{36}$/.test(d.archive)) &&
    integer(d.first) && integer(d.last) && d.last > d.first && d.last - d.first < 120 * hour &&
    Array.isArray(d.points) && d.points.length >= 2 && d.points.length <= 16 &&
    d.points.every(p => p && Number.isFinite(p.latitude) && Math.abs(p.latitude) < 70 &&
      Number.isFinite(p.longitude) && Math.abs(p.longitude) < 180 && Object.keys(p).length === 2) &&
    new Set(d.points.map(p => p.latitude + "/" + p.longitude)).size === d.points.length;
}

/** Single-use consent is bound to the exact local demand. The shared service
 * owns durable receipts, allowance, backoff, in-flight deduplication and cache. */
export function routeWeather(load: Load, service: Playback = playback) {
  let pending: { key: string; token: string; until: number; covered: number; first: number; known: number } | null = null;
  let busy = false;
  return async function check(d: Demand, signal: AbortSignal, token?: string): Promise<Quote | null> {
    signal.throwIfAborted();
    if (!validDemand(d) || busy) return null;
    const previous = pending;
    const key = JSON.stringify(d);
    const now = Date.now();
    if (token !== undefined && (!previous || previous.key !== key || previous.token !== token || previous.until <= now || d.archive)) return null;
    const first = Math.floor(now / (24 * hour)) * 24 * hour;
    const last = first + 119 * hour;
    const units = 2 * d.points.length;
    const until = Math.min(now + 60000, first + 24 * hour);
    const base = { first,last,until,units,token:null,covered:0,cohort:null };
    if (d.local) {
      // Local-only reads never change an outstanding quote or contact playback.
      if (token !== undefined) return null;
      const nearby = [];
      let expired = false;
      for (const row of (await load()).sort((a,b) => b.retrieved-a.retrieved)) {
        signal.throwIfAborted();
        const stale = now >= row.retrieved + (d.validityHours ?? 6)*hour;
        if (stale && expired) continue;
        const c = await readCohort(row,stale ? {...d,archive:row.id} : d,now);
        if (!c) continue;
        if (stale) expired = true;
        else nearby.push(c);
      }
      return { ...base,units:0,nearby,expired,message:"Local forecast coverage" };
    }
    pending = null;
    async function cached(id?: string): Promise<Quote | null> {
      for (const row of (await load()).sort((a,b) => b.retrieved - a.retrieved)) {
        signal.throwIfAborted();
        if (id && row.id !== id) continue;
        const cohort = await readCohort(row,d,Date.now());
        if (!cohort) continue;
        const covered = d.points.filter(p => cohort.pairs.some(c =>
          p.latitude === c.requested.latitude && p.longitude === c.requested.longitude)).length;
        if (!d.archive && covered !== d.points.length) continue;
        return { ...base, covered, units:0, cohort, message:d.archive ? "Retrospective replay only" : "Saved forecast · no download" };
      }
      return null;
    }
    const hit = await cached(d.archive ?? undefined);
    if (hit) return hit;
    if (d.archive) return { ...base, message:"This receipt has no compatible points near this route. Choose another receipt or check the route forecast." };
    if (d.first < first || d.last > last || d.first < now) return { ...base, message:"Choose future hours inside the five-day forecast." };
    const request = { points:d.points, currents:false, ensemble:false, window:true };
    signal.throwIfAborted();
    const access = await service.access();
    if (access.version !== 1 || access.service !== "playback" || access.role !== "owner" || !access.read || !access.download)
      return { ...base, message:"Local playback owner with download access required." };
    const { coverage, cost, budget, now: assessed } = await service.quote(request);
    signal.throwIfAborted();
    const { covered } = coverage;
    const clock = Date.now();
    const stop = (message:string) => ({...base,covered,message:"No download. " + message});
    if (coverage.unavailable) return stop("Local weather storage unavailable. Check playback on this computer.");
    const known = coverage.hit?.retrieved ?? 0;
    const limited = !!coverage.hit && Number.isSafeInteger(known) && known > 0 && clock >= known+(d.validityHours ?? 6)*hour;
    if (coverage.hit && !limited) return stop("The shared cache has a match but no verified route receipt. Try replaying a saved forecast.");
    if (cost.units !== units || cost.replay || cost.ensemble || cost.omitted)
      return stop("This request is outside the supported two-product batch. Try a shorter route.");
    if (!Number.isSafeInteger(assessed) || Math.abs(assessed - clock) > 60000 || clock >= until || d.first <= clock)
      return stop("The quote clock or departure changed. Check the route again.");
    if (budget && budget.providerUntil !== null && budget.providerUntil > clock)
      return stop("Provider requests are paused. Replay a saved forecast or check later.");
    if (!budget || budget.units !== units || budget.binding.length || !Number.isSafeInteger(budget.admissibleAt) ||
        budget.admissibleAt === null || budget.admissibleAt > clock)
      return stop("Shared weather allowance unavailable. Try fewer points or replay a saved forecast.");
    if (token === undefined) {
      const consent = randomUUID();
      pending = { key, token:consent, until, covered, first, known };
      return { ...base, covered, token:consent, message:"No single fresh acquisition covers all requests." };
    }
    if (!previous || previous.known !== known || previous.first !== first || previous.covered !== covered || previous.until <= clock || busy) return null;
    busy = true;
    try {
      const result = await service.acquire({ ...request, kind:"batch", known, maxUnits:units, id:token });
      signal.throwIfAborted();
      if (result.outcome === "download" || result.outcome === "newer") {
        const receipt = result.snapshot;
        if (result.outcome === "download" && (!receipt?.saved || !receipt.id || result.cost.units !== units))
          return { ...base, covered, message:"Batch sent but no matching saved receipt. No retry." };
        const saved = await cached(receipt?.id);
        if (saved && (!receipt || saved.cohort?.retrieved === receipt.retrieved &&
            saved.cohort.sha256 === await digest(receipt.raw))) return { ...saved, units:result.outcome === "download" ? units : 0,
          message:result.outcome === "download" ? "Saved one forecast batch" : saved.message };
      }
      return { ...base, covered, message:"No usable saved forecast. Check local service and allowance. No retry." };
    } finally { busy = false; }
  };
}
