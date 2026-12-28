import { cacheAge, hour } from "./ionian-forecast";
import { sampledGusts } from "./voyage-gust-provider";
import type { PlannerWeather, WeatherLoader } from "./voyage-planner-weather";
import { lookup, validPoints } from "./voyage-weather-cache";
import {
  servicePath, type Access, type AcquireKind, type AcquireResult, type Budget, type Cost, type PairedDevice,
  type PairingCode, type Quote, type ReadResult, type SharedSnapshot, type Usage, type WeatherRequest,
} from "./voyage-weather-contract";

/** `status` is missing when the SailboatOS computer did not answer at all. */
export class ServiceError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}
const unreachable = "Cannot reach SailboatOS. Check this device's Wi-Fi and that the app is running on the computer.";

// crypto.randomUUID is missing on plain http pages, which is how a phone normally opens the app.
export function requestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** The only weather connection of this planner. It talks to the SailboatOS computer, never to a provider. */
export function weatherService(request: typeof fetch = (...args) => fetch(...args), wall = Date.now) {
  // Forecast ages follow the computer that downloaded them, so a slow phone clock cannot reject a new forecast.
  let offset = 0;
  // Downloads whose answer never arrived. Asking again with the same ID cannot spend twice.
  const unanswered = new Map<string, string>();

  async function call<T>(action: string, body?: unknown, signal?: AbortSignal, timeout = 10000): Promise<T> {
    let response: Response, data: T & { error?: string; now?: number };
    try {
      response = await request(servicePath + action, {
        method: body === undefined ? "GET" : "POST", mode: "same-origin", credentials: "same-origin", redirect: "error", cache: "no-store",
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json", "X-Voyage-Weather": "1" }, body: JSON.stringify(body) }),
        signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]),
      });
      if (!/^application\/json/i.test(response.headers.get("content-type") ?? ""))
        throw new ServiceError("SailboatOS answered without a weather service. Restart the app on the computer, then reload.", response.status);
      data = await response.json();
    } catch (error) {
      signal?.throwIfAborted();
      throw error instanceof ServiceError ? error : new ServiceError(unreachable);
    }
    if (!response.ok) throw new ServiceError(typeof data.error === "string" ? data.error : "Weather service unavailable.", response.status);
    if (Number.isSafeInteger(data.now)) offset = data.now! - wall();
    return data;
  }

  /** "absent" only for a clear answer that this server has no such service. Anything unclear throws. */
  async function access(): Promise<Access | "absent"> {
    let found: Access;
    try { found = await call<Access>("capability", undefined, undefined, 4000); }
    catch (error) {
      if (error instanceof ServiceError && error.status === 404) return "absent";
      throw error;
    }
    if (found.version !== 1 || !["playback", "off"].includes(found.service) || !["owner", "device", "unpaired"].includes(found.role) ||
        typeof found.read !== "boolean" || typeof found.download !== "boolean" || !Number.isSafeInteger(found.now))
      throw new ServiceError("Unknown weather service version. Reload the page.");
    return found;
  }
  async function acquire(kind: AcquireKind, plan: WeatherRequest, maxUnits: number, signal: AbortSignal,
      { base, known }: { base?: string; known?: number } = {}) {
    const key = JSON.stringify([kind, plan, base]);
    const id = unanswered.get(key) ?? requestId();
    unanswered.set(key, id);
    try {
      const result = await call<AcquireResult>("acquire", { ...plan, id, kind, maxUnits, ...(base ? { base } : {}), ...(known === undefined ? {} : { known }) }, signal, 45000);
      unanswered.delete(key);
      return result;
    } catch (error) {
      if (!(error instanceof ServiceError) || error.status !== undefined) {
        if (error instanceof ServiceError) unanswered.delete(key);
        throw error;
      }
      throw new ServiceError("Connection to SailboatOS lost during the download. It may have finished there. " +
        "Download again to collect it. The same request is never charged twice.");
    }
  }
  return {
    now: () => wall() + offset,
    /** Positive when this device is ahead of the SailboatOS computer. */
    clockAhead: () => -offset,
    access, acquire,
    quote: (plan: WeatherRequest, signal: AbortSignal) => call<Quote>("quote", plan, signal),
    read: (plan: WeatherRequest, selected: string | undefined, signal: AbortSignal) =>
      call<ReadResult>("read", { ...plan, ...(selected ? { selected } : {}) }, signal, 20000),
    budget: async (units: number, signal: AbortSignal) => (await call<{ now: number; budget: Budget | null }>("budget", { units }, signal)).budget,
    usage: () => call<Usage>("usage", {}),
    pair: (code: string, name: string) => call<{ paired: true }>("pair", { code, name }),
    startPairing: (download: boolean) => call<PairingCode>("pairing", { download }),
    cancelPairing: () => call<object>("pairing", { cancel: true }),
    devices: async () => (await call<{ devices: PairedDevice[] }>("devices", {})).devices,
    revoke: async (id: string) => (await call<{ devices: PairedDevice[] }>("revoke", { id })).devices,
  };
}
export type WeatherService = ReturnType<typeof weatherService>;

