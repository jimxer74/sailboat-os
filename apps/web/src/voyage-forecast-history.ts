import { cacheAge } from "./ionian-forecast";
import type { Route } from "./voyage-planner";
import type { PlannerWeather, WeatherLoader } from "./voyage-planner-weather";
import { reassessPassage, unresolvedReasons, type History, type Passage, type Review, type Revision } from "./voyage-reassessment";

/** Memory bounds for one results session, beside the plan forecast itself. */
export const historyLimits = { revisions: 5, notRetained: 5 } as const;

type Entry = {
  retrieved: number;
  source: Revision["source"];
  acquisitionId?: string;
  persistence?: string;
  /** Baseline replay of the selected passage. Absent when this forecast cannot be replayed for it. */
  row?: Review["next"];
};
export type HistoryReport =
  | { status: "unavailable" | "ended"; reason: string; outstanding: string[] }
  | {
    status: "ready"; plan: Entry; later: (Entry & Pick<Review, "status" | "reason">)[]; dropped: number;
    notRetained: { at: number; reason: string }[]; omitted: number; outstanding: string[]; until: number;
  };

type Store = {
  /** Identity only. Plan values are always read from the selected passage. */
  plan: PlannerWeather;
  revisions: (Revision & Pick<Entry, "acquisitionId" | "persistence">)[];
  dropped: number;
  newest: number;
  notRetained: { at: number; reason: string }[];
  omitted: number;
  /** Unresolved breaches per option, including those found in revisions dropped since. */
  breaches: Map<Route, History>;
};

/**
 * Session-only history of the forecasts the skipper chose to download for one plan. It watches
 * refreshes and never starts one. Classification stays with reassessPassage.
 */
