import { randomUUID } from "node:crypto";
import type { Access, AcquireResult, WeatherRequest } from "../../../web/src/voyage-weather-contract.js";
import { demandFor, type Area, type AreaQuote, type ArchiveEntry } from "../../src/weather-archive.js";
import { weatherSession, type CacheReader } from "./index.js";

const origin = "http://127.0.0.1:8080";
const hour = 3600000;
// One trial receipt across tabs, repeated clicks and Next restarts. The shared ledger owns deduplication.
const receipt = "12c3a9e3-7ab4-45f2-8d0b-a67f57a4a206";
export type Playback = CacheReader & {
  access(): Promise<Access>;
  acquire(input: WeatherRequest & { id: string; kind: "batch"; maxUnits: number; known: number }): Promise<AcquireResult>;
};

async function call<T>(action: string, input?: unknown): Promise<T> {
  const response = await fetch(origin + "/voyage-weather/" + action, {
    method: input ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(45000),
    headers: { origin, "X-Voyage-Weather": "1", "Content-Type": "application/json" },
    body: input ? JSON.stringify(input) : undefined,
  });
  if (!response.ok) throw Error("Playback unavailable");
  return response.json();
}
export const playback: Playback = {
  access: () => call("capability"), quote: input => call("quote", input),
  read: input => call("read", input), acquire: input => call("acquire", input),
};

export function areaWeather(service: Playback = playback) {
  let pending: AreaQuote | undefined;
  let dispatched = false;
  const session = weatherSession(service);
  async function check(area: Area, signal: AbortSignal,
    entryFor: (id: string, digest: string) => Promise<ArchiveEntry | null>, token?: string): Promise<AreaQuote | null> {
    const previous = pending;
    if (token !== undefined && (!previous || !token || previous.token !== token || previous.area !== area ||
        previous.until <= Date.now() || dispatched)) return null;
    pending = undefined;
    const points = demandFor(area);
    const access = await service.access();
    if (access.version !== 1 || access.service !== "playback" || access.role !== "owner" || !access.read)
      throw Error("Local playback owner required");
    const now = Date.now();
    const first = Math.floor(now / (24 * hour)) * 24 * hour;
    const last = first + 119 * hour;
    const result = await session.inspectPoints(points, (Math.floor(now / hour) + 1) * hour, last, signal);
    const { cost, covered, budget } = result.preflight;
    const units = points.length * 2;
    const until = Math.min(now + 60000, last + hour);
    const base = { area, units, covered, first, last, until, token: null, entry: null };
    if (result.acquisition) {
      const entry = await entryFor(result.acquisition.id, result.acquisition.sha256);
      return { ...base, entry, message: entry ? "Saved forecast · 0 units" : "Saved forecast changed. Check again." };
    }
    const blocked = !access.download || dispatched || cost.units !== units || cost.replay || cost.ensemble || cost.omitted ||
      result.reasons[0] !== "cache-miss" || !budget || budget.units !== units || budget.binding.length ||
      !Number.isSafeInteger(budget.admissibleAt) || budget.admissibleAt === null || budget.admissibleAt > Date.now() ||
      (budget.providerUntil !== null && budget.providerUntil > Date.now()) ||
      Math.abs(result.now - Date.now()) > 60000 || Date.now() >= until;
    if (blocked) return { ...base, message: dispatched ? "Trial request already used." :
      "Download unavailable. Check playback access, cache, budget and provider limits." };
    if (token === undefined) {
      pending = { ...base, token: randomUUID(), message: "No single saved forecast covers this area." };
      return pending;
    }
    if (!previous || previous.first !== first || previous.units !== units || previous.until <= Date.now() ||
        previous.covered !== covered) return null;
    signal.throwIfAborted();
    dispatched = true;
    const obtained = await service.acquire({ points, currents: false, ensemble: false, window: true,
      kind: "batch", maxUnits: units, known: 0, id: receipt });
    if (obtained.outcome !== "download" && obtained.outcome !== "newer")
      return { ...base, message: "No usable forecast saved. Check the shared allowance. No retry." };
    return check(area, signal, entryFor);
  }
  return { check };
}