export type Consent = { kind: "batch"; units: number; known?: number } | { kind: "pair"; units: number; base: string };
type Env = {
  service: Pick<WeatherService, "now" | "read" | "acquire">;
  /** Set only by an explicit download tap, with the cost shown to the skipper. */
  consent: () => Consent | undefined;
  refreshUnits: () => number;
  selection: () => string | undefined;
  note: (text: string, expiresAt?: number) => void;
  waitForQuota?: (until: number, signal: AbortSignal) => Promise<boolean>;
  /** Pairing may have expired or been removed. */
  refused?: () => void;
};

/** Loads shared forecasts for the planner. Every snapshot is validated again on this device before use. */
export function serviceWeather(env: Env): WeatherLoader {
  const { service } = env;
  const empty = (message: string): PlannerWeather => {
    env.note(message);
    return { forecasts: [], diagnostic: message, source: "primary", report: () => ({ kind: "unavailable", reason: "missing" }) };
  };
  const problem = (error: unknown) => {
    if (error instanceof ServiceError && (error.status === 401 || error.status === 403)) env.refused?.();
    return error instanceof ServiceError ? error.message : "Weather unavailable. No automatic retry.";
  };

  async function open(plan: WeatherRequest, cost: Cost, snapshot: SharedSnapshot, signal: AbortSignal, fresh: boolean) {
    const now = service.now();
    const match = await lookup({ list: async () => [snapshot], add: async () => {}, touch: async () => {} }, { getItem: () => null },
      plan.points, plan.currents, cost.ensemble, plan.window, now, signal, snapshot.id);
    const { weather, hit } = match;
    if (!weather || !hit) return { reason: match.reason };
    const { projected } = hit, { retrieved } = snapshot;
    const start = Math.floor(retrieved / (24 * hour)) * 24 * hour;
    const result: PlannerWeather = { ...weather,
      acquisitionId: snapshot.saved ? snapshot.id : undefined,
      source: !fresh ? "cached" : weather.expiresAt ? "paired" : "primary",
      windowGusts: projected ? () => ({ coverage: "Unknown · original gust URL differs" })
        : sampledGusts({ batch: weather.forecasts, start, retrieved, gustTime: retrieved }, 5),
      refreshForReview: projected ? undefined : next => refresh(plan, AbortSignal.any([signal, next])),
    };
    return { result, hit };
  }

  async function refresh(original: WeatherRequest, signal: AbortSignal): Promise<PlannerWeather> {
    const plan = { ...original, ensemble: false, window: true };
    const quiet = (diagnostic: string): PlannerWeather =>
      ({ forecasts: [], diagnostic, source: "primary", report: () => ({ kind: "unavailable", reason: "missing" }) });
    let answer: AcquireResult;
    try { answer = await service.acquire("refresh", plan, env.refreshUnits(), signal); }
    catch (error) { signal.throwIfAborted(); return quiet(problem(error)); }
    signal.throwIfAborted();
    if (!answer.snapshot) return quiet(answer.message);
    const { saved } = answer.snapshot;
    const { result, reason } = await open(plan, answer.cost, answer.snapshot, signal, true);
    if (!result) return quiet(reason!);
    return { ...result, async retainRevision() { if (!saved) throw Error("Revision not saved"); } };
  }

  return async (points, currents, ensemble, signal, departureWindow = false) => {
    signal.throwIfAborted();
    const consent = env.consent();
    if (!validPoints(points)) return empty("Invalid route samples. No coordinates sent.");
    const plan: WeatherRequest = { points: points.map(({ latitude, longitude }) => ({ latitude, longitude })), currents, ensemble, window: departureWindow };
    try {
      let snapshot: SharedSnapshot | undefined, cost: Cost, message: string;
      if (consent) {
        const send = () => service.acquire(consent.kind, plan, consent.units, signal,
          consent.kind === "pair" ? { base: consent.base } : { known: consent.known });
        let answer = await send();
        // Only a short local allowance can queue one more try. A provider answer is never retried.
        const delay = (answer.retryAt ?? 0) - service.now();
        if (answer.outcome === "denied" && env.waitForQuota && delay > 0 && delay <= 86000) {
          const ready = await env.waitForQuota(answer.retryAt!, signal);
          signal.throwIfAborted();
          if (!ready) return empty("Weather download cancelled. Return to this page and choose Download weather.");
          answer = await send();
        }
        ({ snapshot, cost, message } = answer);
        if (!snapshot) return empty(message || "Weather unavailable. No automatic retry.");
      } else {
        const answer = await service.read(plan, env.selection(), signal);
        ({ snapshot, cost } = answer);
        message = answer.reason;
        if (!snapshot) return empty(message + ". No download requested.");
      }
      signal.throwIfAborted();
      const { result, reason } = await open(plan, cost, snapshot, signal, !!consent);
      signal.throwIfAborted();
      if (!result) return empty(reason + ". Calculate again.");
      env.note([message, cost.omitted ? "Wind ensemble skipped to fit the provider limit." : "",
        (consent ? "Downloaded" : "Saved") + " forecast · retrieved " + new Date(snapshot.retrieved).toISOString() +
        " · model issue time unknown. Coverage varies by layer."].filter(Boolean).join(" "), snapshot.retrieved + cacheAge);
      return result;
    } catch (error) {
      signal.throwIfAborted();
      return empty(problem(error) + (consent ? "" : " No download requested."));
    }
  };
}