export function forecastHistory(options: () => (Passage | undefined)[], now: () => number) {
  let store: Store | undefined;
  let version = 0;
  const listeners: (() => void)[] = [];

  function open(plan: PlannerWeather) {
    if (store?.plan !== plan) store = { plan, revisions: [], dropped: 0, newest: plan.forecasts[0]?.retrieved ?? 0,
      notRetained: [], omitted: 0, breaches: new Map() };
    return store;
  }

  /** Apply one revision to an option's breaches. An unusable revision changes nothing. */
  function fold(kept: Store, passage: Passage, revision: Revision, time: number) {
    const next: History = new Map(Array.from(kept.breaches.get(passage.route!) ?? [], ([id, issues]) => [id, new Set(issues)]));
    const report = reassessPassage(passage, revision, time, next);
    if (report.next) kept.breaches.set(passage.route!, next);
    return report;
  }

  function track(kept: Store, passage: Passage, time: number) {
    if (!passage.route || kept.breaches.has(passage.route)) return;
    const first: History = new Map();
    if (!reassessPassage(passage, undefined, time, first).prior) return;
    kept.breaches.set(passage.route, first);
    for (const revision of kept.revisions) fold(kept, passage, revision, time);
  }

  /** Why a refresh cannot join the history, or undefined once it has been applied to every option. */
  function refusal(kept: Store, passages: Passage[], result: PlannerWeather | undefined, time: number) {
    if (!result) return "Refresh failed.";
    if (result.source === "cached" || result.source === "retained") return "A saved forecast was returned, not a new download.";
    if (!result.forecasts.length) return result.diagnostic || "No new forecast received.";
    const retrieved = result.forecasts[0]?.retrieved;
    if (!Number.isSafeInteger(retrieved)) return "Retrieval time is missing.";
    if ([kept.plan, ...kept.revisions].some(known => known.forecasts[0]?.retrieved === retrieved))
      return "Same retrieval time as a forecast already kept.";
    if (retrieved <= kept.newest) return "Older than the newest forecast received.";
    const routed = passages.filter(passage => passage.route);
    for (const passage of routed) track(kept, passage, time);
    const reports = routed.map(passage => fold(kept, passage, result, time));
    if (reports.some(report => report.next)) return;
    // Prefer an option that is still valid itself, so the reason describes the new forecast.
    return (reports.find(report => report.prior) ?? reports[0])?.reason ?? "No option has a matching weather route.";
  }

  function record(plan: PlannerWeather, result: PlannerWeather | undefined) {
    const passages = options().filter((passage): passage is Passage => passage?.weather === plan);
    if (!passages.length) return;
    const kept = open(plan), time = now();
    const reason = refusal(kept, passages, result, time);
    if (reason) {
      kept.notRetained.push({ at: time, reason });
      if (kept.notRetained.length > historyLimits.notRetained) { kept.notRetained.shift(); kept.omitted++; }
    } else {

      kept.newest = result!.forecasts[0].retrieved;
      // Deterministic layers only. Ensemble members and loader closures are not kept alive.
      const revision: Store["revisions"][number] = { source: result!.source, forecasts: result!.forecasts.map(
        ({ retrieved, wind, waves, current, gust }) => ({ retrieved, wind, waves, current, gust })) };
      kept.revisions.push(revision);
      // Persist only after the existing assessment accepts this revision.
      if (result?.retainRevision) {
        const accepted = result;
        revision.persistence = "Saving…";
        void result.retainRevision().then(() => {
          revision.acquisitionId = accepted.acquisitionId;
          revision.persistence = "Added to weather cache";
        }, () => { revision.persistence = "Session only · storage unavailable"; }).then(() => {
          if (store !== kept || !kept.revisions.includes(revision)) return;
          version++;
          for (const run of listeners) run();
        });
      }
      if (kept.revisions.length > historyLimits.revisions) { kept.revisions.shift(); kept.dropped++; }
    }
    version++;
    for (const run of listeners) run();
  }

  /** Apply at the loader boundary, before the selected-passage binding sees the weather object. */
  function wrap(load: WeatherLoader): WeatherLoader {
    return async (...args) => {
      const weather = await load(...args);
      const refresh = weather.refreshForReview;
      if (!refresh) return weather;
      const observed: PlannerWeather = { ...weather, async refreshForReview(signal) {
        const note = (result?: PlannerWeather) => {
          if (signal.aborted) return;
          try { record(observed, result); } catch { /* History must never change the outcome of a refresh. */ }
        };
        let result: PlannerWeather;
        try {
          result = await refresh(signal);
        } catch (error) {
          note();
          throw error;
        }
        note(result);
        return result;
      } };
      return observed;
    };
  }

  function report(passage: Passage): HistoryReport {
    const { route, weather, card } = passage;
    const time = now(), kept = open(weather);
    const outstanding = () => unresolvedReasons((route && kept.breaches.get(route)) ?? new Map());
    const stop = (status: "unavailable" | "ended", reason: string): HistoryReport => ({ status, reason, outstanding: outstanding() });
    const retrieved = weather.forecasts[0]?.retrieved;
    const leave = Date.parse(card.leaveUtc);
    const expired = !(time - retrieved < cacheAge);
    if (expired || (route && !(leave >= time))) {
      // Known breaches outlive the forecasts that showed them. Everything else goes.
      Object.assign(kept, { revisions: [], notRetained: [], dropped: 0, omitted: 0 });
      return stop("ended", (expired ? "Plan forecast expired." : "Departure has passed.") + " Forecast history cleared.");
    }
    if (!route || !passage.context) return stop("unavailable", "This option has no matching weather route.");
    const baseline = reassessPassage(passage, undefined, time);
    if (!baseline.prior) return stop("unavailable", baseline.reason);
    track(kept, passage, time);
    return {
      status: "ready", plan: { retrieved, source: weather.source, acquisitionId: weather.acquisitionId, row: baseline.prior },
      later: kept.revisions.map(revision => {
        const { status, reason, next } = reassessPassage(passage, revision, time);
        return { retrieved: revision.forecasts[0].retrieved, source: revision.source,
          acquisitionId: revision.acquisitionId, persistence: revision.persistence, row: next, status, reason };
      }),
      dropped: kept.dropped, notRetained: [...kept.notRetained], omitted: kept.omitted, outstanding: outstanding(),
      until: Math.min(leave + 1, retrieved + cacheAge),
    };
  }

  /** Copies of the later forecasts kept for this passage's plan, oldest first. Reading changes nothing. */
  function revisions(passage: Passage): { revisions: (Revision & { retrieved: number })[]; dropped: number } {
    if (store?.plan !== passage.weather) return { revisions: [], dropped: 0 };
    return { dropped: store.dropped, revisions: store.revisions.map(({ source, forecasts }) => (
      { retrieved: forecasts[0].retrieved, source, forecasts: structuredClone(forecasts) })) };
  }

  return {
    wrap, report, revisions,
    reset() { store = undefined; version++; },
    onChange(run: () => void) { listeners.push(run); },
    get version() { return version; },
  };
}
