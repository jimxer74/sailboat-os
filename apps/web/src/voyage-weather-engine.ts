import type { AcquireKind, AcquireResult, Budget, Cost, Quote, ReadResult, SharedSnapshot, WeatherRequest } from "./voyage-weather-contract";
import type { Activity } from "./voyage-weather-usage";
import { desktopWeather } from "./voyage-desktop-weather";
import { acquisition, limits, lookup, validPoints, type Archive, type Snapshot } from "./voyage-weather-cache";

/**
 * Server half of the shared weather service. It runs the existing downloader, parser, cache and
 * quota rules once for every client. Routes are calculated on the clients.
 */
export type Ledger = {
  (units: number, cooldown?: number, quoteOnly?: boolean | "usage", id?: string): unknown;
  record(event: Activity): void;
  /** True when this reservation was debited, including before a restart. */
  known(id: string): boolean;
};
type Stored = Snapshot & { requests?: string[] };
type Store = Pick<Archive, "touch"> & {
  list(): Promise<Stored[]>;
  add(record: Snapshot & { request?: string }): Promise<void>;
  supplement(id: string, expected: string, next: string, request?: string): Promise<void>;
};
type Env = {
  store: Store; ledger: Ledger; request: typeof fetch; now: () => number;
  /** False only when the computer has no network at all. Nothing is debited then. */
  online: () => boolean;
  id: () => string;
};
const noStorage = { getItem: () => null, setItem() {} };
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

/** Bad input from a client. Never carries the submitted values. */
export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function weatherRequest(body: unknown): WeatherRequest {
  const { points, currents, ensemble, window } = (body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(points) || points.length > limits.points || !validPoints(points) ||
      typeof currents !== "boolean" || typeof ensemble !== "boolean" || typeof window !== "boolean")
    throw new RequestError("Invalid weather request.");
  return { points: points.map(({ latitude, longitude }) => ({ latitude, longitude })), currents, ensemble, window };
}

export function requestCost(kind: AcquireKind, { points, currents, ensemble, window }: WeatherRequest): Cost {
  const { units, replay, ensemble: members, omitted } = kind === "refresh"
    ? acquisition(points.length, currents, false, true) : acquisition(points.length, currents, ensemble, window);
  return { units: kind === "pair" ? points.length * 2 : units, replay, ensemble: members, omitted };
}

export function weatherEngine(env: Env) {
  type Result = Omit<AcquireResult, "now" | "snapshot"> & { snapshotId?: string; unsaved?: SharedSnapshot };
  const finished = new Map<string, { plan: string; result: Promise<Result> }>();
  const running = new Map<string, Promise<Result>>();
  // Lookups parse whole forecasts. One at a time keeps the web server responsive.
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  function serial<T>(work: () => Promise<T>): Promise<T> {
    if (waiting >= 8) throw new RequestError("Weather service busy. Try again.", 503);
    waiting++;
    const next = queue.then(work).finally(() => { waiting--; });
    queue = next.catch(() => {});
    return next;
  }
  const never = new AbortController().signal;
  const find = ({ points, currents, window }: WeatherRequest, cost: Cost, selected?: string) =>
    lookup(env.store, noStorage, points, currents, cost.ensemble, window, env.now(), never, selected);

  function budget(units: number): Budget | null {
    try { return env.ledger(units, 0, true) as Budget; } catch { return null; }
  }
  async function snapshot(id: string): Promise<SharedSnapshot | undefined> {
    const row = (await env.store.list()).find(r => r.id === id);
    return row && { id, raw: row.raw, retrieved: row.retrieved, used: row.used, saved: true };
  }

  function quote(body: unknown): Promise<Quote> {
    const request = weatherRequest(body), cost = requestCost("batch", request);
    return serial(async () => {
      const { matches, hit, covered, reason, unavailable } = await find(request, cost);
      return { now: env.now(), cost, coverage: { matches, hit, covered, reason, unavailable }, budget: budget(cost.units) };
    });
  }

  /** Cached weather for one calculation. Never contacts the provider and never debits. */
  function read(body: unknown): Promise<ReadResult> {
    const request = weatherRequest(body), cost = requestCost("batch", request);
    const selected = (body as { selected?: unknown }).selected;
    if (selected !== undefined && !validId(selected)) throw new RequestError("Invalid forecast ID.");
    return serial(async () => {
      const match = await find(request, cost, selected as string | undefined);
      const found = match.hit && await snapshot(match.hit.id);
      try {
        env.ledger.record({ id: env.id(), kind: request.window ? "window" : "exact", points: request.points.length,
          currents: request.currents, ensemble: cost.ensemble, replay: cost.replay, requests: [], outcome: found ? "cache" : "miss" });
      } catch { /* An unavailable activity log never blocks free cached weather. */ }
      if (found) await env.store.touch(found.id, env.now()).catch(() => {});
      return { now: env.now(), cost, reason: found ? match.hit!.message : match.reason +
        (match.unavailable ? " Weather storage unavailable." : ""), snapshot: found };
    });
  }

  async function download(id: string, kind: AcquireKind, request: WeatherRequest, cost: Cost, base?: string): Promise<Result> {
    const { points, currents } = request;
    if (!env.online())
      return { outcome: "denied", cost, message: "The SailboatOS computer has no network connection. Nothing was requested." };
    let kept: SharedSnapshot | undefined;
    let activity: Activity | undefined;
    let reported!: () => void;
    const report = new Promise<void>(resolve => { reported = resolve; });
    let denial = "";
    const archive: Archive = {
      // A pair extends one named acquisition. A download never searches for a substitute.
      list: async () => kind === "pair" ? (await env.store.list()).filter(row => row.id === base) : [],
      async add(record) {
        const row = { ...record, request: id };
        kept = { ...record, saved: false };
        await env.store.add(row);
        kept.saved = true;
      },
      async supplement(key, before, next) {
        const row = (await env.store.list()).find(r => r.id === key);
        kept = row && { id: key, raw: next, retrieved: row.retrieved, used: row.used, saved: false };
        await env.store.supplement(key, before, next, id);
        if (kept) kept.saved = true;
      },
      touch: (key, at) => env.store.touch(key, at),
    };
    const weather = await desktopWeather({
      experimentalGusts: true, archive, storage: noStorage, request: env.request, now: env.now, activityId: id,
      consent: () => true, fresh: () => true, comparison: kind === "refresh", note() {},
      supplement: () => kind === "pair" ? base : undefined,
      budget: async (units, cooldown, _signal, receipt) => {
        denial = String(env.ledger(units, cooldown, false, receipt) ?? "");
        return denial;
      },
      record: async event => {
        activity = event;
        try { env.ledger.record(event); } finally { reported(); }
      },
    })(points, currents, kind === "refresh" ? false : request.ensemble, never, kind === "refresh" || request.window);
    // A deliberate refresh is its own acquisition for every client, whether or not one client keeps comparing it.
    if (weather.forecasts.length) await weather.retainRevision?.().catch(() => {});
    if (weather.forecasts.length && kept) {
      if (kept.saved) return { outcome: "download", cost, message: weather.diagnostic ?? "", snapshotId: kept.id };
      return { outcome: "download", cost, unsaved: kept,
        message: "Weather not saved on the SailboatOS computer. Only this device can use it now. " + (weather.diagnostic ?? "") };
    }
    await report;
    const calls = activity?.requests ?? [];
    if (calls.length && calls.every(call => call.status === "network"))
      return { outcome: "failed", cost, message: "The SailboatOS computer could not reach the weather provider. " +
        "Its internet connection may be down. The reserved units stay counted. Saved forecasts were not changed." };
    const message = weather.diagnostic || "No usable forecast received. Saved forecasts were not changed.";
    const until = Date.parse(/^Weather limit reached\. Try again after (\S+)\.$/.exec(denial)?.[1] ?? "");
    return { outcome: activity?.outcome === "denied" || (!calls.length && denial) ? "denied" : "failed", cost, message,
      ...(Number.isFinite(until) ? { retryAt: until } : {}) };
  }

  async function answer(result: Result): Promise<AcquireResult> {
    const { snapshotId, unsaved, ...rest } = result;
    const saved = snapshotId ? await snapshot(snapshotId) : unsaved;
    if (snapshotId && !saved)
      return { ...rest, now: env.now(), outcome: "interrupted", message: "That forecast has since been removed from the saved forecasts." };
    return { ...rest, now: env.now(), snapshot: saved };
  }

  /**
   * One provider acquisition. The same id always returns the same result, and equal requests that
   * overlap share one download and one reservation.
   */
  async function acquire(body: unknown): Promise<AcquireResult> {
    const request = weatherRequest(body);
    const { id, kind, base, maxUnits, known } = body as Record<string, unknown>;
    if (!validId(id) || (kind !== "batch" && kind !== "refresh" && kind !== "pair") ||
        !Number.isSafeInteger(maxUnits) || (maxUnits as number) < 0 ||
        (known !== undefined && !Number.isSafeInteger(known)) || (kind === "pair" ? !validId(base) : base !== undefined))
      throw new RequestError("Invalid download request.");
    const cost = requestCost(kind, request);
    const plan = JSON.stringify([kind, base ?? "", request.points, request.currents,
      kind === "refresh" ? false : cost.ensemble, kind === "refresh" || request.window]);
    const earlier = finished.get(id);
    if (earlier) {
      if (earlier.plan !== plan) throw new RequestError("This download ID belongs to another request.", 409);
      return answer(await earlier.result);
    }
    if (env.ledger.known(id)) {
      const row = (await env.store.list()).find(r => r.requests?.includes(id));
      return answer(row ? { outcome: "download", cost, message: "", snapshotId: row.id } :
        { outcome: "interrupted", cost, message: "This download ended without a saved forecast. Its reserved units stay counted. Nothing was requested again." });
    }
    // Another device may have downloaded the same plan since this cost was shown.
    if (kind === "batch" && known !== undefined && !running.has(plan)) {
      const { matches } = await serial(() => find(request, cost));
      const newer = Math.max(0, ...matches.filter(hit => !hit.projected).map(hit => hit.retrieved));
      if (newer > (known as number)) return { now: env.now(), outcome: "newer", cost,
        message: "Another device saved this forecast at " + new Date(newer).toISOString() + ". Nothing was requested. Go Back to use it for 0 units, or to download again." };
    }
    // Another request may have claimed this id while the store was read.
    if (finished.has(id)) return acquire(body);
    if (cost.units > (maxUnits as number))
      return { now: env.now(), outcome: "requote", cost,
        message: "This download now costs " + cost.units + " units. Nothing was requested. Review the new cost first." };
    let result = running.get(plan);
    if (!result) {
      if (running.size >= 2) throw new RequestError("Other weather downloads are still running. Try again shortly.", 503);
      result = download(id, kind, request, cost, base as string | undefined).catch((): Result =>
        ({ outcome: "failed", cost, message: "Weather unavailable. No automatic retry." }));
      running.set(plan, result);
      void result.finally(() => running.delete(plan));
    }
    finished.set(id, { plan, result });
    // Saved results stay readable from disk. This only bounds memory for repeated taps.
    while (finished.size > 64) finished.delete(finished.keys().next().value!);
    return answer(await result);
  }

  return { quote, read, acquire, budget: (units: unknown) => {
    if (!Number.isSafeInteger(units) || (units as number) < 0 || (units as number) > 99999) throw new RequestError("Invalid units.");
    return budget(units as number);
  }, usage: () => env.ledger(0, 0, "usage") };
}
