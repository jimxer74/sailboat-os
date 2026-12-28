/**
 * Read-only Intelligent Watchkeeper panel (phase 2 observer, phase 3 advisory).
 *
 * Builds evidence instants from the browser's live Signal K readings and AIS targets,
 * feeds them to the pure observer through observeGuarded and to the pure advisor through
 * adviseGuarded, and renders what they see: source quality, developing concerns with
 * provenance, withheld assessments, recent changes, and a skipper-review advisory.
 *
 * Bench replay: when the live feed is simulated, a local strip can load a built-in scenario
 * (watchkeeper-scenarios.ts) and step, play or reset it. It is never offered, and any running
 * replay is dropped at once, when the live feed is observed. It changes only what this view shows.
 *
 * Decision-first layout (see renderWatchkeeper). Decision cards carry structured actions
 * (watchkeeper-actions.ts) the skipper can Accept or Cancel: actionable later, display-only now.
 * Accept goes through a display-only executor that sends nothing and says where to make the change.
 *
 * Observe and advise only. Besides those card buttons, the only inputs are four local checkboxes for context the
 * skipper confirms (sea room, depth, visibility, wind limits). They live in memory, start
 * unconfirmed on every load, and only unlock option evaluation in this view. The panel has
 * no buttons or links, sends nothing to the boat, never calls the alarm engine and is
 * styled apart from alarms.
 */
import { GPS_STALE_MS, PRESSURE_STALE_MS } from "@sailboat/data-quality";
import type { AisContact, AisLimits } from "./ais";
import {
  actionDetail,
  actionFromOption,
  actionLabel,
  DISPLAY_ONLY_EXECUTOR,
  type WatchkeeperAction,
  type WatchkeeperActionExecutor,
} from "./watchkeeper-actions";
import {
  replayScenario,
  scenarioById,
  scenarioTotalS,
  WATCHKEEPER_SCENARIOS,
  type ScenarioFrame,
} from "./watchkeeper-scenarios";
import {
  adviseGuarded,
  createAdvisor,
  CONSTRAINT_NAMES,
  narrateAdvisory,
  classifyPointOfSail,
  describePointOfSail,
  describeSailState,
  normalizeSailState,
  DEFAULT_ADVISORY_CONFIG,
  DEFAULT_SAIL_STATE,
  GENOA_STATES,
  MAINSAIL_STATES,
  PROPULSION_MODES,
  type AdvisoryOption,
  type SailState,
  type AdvisoryRecord,
  type AdvisoryState,
  type ConstraintName,
  type GuardedAdvice,
  type OptionOutcome,
  type WithdrawalReason,
} from "./watchkeeper-advisory";
import type { ContactObservation, EvidenceInstant, Origin } from "./watchkeeper-evidence";
import { FOLLOW_UP_MAX, observedSince, REPORT_TEXT, situation, type FollowUp, type FollowUpReport, type Situation } from "./watchkeeper-followup";
import { watchTimeline } from "./watchkeeper-timeline";
import {
  createObserver,
  expire,
  observeGuarded,
  angleDiff,
  type ConcernKind,
  type Observation,
  type ObserverEvent,
  type ObserverState,
  type OpenConcern,
  type Quality,
  type SourceId,
} from "./watchkeeper-observer";

import type { PassageBrief } from "./watchkeeper-passage";

export type LiveReading = { value: unknown; at: number };

export type LivePaths = {
  position?: string;
  cog?: string;
  sog?: string;
  heading?: string;
  tws?: string;
  twaWater?: string;
};

export const DEFAULT_LIVE_PATHS: Required<LivePaths> = {
  position: "navigation.position",
  cog: "navigation.courseOverGroundTrue",
  sog: "navigation.speedOverGround",
  heading: "navigation.headingTrue",
  tws: "environment.wind.speedTrue",
  twaWater: "environment.wind.angleTrueWater",
};

export const OWN_FIX_MAX_AGE_MS = GPS_STALE_MS;

/** A present reading that is not a number becomes NaN so the observer labels it invalid, never 0. */
function numeric(reading: LiveReading | undefined): number | null {
  if (!reading || reading.value == null) return null;
  return typeof reading.value === "number" ? reading.value : Number.NaN;
}

/**
 * Own-ship course, speed and heading share the fix time. A reading more than the fix
 * limit older than the position counts as not present, so an old value is never shown
 * beside a fresh fix. When the whole feed stops they age together and turn stale.
 */
function recent(reading: LiveReading | undefined, fixAt: number | null, maxAgeMs: number): LiveReading | undefined {
  if (!reading) return undefined;
  return fixAt == null || fixAt - reading.at <= maxAgeMs ? reading : undefined;
}

export function instantFromLive(input: {
  nowMs: number;
  live: ReadonlyMap<string, LiveReading>;
  paths?: Partial<Record<keyof LivePaths, string | undefined>>;
  contacts: readonly AisContact[];
  limits: AisLimits;
  ownFixMaxAgeMs?: number;
}): EvidenceInstant {
  const { nowMs, live, contacts, limits } = input;
  const maxAge = input.ownFixMaxAgeMs ?? OWN_FIX_MAX_AGE_MS;
  const path = (key: keyof LivePaths) => input.paths?.[key] || DEFAULT_LIVE_PATHS[key];
  const position = live.get(path("position"));
  let latitude: number | null = null;
  let longitude: number | null = null;
  if (position && position.value != null) {
    const value = position.value as { latitude?: unknown; longitude?: unknown };
    latitude = typeof value?.latitude === "number" ? value.latitude : Number.NaN;
    longitude = typeof value?.longitude === "number" ? value.longitude : Number.NaN;
  }
  const fixAt = position && position.value != null ? position.at : null;
  const speed = live.get(path("tws"));
  const angle = live.get(path("twaWater"));
  const windTimes = [speed?.at, angle?.at].filter((at): at is number => typeof at === "number");
  return {
    nowMs,
    aisLimits: { ...limits },
    ownFixMaxAgeMs: maxAge,
    own: {
      latitude,
      longitude,
      cogRad: numeric(recent(live.get(path("cog")), fixAt, maxAge)),
      sogMps: numeric(recent(live.get(path("sog")), fixAt, maxAge)),
      headingRad: numeric(recent(live.get(path("heading")), fixAt, maxAge)),
      observedAtMs: fixAt,
    },
    wind:
      speed || angle
        ? { speedTrueMps: numeric(speed), angleTrueWaterRad: numeric(angle), observedAtMs: windTimes.length ? Math.min(...windTimes) : null }
        : null,
    contacts: contacts.map(
      (contact): ContactObservation => ({
        id: contact.id,
        name: contact.name ?? null,
        mmsi: contact.mmsi ?? null,
        latitude: contact.latitude ?? null,
        longitude: contact.longitude ?? null,
        cogRad: contact.cogRad ?? null,
        sogMps: contact.sogMps ?? null,
        observedAtMs: contact.updatedAt,
      }),
    ),
  };
}

export type WatchkeeperFailure = { atMs: number | null; message: string };

export type WatchkeeperConstraints = Record<ConstraintName, boolean | null>;

export type AdvisorySnapshot = {
  /** Null while the advisor has stopped, so a stale advisory is never shown as current. */
  current: AdvisoryRecord | null;
  /** Withdrawn advisories, most recent first. */
  recent: AdvisoryRecord[];
  failure: WatchkeeperFailure | null;
};

export type ReplayInfo = {
  scenarioId: string;
  title: string;
  summary: string;
  stepIndex: number;
  stepCount: number;
  elapsedS: number;
  totalS: number;
  playing: boolean;
  stepKind: ScenarioFrame["kind"];
};

export type ReplayAction =
  | { type: "select"; id: string | null }
  | { type: "step"; delta: number }
  | { type: "play" }
  | { type: "reset" };

/** One point of the trend strip. Null means the input was not valid at that time: never drawn, never 0. */
export type TrendSample = { atMs: number; twsKn: number | null; twaDeg: number | null; cpaNm: number | null; pressureHpa: number | null };

/**
 * Local, in-memory state of one decision card. Nothing here is sent anywhere.
 *
 * Each state carries the advisory revision it was bound to (advisoryRevision, from
 * AdvisoryRecord.revision — a monotonic counter the advisor bumps on every material
 * change). When the advisor bumps that revision, state bound to an older revision is
 * stale: it is kept for inspection but cardState() and option filtering ignore it, and
 * the renderer surfaces a "Situation revised" note so the skipper reviews again.
 */
export type DecisionUi = {
  acknowledged: { atMs: number; advisoryRevision: number } | null;
  snooze: { untilMs: number; advisoryRevision: number } | null;
  /** Options the skipper cancelled, each stamped with the revision it was cancelled on. */
  cancelled: { optionId: string; advisoryRevision: number }[];
  accepted:
    | {
        optionId: string;
        atMs: number;
        advisoryRevision: number;
        label: string;
        message: string;
        sent: boolean;
      }
    | null;
  /** Latest advisoryRevision for which a "revalidated" log entry has been written. */
  lastRevalidationLoggedAtRev: number | null;
};

/** revision is the advisory revision on screen when the skipper chose. A choice made on an older one is refused. */
export type DecisionCommand = (
  | { type: "acknowledge"; card: string }
  | { type: "snooze"; card: string; minutes: number }
  | { type: "unsnooze"; card: string }
  | { type: "accept"; card: string; optionId: string }
  | { type: "cancel"; card: string; optionId: string }
  /** What the skipper says was done about a noted choice. card is the follow-up id. */
  | { type: "report-done" | "report-different" | "report-none" | "report-undo" | "follow-close"; card: string }
) & { revision?: number };

export type DecisionLogEntry = {
  atMs: number;
  card: string;
  type: "accepted" | "cancelled" | "acknowledged" | "snoozed" | "revalidated" | "refused" | "reported" | "closed";
  text: string;
  /** Whether anything left this view. Always false with the display-only executor. */
  sent: boolean;
};

export const SNOOZE_MINUTES = 10;
/**
 * How long a skipper confirmation (sea room, depth, visibility, wind limits) holds before it must be
 * made again. The boat moves and conditions change, so an old tick must not keep unlocking options.
 */
export const CONTEXT_VALID_MS = 15 * 60_000;
/** How much trend the strip keeps and draws. */
export const TREND_WINDOW_MS = 30 * 60_000;
const TREND_MAX_SAMPLES = 1200;
/** A barometer reading older than this is not drawn. */
const PRESSURE_MAX_AGE_MS = PRESSURE_STALE_MS;

export type WatchkeeperSnapshot = {
  origin: Origin | null;
  observation: Observation | null;
  instant: EvidenceInstant | null;
  failure: WatchkeeperFailure | null;
  /** Most recent first. */
  history: ObserverEvent[];
  advisory: AdvisorySnapshot;
  /** What the skipper has confirmed in this view. Null means unconfirmed. */
  constraints: WatchkeeperConstraints;
  /** When each standing confirmation runs out. */
  contextUntil: Partial<Record<ConstraintName, number>>;
  /** Confirmations that ran out and have not been made again. */
  contextExpired: ConstraintName[];
  /** False while a live confirmation could not be timed, because no observation has arrived yet. */
  canConfirm: boolean;
  /** Set by the bridge. Records a local confirmation and returns the refreshed snapshot. */
  onConstraint?: (name: ConstraintName, confirmed: boolean) => WatchkeeperSnapshot;
  /** Skipper-declared sail state for this view. Defaults to unknown; reset by a new watch. */
  sailState: SailState;
  /** Set by the bridge. Records a sail-state change and returns the refreshed snapshot. */
  onSail?: (patch: Partial<SailState>) => WatchkeeperSnapshot;
  /** False once the live feed is observed: the bench replay strip is then neither shown nor runnable. */
  allowReplay: boolean;
  scenarios: { id: string; title: string }[];
  /** Null while the live feed is shown. */
  replay: ReplayInfo | null;
  /** Set by the bridge. Applies a bench replay action and returns the refreshed snapshot. */
  onReplay?: (action: ReplayAction) => WatchkeeperSnapshot;
  /**
   * Set by the mount. Re-reads the bridge's latest snapshot and patches the mounted panel in
   * place, keeping the same control elements, so a control never loses focus when it is used.
   */
  onRefresh?: (focusSelector?: string) => void;
  /** Oldest first, inside TREND_WINDOW_MS. */
  trend: TrendSample[];
  /** First sample time of this watch, or null before any sample. */
  watchStartMs: number | null;
  /** Local card state by card id. */
  decisions: Record<string, DecisionUi>;
  /** Noted choices still followed up, newest first. They outlive the card, which often goes once the boat turns. */
  followUps: FollowUp[];
  /** Most recent first. */
  decisionLog: DecisionLogEntry[];
  /**
   * How many deterministic alarms the app shell shows in its red banner, as told by setActiveAlarms.
   * Used only so the status line is never a reassuring summary under an active alarm. Never read from or sent to the alarm engine.
   */
  activeAlarms: number;
  /** The skipper's confirmed passage, read only. Null when there is none to show, as with real boat data. */
  passage: PassageBrief | null;
  /** Set by the bridge. Applies a local card command and returns the refreshed snapshot. */
  onDecision?: (command: DecisionCommand) => WatchkeeperSnapshot;
};

export type WatchkeeperBridge = {
  /** extras.pressure is the outside barometer reading, used only for the trend strip. */
  sample(instant: EvidenceInstant, origin: Origin, extras?: { pressure?: LiveReading }): void;
  /** Acknowledge, snooze, accept or cancel on a decision card. Local only; accept goes through the executor, which sends nothing today. */
  decide(command: DecisionCommand): void;
  /** The number of active deterministic alarms the app shell already shows. Display only. */
  setActiveAlarms(count: number): void;
  /** The active passage as text. A changed passage withdraws choices and confirmations made under the earlier one. */
  setPassage(brief: PassageBrief): void;
  /** Re-age the last evidence when nothing new can be built, so a stopped feed turns stale. */
  tick(nowMs: number): void;
  /** Confirm or clear one piece of local context. Unconfirmed is the default and is never inferred. */
  setConstraint(name: ConstraintName, confirmed: boolean): void;
  /** Change the local sail state. Anything but mode "unknown" is recorded as skipper-manual. */
  setSailState(patch: Partial<SailState>): void;
  /** Bench replay. Load a scenario (null returns to the live feed). Ignored when the live feed is observed. */
  selectScenario(id: string | null): void;
  /** Move the replay by delta steps, clamped. Pauses at the last step. */
  stepReplay(delta: number): void;
  toggleReplayPlay(): void;
  resetReplay(): void;
  snapshot(): WatchkeeperSnapshot;
};

export type BridgeOptions = {
  historyShown?: number;
  recentAdvisories?: number;
  /** For tests: replaces the advisory step so failure isolation can be checked. */
  adviseStep?: typeof adviseGuarded;
  /** Runs accepted actions. Defaults to DISPLAY_ONLY_EXECUTOR, which sends nothing. */
  executor?: WatchkeeperActionExecutor;
};

const KN_MPS = 1852 / 3600;

/** One trend point from an observation. Wind only when valid; CPA only from valid contacts closing within the advisory horizon (30 min). */
export function trendSample(observation: Observation, instant: EvidenceInstant, pressure: LiveReading | null | undefined): TrendSample {
  const quality = (source: SourceId) => observation.sources.find((s) => s.source === source)?.quality;
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const windOk = quality("wind") === "valid" && instant.wind != null;
  const twsKn = windOk && finite(instant.wind?.speedTrueMps) ? instant.wind.speedTrueMps / KN_MPS : null;
  let twaDeg: number | null = null;
  if (windOk && finite(instant.wind?.angleTrueWaterRad)) {
    twaDeg = (instant.wind.angleTrueWaterRad * 180) / Math.PI;
    twaDeg = ((((twaDeg + 180) % 360) + 360) % 360) - 180;
  }
  let cpaNm: number | null = null;
  if (quality("ais") === "valid") {
    const closing = observation.contacts.filter((c) => c.quality === "valid" && finite(c.cpaM) && finite(c.tcpaS) && (c.tcpaS as number) >= 0 && (c.tcpaS as number) <= DEFAULT_ADVISORY_CONFIG.horizonS);
    if (closing.length) cpaNm = Math.min(...closing.map((c) => c.cpaM as number)) / 1852;
  }
  let pressureHpa: number | null = null;
  if (pressure && finite(pressure.value) && instant.nowMs - pressure.at <= PRESSURE_MAX_AGE_MS && pressure.at <= instant.nowMs + 1000) {
    pressureHpa = pressure.value / 100;
  }
  return { atMs: observation.nowMs, twsKn, twaDeg, cpaNm, pressureHpa };
}

const emptyDecision = (): DecisionUi => ({
  acknowledged: null,
  snooze: null,
  cancelled: [],
  accepted: null,
  lastRevalidationLoggedAtRev: null,
});

const unconfirmed = (): WatchkeeperConstraints => ({ seaRoomVerified: null, depthClear: null, visibilityClear: null, windLimitsKnown: null });

/** Skipper-declared context. The live watch and the bench replay each hold their own, so neither unlocks the other. */
type DeclaredContext = {
  constraints: WatchkeeperConstraints;
  until: Partial<Record<ConstraintName, number>>;
  expired: ConstraintName[];
  sailState: SailState;
};
const undeclared = (): DeclaredContext => ({ constraints: unconfirmed(), until: {}, expired: [], sailState: { ...DEFAULT_SAIL_STATE } });

/** Drop confirmations that have run out, or that a clock step back would stretch. */
function expireContext(context: DeclaredContext, nowMs: number): void {
  for (const name of CONSTRAINT_NAMES) {
    const until = context.until[name];
    if (until == null || (nowMs < until && until - nowMs <= CONTEXT_VALID_MS)) continue;
    delete context.until[name];
    context.constraints = { ...context.constraints, [name]: null };
    context.expired = [...context.expired, name];
  }
}

export function createWatchkeeperBridge(options: number | BridgeOptions = {}): WatchkeeperBridge {
  const opts: BridgeOptions = typeof options === "number" ? { historyShown: options } : options;
  const historyShown = opts.historyShown ?? 12;
  const recentShown = opts.recentAdvisories ?? 6;
  const adviseStep = opts.adviseStep ?? adviseGuarded;
  const executor = opts.executor ?? DISPLAY_ONLY_EXECUTOR;
  let trend: TrendSample[] = [];
  let watchStartMs: number | null = null;
  let pressure: LiveReading | null = null;
  let decisions: Record<string, DecisionUi> = {};
  let decisionLog: DecisionLogEntry[] = [];
  let followUps: FollowUp[] = [];
  let activeAlarms = 0;
  let passage: PassageBrief | null = null;
  let passageKey: string | null = null;
  const resetDecisions = () => {
    decisions = {};
    decisionLog = [];
    followUps = [];
  };
  const pushTrend = (seen: Observation, evidence: EvidenceInstant) => {
    const point = trendSample(seen, evidence, pressure);
    const last = trend[trend.length - 1];
    if (last && last.atMs === point.atMs) trend[trend.length - 1] = point;
    else trend.push(point);
    trend = trend.filter((p) => point.atMs - p.atMs <= TREND_WINDOW_MS).slice(-TREND_MAX_SAMPLES);
  };
  let state: ObserverState | null = null;
  let observation: Observation | null = null;
  let instant: EvidenceInstant | null = null;
  let failure: WatchkeeperFailure | null = null;
  let advisor: AdvisoryState | null = null;
  let advisoryFailure: WatchkeeperFailure | null = null;
  let watch = undeclared();
  let bench = undeclared();
  /** Time of the latest live sample or tick, which confirmations are timed against, even during a replay. */
  let clockMs: number | null = null;
  let liveOrigin: Origin | null = null;
  let replay: { scenarioId: string; stepIndex: number; playing: boolean } | null = null;
  const shownContext = () => (replay ? bench : watch);
  const contextView = (context: DeclaredContext) => ({
    constraints: { ...context.constraints },
    contextUntil: { ...context.until },
    contextExpired: [...context.expired],
    canConfirm: context === bench || clockMs != null,
    sailState: { ...context.sailState },
  });
  const passTime = (nowMs: number) => {
    if (!Number.isFinite(nowMs)) return;
    // Bench confirmations made before any live clock existed are timed from its first reading.
    if (clockMs == null) {
      for (const name of CONSTRAINT_NAMES) if (bench.constraints[name]) bench.until[name] ??= nowMs + CONTEXT_VALID_MS;
    }
    clockMs = nowMs;
    expireContext(watch, nowMs);
    expireContext(bench, nowMs);
  };
  let replayCache: { key: string; frame: ScenarioFrame; trend: TrendSample[] } | null = null;
  const replayFrame = (): { frame: ScenarioFrame; info: ReplayInfo; trend: TrendSample[] } | null => {
    if (!replay) return null;
    const scenario = scenarioById(replay.scenarioId);
    if (!scenario) {
      replay = null;
      return null;
    }
    const { constraints, sailState } = bench;
    const key = JSON.stringify([replay.scenarioId, replay.stepIndex, constraints, sailState]);
    if (replayCache?.key !== key) {
      const frames = replayScenario(scenario, { constraints, sailState }, replay.stepIndex);
      const frame = frames[frames.length - 1];
      const points = frames.map((f) => trendSample(f.observation, f.instant, null));
      replayCache = { key, frame, trend: points.filter((p) => frame.nowMs - p.atMs <= TREND_WINDOW_MS) };
    }
    const frame = replayCache.frame;
    return {
      trend: replayCache.trend,
      frame,
      info: {
        scenarioId: scenario.id,
        title: scenario.title,
        summary: scenario.summary,
        stepIndex: replay.stepIndex,
        stepCount: scenario.steps.length,
        elapsedS: frame.elapsedS,
        totalS: scenarioTotalS(scenario),
        playing: replay.playing,
        stepKind: frame.kind,
      },
    };
  };
  const moveReplay = (to: number) => {
    if (!replay) return;
    const count = scenarioById(replay.scenarioId)?.steps.length ?? 1;
    replay.stepIndex = Math.max(0, Math.min(count - 1, Math.floor(to)));
    if (replay.stepIndex >= count - 1) replay.playing = false;
  };

  /** A new watch (first sample, origin change, clock step back) starts a new advisor and unconfirmed context. */
  const startWatch = (origin: Origin) => {
    state = createObserver({ origin, id: "live" });
    observation = null;
    advisor = createAdvisor({ origin, id: "live" });
    advisoryFailure = null;
    watch = undeclared();
    trend = [];
    watchStartMs = null;
    resetDecisions();
  };
  const maybeLogRevalidation = (nowMs: number) => {
    const current = advisor?.current;
    if (!current) return;
    const rev = current.revision;
    const windConcerns = current.concerns.filter((c) => c.kind === "wind-rising" || c.kind === "wind-shift");
    const ids = current.kind === "traffic" && windConcerns.length ? [current.id, current.id + ":wind"] : [current.id];
    for (const id of ids) {
      const ui = decisions[id];
      if (!ui) continue;
      if (ui.lastRevalidationLoggedAtRev === rev) continue;
      const stale =
        (ui.accepted != null && ui.accepted.advisoryRevision !== rev) ||
        (ui.snooze != null && ui.snooze.advisoryRevision !== rev) ||
        (ui.acknowledged != null && ui.acknowledged.advisoryRevision !== rev) ||
        ui.cancelled.some((c) => c.advisoryRevision !== rev);
      if (stale) {
        const entry: DecisionLogEntry = {
          atMs: nowMs,
          card: id,
          type: "revalidated",
          text: "Situation revised — earlier choice needs review",
          sent: false,
        };
        decisionLog = [entry, ...decisionLog].slice(0, 50);
        ui.lastRevalidationLoggedAtRev = rev;
      }
    }
  };
  const stepAdvisor = (seen: Observation, evidence: EvidenceInstant) => {
    if (!advisor) advisor = createAdvisor({ origin: seen.origin, id: seen.id });
    let result: GuardedAdvice;
    try {
      result = adviseStep(advisor, seen, evidence, { constraints: { ...watch.constraints }, sailState: { ...watch.sailState } });
    } catch (error) {
      result = { ok: false, state: advisor, failure: { atMs: seen.nowMs, message: error instanceof Error ? error.message : String(error) } };
    }
    if (result.ok) {
      advisor = result.state;
      advisoryFailure = null;
      maybeLogRevalidation(seen.nowMs);
    } else {
      advisoryFailure = result.failure;
      if (/back in time/.test(result.failure.message)) advisor = null;
    }
  };
  const accept = (next: ObserverState, seen: Observation, evidence: EvidenceInstant) => {
    state = next;
    observation = seen;
    instant = evidence;
    failure = null;
    if (watchStartMs == null) watchStartMs = seen.nowMs;
    pushTrend(seen, evidence);
    stepAdvisor(seen, evidence);
  };
  const replayExtras = () => ({
    activeAlarms,
    passage,
    decisions: structuredClone(decisions),
    decisionLog: [...decisionLog],
    followUps: structuredClone(followUps),
    onDecision(command: DecisionCommand) {
      bridge.decide(command);
      return bridge.snapshot();
    },
    allowReplay: liveOrigin !== "observed",
    scenarios: WATCHKEEPER_SCENARIOS.map((s) => ({ id: s.id, title: s.title })),
    onReplay(action: ReplayAction) {
      if (action.type === "select") bridge.selectScenario(action.id);
      else if (action.type === "step") bridge.stepReplay(action.delta);
      else if (action.type === "play") bridge.toggleReplayPlay();
      else bridge.resetReplay();
      return bridge.snapshot();
    },
  });
  const snapshot = (): WatchkeeperSnapshot => {
    const shown = replayFrame();
    if (shown) {
      const { frame, info } = shown;
      return {
        trend: shown.trend,
        watchStartMs: frame.nowMs - frame.elapsedS * 1000,
        origin: "simulated",
        observation: frame.observation,
        instant: frame.instant,
        failure: null,
        history: [...frame.observer.events].reverse().slice(0, historyShown),
        advisory: { current: frame.advisor.current, recent: [...frame.advisor.history].reverse().slice(0, recentShown), failure: null },
        ...contextView(bench),
        onConstraint(name, confirmed) {
          bridge.setConstraint(name, confirmed);
          return bridge.snapshot();
        },
        onSail(patch) {
          bridge.setSailState(patch);
          return bridge.snapshot();
        },
        replay: info,
        ...replayExtras(),
      };
    }
    return liveSnapshot();
  };
  const liveSnapshot = (): WatchkeeperSnapshot => ({
    trend: [...trend],
    watchStartMs,
    replay: null,
    ...replayExtras(),
    origin: state?.origin ?? observation?.origin ?? null,
    observation,
    instant,
    failure,
    history: state ? [...state.events].reverse().slice(0, historyShown) : [],
    advisory: {
      current: advisoryFailure ? null : (advisor?.current ?? null),
      recent: advisor ? [...advisor.history].reverse().slice(0, recentShown) : [],
      failure: advisoryFailure,
    },
    ...contextView(watch),
    onConstraint(name, confirmed) {
      bridge.setConstraint(name, confirmed);
      return bridge.snapshot();
    },
    onSail(patch) {
      bridge.setSailState(patch);
      return bridge.snapshot();
    },
  });
  const bridge: WatchkeeperBridge = {
    sample(next, origin, extras) {
      liveOrigin = origin;
      if (extras && "pressure" in extras) pressure = extras.pressure ?? null;
      // Observed data is never masked by a bench scenario. A running replay advances one step per sample.
      if (origin === "observed") replay = null;
      else if (replay?.playing) moveReplay(replay.stepIndex + 1);
      if (!state || state.origin !== origin) startWatch(origin);
      passTime(next.nowMs);
      const result = observeGuarded(state as ObserverState, next);
      if (result.ok) {
        accept(result.state, result.observation, next);
        return;
      }
      failure = result.failure;
      // A clock that stepped backwards starts a fresh watch instead of stalling forever.
      if (/back in time/.test(result.failure.message)) {
        state = null;
        advisor = null;
      }
    },
    tick(nowMs) {
      if (!state?.lastInstant) return;
      passTime(nowMs);
      try {
        const result = expire(state, nowMs);
        accept(result.state, result.observation, { ...state.lastInstant, nowMs });
      } catch (error) {
        failure = { atMs: nowMs, message: error instanceof Error ? error.message : String(error) };
      }
    },
    setConstraint(name, confirmed) {
      if (!CONSTRAINT_NAMES.includes(name)) return;
      const context = shownContext();
      // Without a live clock a live confirmation could not be timed, so it is not taken and the view says why.
      // The bench is simulated and needs no feed: its confirmation is timed once a clock exists.
      const confirm = confirmed && (context === bench || clockMs != null);
      context.constraints = { ...context.constraints, [name]: confirm ? true : null };
      context.expired = context.expired.filter((n) => n !== name);
      if (confirm && clockMs != null) context.until[name] = clockMs + CONTEXT_VALID_MS;
      else delete context.until[name];
      // Re-assess the last evidence at the same instant so the view reflects the change at once.
      if (observation && instant && !failure) stepAdvisor(observation, instant);
    },
    setSailState(patch) {
      const context = shownContext();
      const merged = { ...context.sailState, ...patch };
      context.sailState = normalizeSailState({ ...merged, source: merged.mode === "unknown" ? "unknown" : "skipper-manual" });
      if (observation && instant && !failure) stepAdvisor(observation, instant);
    },
    setActiveAlarms(count) {
      activeAlarms = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    },
    setPassage(brief) {
      passage = brief.state === "off" ? null : brief;
      const before = passageKey;
      // An unreadable record says nothing about a change, so the last known passage stays the reference.
      if (brief.state !== "unreadable" && brief.state !== "off") passageKey = brief.key;
      if (before === null || before === passageKey) return;
      for (const name of CONSTRAINT_NAMES) {
        if (!watch.constraints[name]) continue;
        watch.constraints = { ...watch.constraints, [name]: null };
        delete watch.until[name];
        watch.expired = [...watch.expired.filter((n) => n !== name), name];
      }
      // A replay's choices belong to the bench, not to this passage.
      if (!replay) {
        for (const ui of Object.values(decisions)) {
          ui.snooze = null;
          for (const made of [ui.acknowledged, ui.accepted, ...ui.cancelled]) if (made) made.advisoryRevision = -1;
        }
      }
      const atMs = clockMs ?? observation?.nowMs;
      if (atMs != null) decisionLog = [{ atMs, card: "passage", type: "revalidated" as const, text: "Passage changed — earlier choices and confirmations need review", sent: false }, ...decisionLog].slice(0, 50);
      if (observation && instant && !failure) stepAdvisor(observation, instant);
    },
    decide(command) {
      const shown = bridge.snapshot();
      const nowMs = shown.observation?.nowMs;
      if (nowMs == null) return;
      const closeFollowUp = (item: FollowUp, why: string) => {
        followUps = followUps.filter((f) => f !== item);
        const seen = observedSince(item, situationOf(shown, item.contactId)).join("; ");
        const text = why + " · " + item.label + " · " + (item.report ? "you reported you " + REPORT_TEXT[item.report.what] : "not reported whether it was done") + " · " + seen;
        decisionLog = [{ atMs: nowMs, card: item.id, type: "closed" as const, text, sent: false }, ...decisionLog].slice(0, 50);
      };
      const followed = followUps.find((f) => f.id === command.card);
      if (followed) {
        if (command.type === "follow-close") return closeFollowUp(followed, "Follow-up closed");
        const what = REPORT_COMMAND[command.type];
        if (what === undefined) return;
        if (what === null && !followed.report) return;
        followed.report = what && { what, atMs: nowMs };
        const text = what
          ? "You reported you " + REPORT_TEXT[what] + " · " + followed.label + " · your own report, not verified"
          : "Report taken back · " + followed.label;
        decisionLog = [{ atMs: nowMs, card: followed.id, type: "reported" as const, text, sent: false }, ...decisionLog].slice(0, 50);
        return;
      }
      const card = decisionCards(shown).find((c) => c.id === command.card);
      if (!card) return;
      const ui = (decisions[card.id] ??= emptyDecision());
      const log = (type: DecisionLogEntry["type"], text: string, sent = false) => {
        decisionLog = [{ atMs: nowMs, card: card.id, type, text, sent }, ...decisionLog].slice(0, 50);
      };
      const rev = card.advisory.revision;
      if (command.revision != null && command.revision !== rev) {
        log("refused", "Situation revised before your choice was recorded — nothing recorded, review again");
        return;
      }
      if (command.type === "acknowledge") {
        if (ui.acknowledged == null || ui.acknowledged.advisoryRevision !== rev) {
          ui.acknowledged = { atMs: nowMs, advisoryRevision: rev };
        }
        log("acknowledged", "Seen · " + card.summary);
      } else if (command.type === "snooze") {
        const minutes = Number.isFinite(command.minutes) && command.minutes > 0 ? Math.min(60, command.minutes) : SNOOZE_MINUTES;
        ui.snooze = { untilMs: nowMs + minutes * 60_000, advisoryRevision: rev };
        log("snoozed", "Snoozed " + minutes + " min · " + card.summary);
      } else if (command.type === "unsnooze") {
        ui.snooze = null;
      } else if (command.type === "accept" || command.type === "cancel") {
        const proposal = card.proposals.find((p) => p.option.id === command.optionId);
        if (!proposal) return;
        if (command.type === "cancel") {
          const already = ui.cancelled.some((c) => c.optionId === proposal.option.id && c.advisoryRevision === rev);
          if (!already) ui.cancelled.push({ optionId: proposal.option.id, advisoryRevision: rev });
          log("cancelled", "Dismissed · " + actionLabel(proposal.action) + " · " + card.summary);
        } else {
          // Display-only today: the executor sends nothing and says where to make the change.
          const result = executor.execute(proposal.action, { confirmedBySkipper: true, atMs: nowMs });
          ui.accepted = {
            optionId: proposal.option.id,
            atMs: nowMs,
            advisoryRevision: rev,
            label: actionLabel(proposal.action),
            message: result.message,
            sent: result.sent,
          };
          if (ui.acknowledged == null || ui.acknowledged.advisoryRevision !== rev) {
            ui.acknowledged = { atMs: nowMs, advisoryRevision: rev };
          }
          ui.snooze = null;
          log("accepted", "Skipper chose · " + actionLabel(proposal.action) + " (" + actionDetail(proposal.action) + ") · " + (result.sent ? "sent by " + result.executor : "nothing sent to the boat"), result.sent);
          const contactId = card.advisory.primary?.id ?? null;
          followUps = [{
            id: "follow:" + card.id + ":" + rev,
            label: actionLabel(proposal.action),
            chosenAtMs: nowMs,
            contactId,
            contactLabel: card.advisory.primary?.label ?? null,
            before: situationOf(shown, contactId),
            report: null,
          }, ...followUps.filter((f) => f.id !== "follow:" + card.id + ":" + rev)];
          while (followUps.length > FOLLOW_UP_MAX) closeFollowUp(followUps[followUps.length - 1], "Follow-up closed to make room");
        }
      }
    },
    selectScenario(id) {
      if (liveOrigin === "observed") {
        replay = null;
        return;
      }
      resetDecisions();
      bench = undeclared();
      replay = id && scenarioById(id) ? { scenarioId: id, stepIndex: 0, playing: false } : null;
    },
    stepReplay(delta) {
      if (replay && Number.isFinite(delta)) moveReplay(replay.stepIndex + delta);
    },
    toggleReplayPlay() {
      if (!replay || liveOrigin === "observed") return;
      const count = scenarioById(replay.scenarioId)?.steps.length ?? 1;
      if (replay.playing) replay.playing = false;
      else {
        // Playing from the last step starts again from the beginning.
        if (replay.stepIndex >= count - 1) replay.stepIndex = 0;
        replay.playing = true;
      }
    },
    resetReplay() {
      if (replay) replay = { scenarioId: replay.scenarioId, stepIndex: 0, playing: false };
    },
    snapshot,
  };
  return bridge;
}

const KN = 1852 / 3600;

const SOURCE_LABEL: Record<SourceId, string> = {
  "own-fix": "Own position",
  "own-motion": "Course & speed",
  heading: "Heading",
  wind: "True wind",
  ais: "AIS traffic",
};

const QUALITY_LABEL: Record<Quality, string> = {
  valid: "Valid",
  stale: "Stale",
  missing: "Missing",
  invalid: "Invalid",
  estimated: "Estimated",
};

const KIND_LABEL: Record<ConcernKind, string> = {
  "contact-closing": "Contact closing",
  "contact-course-change": "Contact course change",
  "wind-rising": "Wind rising",
  "wind-shift": "Wind shift",
};

const REASON_LABEL: Record<string, string> = {
  cleared: "no longer developing",
  "input-stale": "input went stale",
  "input-missing": "input missing",
  "input-invalid": "input invalid",
  "not-assessable": "not assessable",
  "contact-dropped": "contact dropped",
};

export function formatAge(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return "no data";
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s ago`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} h ${min % 60} min ago`;
}

export function formatClock(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function degrees(rad: number): string {
  let deg = Math.round((rad * 180) / Math.PI) % 360;
  if (deg < 0) deg += 360;
  return `${String(deg).padStart(3, "0")}°`;
}

function span(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 120 ? `${s} s` : `${Math.round(s / 60)} min`;
}

export function describeEvidence(concern: Pick<OpenConcern, "kind" | "evidence">): string {
  const e = concern.evidence;
  let change: string;
  if (e.unit === "m") change = `CPA ${(e.from / 1852).toFixed(2)} → ${(e.to / 1852).toFixed(2)} NM`;
  else if (e.unit === "mps") change = `TWS ${(e.from / KN).toFixed(1)} → ${(e.to / KN).toFixed(1)} kn`;
  else change = `${concern.kind === "wind-shift" ? "TWD" : "COG"} ${degrees(e.from)} → ${degrees(e.to)}`;
  const source = e.origin === "observed" ? "observed" : "simulated";
  return `${change} over ${span(e.toMs - e.fromMs)} · ${e.samples} samples · ${source}`;
}

function sourceAge(source: SourceId, instant: EvidenceInstant | null): number | null {
  if (!instant) return null;
  if (source === "wind") return instant.wind?.observedAtMs == null ? null : instant.nowMs - instant.wind.observedAtMs;
  if (source === "ais") {
    const times = instant.contacts.map((c) => c.observedAtMs).filter((t) => Number.isFinite(t));
    return times.length ? instant.nowMs - Math.max(...times) : null;
  }
  return instant.own.observedAtMs == null ? null : instant.nowMs - instant.own.observedAtMs;
}

function sourceNote(source: SourceId, quality: Quality, observation: Observation): string {
  if (source !== "ais") return "";
  if (quality === "missing") return "No AIS reports. Silence is not clear water.";
  if (quality === "stale") return "Only stale contacts. Silence is not clear water.";
  const n = observation.contacts.length;
  return `${n} contact${n === 1 ? "" : "s"} tracked`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function subjectLabel(subject: string, observation: Observation): string {
  if (subject === "wind") return "Wind";
  if (subject === "own") return "Own ship";
  return observation.contacts.find((c) => c.id === subject)?.label ?? subject.replace(/^vessels\.urn:mrn:imo:mmsi:/, "MMSI ");
}

function eventText(event: ObserverEvent, observation: Observation): string {
  if (event.type === "source-changed") {
    return `${SOURCE_LABEL[event.source]}: ${QUALITY_LABEL[event.from]} → ${QUALITY_LABEL[event.to]}`;
  }
  const who = subjectLabel(event.subject, observation);
  if (event.type === "concern-opened") return `Opened · ${KIND_LABEL[event.kind]} · ${who}`;
  return `Closed · ${KIND_LABEL[event.kind]} · ${who} · ${REASON_LABEL[event.reason] ?? event.reason}`;
}

/** Changes when what the panel shows changes, including ages to the second. */
export function watchkeeperViewKey(snapshot: WatchkeeperSnapshot, nowMs: number): string {
  return JSON.stringify([
    snapshot.observation?.nowMs ?? null,
    snapshot.failure?.message ?? null,
    snapshot.history.length,
    snapshot.history[0]?.atMs ?? null,
    snapshot.advisory.current?.id ?? null,
    snapshot.advisory.current?.updatedAtMs ?? null,
    snapshot.advisory.current?.revision ?? null,
    snapshot.advisory.recent.length,
    snapshot.advisory.failure?.message ?? null,
    CONSTRAINT_NAMES.map((name) => [snapshot.constraints[name], snapshot.contextUntil[name]]),
    snapshot.contextExpired,
    snapshot.canConfirm,
    snapshot.sailState,
    snapshot.allowReplay,
    snapshot.replay ? [snapshot.replay.scenarioId, snapshot.replay.stepIndex, snapshot.replay.playing] : null,
    snapshot.decisions,
    snapshot.followUps,
    snapshot.decisionLog.length,
    snapshot.trend.length,
    snapshot.trend[snapshot.trend.length - 1] ?? null,
    snapshot.watchStartMs,
    snapshot.activeAlarms,
    snapshot.passage,
    Math.floor(nowMs / 1000),
  ]);
}

const CONSTRAINT_LABEL: Record<ConstraintName, string> = {
  seaRoomVerified: "Sea room checked, enough",
  depthClear: "Depth checked, enough",
  visibilityClear: "Visibility checked, enough",
  windLimitsKnown: "Wind limits known",
};

const OUTCOME_LABEL: Record<OptionOutcome, string> = {
  clear: "No conflict with tracked AIS contacts",
  insufficient: "Still inside the review distance",
  conflicted: "Second-contact conflict",
  "sailing-check": "Sailing check",
};

const WITHDRAWAL_LABEL: Record<WithdrawalReason, string> = {
  cleared: "no longer developing",
  "input-stale": "input went stale",
  "input-missing": "input missing",
  "input-invalid": "input invalid",
  "not-assessable": "not assessable",
  "contact-dropped": "contact dropped",
  "primary-changed": "another contact became the primary",
  "option-conflicted": "the listed option now conflicts with another contact",
  "option-invalid": "the listed option no longer holds",
  "constraints-unverified": "context no longer confirmed",
  superseded: "superseded by a traffic advisory",
};

const nm = (m: number) => (m / 1852).toFixed(2);
const minutes = (s: number | null) => (s == null ? "no relative motion" : `${Math.max(0, Math.round(s / 60))} min`);

const SAILING_FLAG_TEXT: Record<AdvisoryOption["sailingFlags"][number], string> = {
  "near-gybe": "wind near dead astern (possible gybe)",
  "head-to-wind": "close to head to wind",
  "tack-required": "a tack is required",
  "gybe-required": "a gybe is required",
  "sail-change-needed": "a sail change is needed",
  "powering-up": "powering up with full sail in strong breeze",
};

function optionRow(option: AdvisoryOption, leading: boolean): HTMLElement {
  const row = el("li", "wk-option");
  row.dataset.option = option.id;
  row.dataset.outcome = option.outcome;
  const title = el("div", "wk-option-title");
  title.append(el("strong", undefined, option.label));
  const chip = el("span", "wk-outcome", option.kind === "hold" && option.outcome === "insufficient" ? "Baseline · still closes" : OUTCOME_LABEL[option.outcome]);
  chip.dataset.outcome = option.outcome;
  title.append(chip);
  if (leading) title.append(el("span", "wk-leading", "Listed first for review"));
  row.append(title);
  row.append(el("span", "wk-option-line", `Primary contact: CPA ${nm(option.primaryCpaM)} NM in ${minutes(option.primaryTcpaS)}`));
  for (const conflict of option.conflicts) {
    const line = el(
      "span",
      "wk-option-line wk-conflict",
      `Conflicts with ${conflict.label}: projected CPA ${nm(conflict.cpaM)} NM in ${minutes(conflict.tcpaS)} (${nm(conflict.holdCpaM)} NM if present course is held)`,
    );
    line.dataset.contact = conflict.contactId;
    row.append(line);
  }
  if (option.sailingFlags.length) {
    const line = el("span", "wk-option-line wk-sailing", `Sailing check: ${option.sailingFlags.map((flag) => SAILING_FLAG_TEXT[flag]).join(", ")}`);
    line.dataset.flags = option.sailingFlags.join(" ");
    row.append(line);
    const rig = option.notes.filter((note) => /poled out|Drifter|trim or reef|no boom/.test(note));
    for (const note of rig) row.append(el("span", "wk-option-line", note));
  }
  return row;
}

const MODE_LABEL: Record<SailState["mode"], string> = { unknown: "Unknown", sailing: "Sailing", motorsailing: "Motorsailing", motoring: "Motoring" };
const MAIN_LABEL: Record<SailState["mainsail"], string> = { down: "Down", full: "Full", r1: "R1", r2: "R2", r3: "R3" };
const GENOA_LABEL: Record<SailState["genoa"], string> = { off: "Off", full: "Full", reefed: "Reefed" };
const MODIFIERS = [
  ["staysail", "Staysail"],
  ["drifter", "Drifter"],
  ["poledOut", "Poled out"],
] as const;

/** Point of sail from the live evidence, or null when wind is not valid. */
export function livePointOfSail(snapshot: WatchkeeperSnapshot) {
  const wind = snapshot.observation?.sources.find((s) => s.source === "wind");
  const twa = snapshot.instant?.wind?.angleTrueWaterRad;
  if (wind?.quality !== "valid" || typeof twa !== "number") return null;
  return classifyPointOfSail(twa);
}

/** The mounted panel that holds a control. Rendered children may come from a throwaway tree, so the live ancestor wins. */
function panelOf(node: Element, fallback: HTMLElement): HTMLElement {
  return (node.closest(".watchkeeper") as HTMLElement | null) ?? fallback;
}

function rerender(root: HTMLElement, fresh: WatchkeeperSnapshot | undefined, selector: string): void {
  if (!fresh) return;
  const mount = mounts.get(root);
  if (mount) {
    mount.snapshot = mount.read();
    patchElement(root, renderWatchkeeper(withRefresh(mount.snapshot, root), Date.now()));
    (root.querySelector(selector) as HTMLElement | null)?.focus?.();
    return;
  }
  if (fresh.onRefresh) {
    fresh.onRefresh(selector);
    return;
  }
  if (!root.parentElement) return;
  const next = renderWatchkeeper(fresh, Date.now());
  root.replaceWith(next);
  (next.querySelector(selector) as HTMLInputElement | null)?.focus?.();
}

function replayStrip(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement {
  const strip = el("section", "wk-replay");
  strip.dataset.replayStrip = snapshot.replay ? "active" : "idle";
  const head = el("div", "wk-advice-head");
  head.append(el("h2", undefined, "Bench scenario replay"), el("span", "wk-badge wk-review", "Local bench replay — simulated data only, nothing is sent to the boat"));
  strip.append(head);
  const controls = el("div", "wk-replay-controls");
  const select = el("select", "wk-replay-select");
  select.dataset.watchkeeperReplay = "select";
  select.setAttribute("aria-label", "Bench scenario");
  const live = el("option", undefined, "Live simulated feed");
  live.value = "";
  select.append(live);
  for (const scenario of snapshot.scenarios) {
    const option = el("option", undefined, scenario.title);
    option.value = scenario.id;
    if (snapshot.replay?.scenarioId === scenario.id) option.setAttribute("selected", "");
    select.append(option);
  }
  if (!snapshot.replay) live.setAttribute("selected", "");
  select.addEventListener("change", () => {
    const picked = [...select.querySelectorAll("option")].find((option) => option.selected)?.getAttribute("value") ?? select.value;
    const id = picked || null;
    const panel = panelOf(select, root);
    const live = mounts.get(panel)?.snapshot ?? snapshot;
    rerender(panel, live.onReplay?.({ type: "select", id }), '[data-watchkeeper-replay="select"]');
  });
  controls.append(select);
  const replay = snapshot.replay;
  if (replay) {
    const button = (key: string, label: string, action: ReplayAction, disabled: boolean) => {
      const b = el("button", "wk-replay-button", label);
      b.type = "button";
      b.dataset.watchkeeperReplay = key;
      if (disabled) b.setAttribute("disabled", "");
      b.addEventListener("click", () => {
        const panel = panelOf(b, root);
        const live = mounts.get(panel)?.snapshot ?? snapshot;
        rerender(panel, live.onReplay?.(action), `[data-watchkeeper-replay="${key}"]`);
      });
      return b;
    };
    const last = replay.stepIndex >= replay.stepCount - 1;
    controls.append(
      button("prev", "Step back", { type: "step", delta: -1 }, replay.stepIndex <= 0),
      button("play", replay.playing ? "Pause" : "Play", { type: "play" }, false),
      button("next", "Step forward", { type: "step", delta: 1 }, last),
      button("reset", "Reset", { type: "reset" }, replay.stepIndex === 0 && !replay.playing),
    );
  }
  strip.append(controls);
  if (replay) {
    strip.append(el("p", "wk-replay-summary", replay.summary));
    const progress = el(
      "p",
      "wk-replay-progress",
      `t = ${Math.round(replay.elapsedS)} s / ${Math.round(replay.totalS)} s · Step ${replay.stepIndex + 1} / ${replay.stepCount}${replay.stepKind === "expire" ? " · feed stopped, evidence ageing" : ""}${replay.playing ? " · playing" : ""}`,
    );
    progress.dataset.progress = String(replay.stepIndex);
    strip.append(progress);
    strip.append(el("p", "wk-context-note", "The context boxes and sail state below apply to the whole replay, so you can pause at a step and change them."));
  } else {
    strip.append(el("p", "wk-context-note", "Pick a scenario to step through a simulated encounter. It changes only what this view shows."));
  }
  return strip;
}

function sailSelector(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement {
  const sail = snapshot.sailState;
  const box = el("fieldset", "wk-context wk-sail");
  box.dataset.sailMode = sail.mode;
  box.append(el("legend", undefined, "Sail state (local view only)"));
  const pill = (group: string, key: string, value: string, label: string, type: "radio" | "checkbox", checked: boolean, patch: (on: boolean) => Partial<SailState>) => {
    const wrap = el("label", "wk-pill");
    const input = el("input");
    input.type = type;
    if (type === "radio") input.name = "wk-sail-" + group;
    input.value = value;
    input.checked = checked;
    input.dataset.watchkeeperSail = key;
    const selector = type === "radio" ? `[data-watchkeeper-sail="${key}"][value="${value}"]` : `[data-watchkeeper-sail="${key}"]`;
    input.addEventListener("change", () => {
      const panel = panelOf(input, root);
      const live = mounts.get(panel)?.snapshot ?? snapshot;
      rerender(panel, live.onSail?.(patch(input.checked)), selector);
    });
    wrap.append(input, el("span", undefined, label));
    return wrap;
  };
  const row = (title: string, ...items: HTMLElement[]) => {
    const r = el("div", "wk-pill-row");
    r.append(el("span", "wk-pill-title", title), ...items);
    return r;
  };
  box.append(row("Mode", ...PROPULSION_MODES.map((mode) => pill("mode", "mode", mode, MODE_LABEL[mode], "radio", sail.mode === mode, () => ({ mode })))));
  if (sail.mode === "sailing" || sail.mode === "motorsailing") {
    box.append(row("Mainsail", ...MAINSAIL_STATES.map((m) => pill("mainsail", "mainsail", m, MAIN_LABEL[m], "radio", sail.mainsail === m, () => ({ mainsail: m })))));
    box.append(row("Genoa", ...GENOA_STATES.map((g) => pill("genoa", "genoa", g, GENOA_LABEL[g], "radio", sail.genoa === g, () => ({ genoa: g })))));
    box.append(
      row(
        "Also",
        ...MODIFIERS.map(([key, label]) => pill(key, key, "on", label, "checkbox", sail[key], (on) => ({ [key]: on }))),
      ),
    );
  }
  box.append(
    el(
      "p",
      "wk-context-note",
      sail.mode === "unknown"
        ? "Unknown: sailing checks assume the boat is under sail. Declaring sails adds rig checks (poled out, drifter, full sail in strong breeze)."
        : sail.mode === "motoring"
          ? "Motoring: gybe, tack and sail-change checks are not applied."
          : "Used only to check review options in this view. Nothing is sent to the boat.",
    ),
  );
  return box;
}

/** Advisory body with the full narration, provenance and every evaluated option. Lives in the card's "Full reasoning" drawer. */
function advisoryDetail(current: AdvisoryRecord): HTMLElement {
  const narration = narrateAdvisory(current);
  const body = el("div", "wk-advice-body");
  body.dataset.advisory = current.id;
  body.dataset.kind = current.kind;
  body.dataset.status = current.status;
  body.append(el("p", "wk-advice-headline", narration.headline));
  const lines = el("ul", "wk-advice-lines");
  for (const line of narration.lines) lines.append(el("li", undefined, line));
  body.append(lines);
  const p = current.provenance;
  body.append(
    el(
      "p",
      "wk-provenance",
      (p.origin === "observed" ? "Observed" : "Simulated") + " data · " + current.id + " · opened " + formatClock(current.openedAtMs) + " · assessed " + formatClock(p.assessedAtMs) +
        (p.evidenceFromMs != null && p.evidenceToMs != null ? " · evidence " + formatClock(p.evidenceFromMs) + "–" + formatClock(p.evidenceToMs) : "") +
        ` · from ${p.concernKeys.length} concern${p.concernKeys.length === 1 ? "" : "s"}` + (p.degraded ? " · coverage degraded" : ""),
    ),
  );
  if (current.status === "options") {
    const options = el("section", "wk-options");
    options.append(el("h3", undefined, "Every evaluated option (projections, not instructions)"));
    const list = el("ul", "wk-list");
    for (const option of current.options) list.append(optionRow(option, option.id === current.leadingOptionId));
    options.append(list);
    body.append(options);
  } else if (current.status === "suppressed") {
    const held = el("section", "wk-options wk-options-withheld");
    held.append(el("h3", undefined, "Options withheld until this is confirmed or restored"));
    const list = el("ul", "wk-list");
    for (const reason of current.suppressedReasons) {
      const row = el("li", undefined, reason.replace(/-/g, " ").replace(":", " · "));
      row.dataset.reason = reason;
      list.append(row);
    }
    held.append(list);
    body.append(held);
  }
  return body;
}

// ---- Decision cards ---------------------------------------------------------------------------

export type Proposal = { option: AdvisoryOption; action: WatchkeeperAction };

export type DecisionCard = {
  /** Card id: the advisory id, plus ":wind" for the wind card split from a traffic advisory. */
  id: string;
  advisory: AdvisoryRecord;
  kind: "traffic" | "conditions";
  /** One sentence with the real numbers. */
  what: string;
  /** Short form for the status line and the history. */
  summary: string;
  /** Time to act in seconds when known (time to closest approach), else null. */
  dueS: number | null;
  /** At most two, each a structured action. Cancelled ones are left out. */
  proposals: Proposal[];
  /** One line saying why nothing (or nothing more) is proposed, or null. */
  withheld: string | null;
  ui: DecisionUi;
};

export const MAX_DECISION_CARDS = 2;

const SIDE_TEXT: Record<string, string> = { ahead: "ahead", starboard: "to starboard", port: "to port", astern: "astern" };

const humanReason = (reason: string) =>
  reason
    .replace(/^.*:/, "")
    .replace(/-unverified$/, " not confirmed")
    .replace(/-/g, " ");

function windWhat(concerns: AdvisoryRecord["concerns"]): string | null {
  const parts: string[] = [];
  for (const c of concerns) {
    const e = c.evidence;
    const over = " over " + span(e.toMs - e.fromMs);
    if (c.kind === "wind-rising") parts.push(`True wind up from ${(e.from / KN).toFixed(1)} to ${(e.to / KN).toFixed(1)} kn${over}`);
    if (c.kind === "wind-shift") parts.push("Wind shifted " + Math.round(Math.abs(angleDiff(e.to, e.from)) * 180 / Math.PI) + "° (TWD " + degrees(e.from) + " → " + degrees(e.to) + ")" + over);
  }
  return parts.length ? parts.join("; ") + "." : null;
}

/**
 * The decision cards for a snapshot, at most MAX_DECISION_CARDS. The current advisory is the first
 * card. When a traffic advisory also carries wind concerns, those get a second card of their own, so a
 * closing ship and a rising wind are two separate decisions. No card while the observer is stopped.
 */
export function decisionCards(snapshot: WatchkeeperSnapshot): DecisionCard[] {
  const current = snapshot.advisory.current;
  if (!current || snapshot.failure || !snapshot.observation) return [];
  const ui = (id: string) => snapshot.decisions?.[id] ?? emptyDecision();
  const instant = snapshot.instant;
  const quality = (source: SourceId) => snapshot.observation?.sources.find((x) => x.source === source)?.quality ?? "missing";
  const own = {
    headingRad: instant?.own.headingRad ?? null,
    sogMps: instant?.own.sogMps ?? null,
    headingValid: quality("heading") === "valid",
  };
  const cards: DecisionCard[] = [];
  const windConcerns = current.concerns.filter((c) => c.kind === "wind-rising" || c.kind === "wind-shift");
  const sailWithheld = () =>
    quality("wind") !== "valid"
      ? "Can't suggest a sail change: wind data " + quality("wind") + "."
      : "No sail change proposed: Watchkeeper does not evaluate sail plans yet. Sails set: " + sailText(snapshot.sailState) + ".";
  if (current.kind === "traffic") {
    const primary = current.primary;
    const id = current.id;
    const state = ui(id);
    const who = primary ? "AIS contact " + primary.label + (primary.side ? " " + SIDE_TEXT[primary.side] : "") : "An AIS contact";
    const what =
      primary && primary.cpaM != null
        ? who + " closes to " + nm(primary.cpaM) + " NM in " + minutes(primary.tcpaS) + " if both hold course and speed."
        : who + " is closing; its closest approach cannot be computed.";
    const summary = primary && primary.cpaM != null ? "Ship " + primary.label + " CPA " + nm(primary.cpaM) + " NM in " + minutes(primary.tcpaS) : "Contact closing";
    let proposals: Proposal[] = [];
    let withheld: string | null = null;
    if (current.status === "options") {
      const order = [current.leadingOptionId, ...current.options.map((o) => o.id)];
      const clear = current.options.filter((o) => o.kind !== "hold" && o.outcome === "clear");
      clear.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
      const rev = current.revision;
      const currentlyCancelled = (optionId: string) =>
        state.cancelled.some((c) => c.optionId === optionId && c.advisoryRevision === rev);
      const currentlyAccepted = (optionId: string) =>
        state.accepted != null && state.accepted.optionId === optionId && state.accepted.advisoryRevision === rev;
      for (const option of clear) {
        // Cancellations on earlier revisions are stale: the option re-appears for review.
        if (currentlyCancelled(option.id) && !currentlyAccepted(option.id)) continue;
        const action = actionFromOption(option, own);
        if (action) proposals.push({ option, action });
      }
      proposals = proposals.slice(0, 2);
      if (!clear.length) withheld = "No evaluated change keeps every tracked AIS contact outside the review distance. See the full reasoning.";
      else if (!proposals.length) withheld = "You dismissed every option. See the full reasoning for all options.";
    } else if (current.status === "suppressed") {
      withheld = "Can't suggest a course change: " + current.suppressedReasons.map(humanReason).join(", ") + ". Confirm context under Change setup.";
    }
    cards.push({ id, advisory: current, kind: "traffic", what, summary, dueS: primary?.tcpaS ?? null, proposals, withheld, ui: state });
    const wind = windWhat(windConcerns);
    if (wind) {
      const wid = id + ":wind";
      cards.push({ id: wid, advisory: current, kind: "conditions", what: wind, summary: wind.replace(/\.$/, ""), dueS: null, proposals: [], withheld: sailWithheld(), ui: ui(wid) });
    }
  } else {
    const what =
      windWhat(windConcerns) ??
      current.concerns.map((c) => KIND_LABEL[c.kind] + " · " + (snapshot.observation ? subjectLabel(c.subject, snapshot.observation) : c.subject) + " · " + describeEvidence(c)).join("; ");
    cards.push({
      id: current.id,
      advisory: current,
      kind: "conditions",
      what,
      summary: what.replace(/\.$/, ""),
      dueS: null,
      proposals: [],
      withheld: windConcerns.length ? sailWithheld() : null,
      ui: ui(current.id),
    });
  }
  return cards.slice(0, MAX_DECISION_CARDS);
}

type CardState = "open" | "acknowledged" | "snoozed" | "accepted";

function cardState(card: DecisionCard, nowMs: number | null): CardState {
  // State bound to an older advisory revision is stale: the card returns to open review.
  const rev = card.advisory.revision;
  if (card.ui.accepted && card.ui.accepted.advisoryRevision === rev) return "accepted";
  if (
    card.ui.snooze &&
    card.ui.snooze.advisoryRevision === rev &&
    nowMs != null &&
    nowMs < card.ui.snooze.untilMs
  ) {
    return "snoozed";
  }
  if (card.ui.acknowledged && card.ui.acknowledged.advisoryRevision === rev) return "acknowledged";
  return "open";
}

/** True when any stored decision state on this card points to an earlier advisory revision. */
function cardHasStaleState(card: DecisionCard): boolean {
  const rev = card.advisory.revision;
  return (
    (card.ui.accepted != null && card.ui.accepted.advisoryRevision !== rev) ||
    (card.ui.snooze != null && card.ui.snooze.advisoryRevision !== rev) ||
    (card.ui.acknowledged != null && card.ui.acknowledged.advisoryRevision !== rev) ||
    card.ui.cancelled.some((c) => c.advisoryRevision !== rev)
  );
}

function sailText(sail: SailState): string {
  if (sail.mode === "unknown") return "not declared";
  return describeSailState(sail);
}

// ---- Status line ------------------------------------------------------------------------------

export type StatusLevel = "waiting" | "quiet" | "watch" | "decision";
export type WatchStatus = { level: StatusLevel; label: string; detail: string };

const STATUS_LABEL: Record<StatusLevel, string> = {
  waiting: "Waiting for data",
  quiet: "No developing concerns",
  watch: "Keep an eye on this",
  decision: "Decision needed",
};

/**
 * Persistent reminder that Watchkeeper's picture is not a complete lookout. Radar is not integrated
 * and no camera/visual input is surveyed, so a quiet status is "nothing Watchkeeper sees is a concern",
 * never "the water is clear". Shown whenever observation data exists.
 */
export const COVERAGE_CAVEAT = "Radar and visual lookout stay with you — Watchkeeper does not see them.";

/** Shown with the options themselves, so the limits of the check are read before a choice is made. */
export const OPTION_LIMITS =
  "Checked against tracked AIS contacts only. Not checked: vessels without AIS, who gives way under COLREGs, sea room and depth. Look around first.";

function lostSources(observation: Observation, instant: EvidenceInstant | null): string[] {
  return observation.sources
    .filter((x) => x.quality !== "valid")
    .map((x) => {
      const age = sourceAge(x.source, instant);
      const label = x.source === "ais" ? "AIS" : SOURCE_LABEL[x.source];
      return label + " " + x.quality + (x.quality === "stale" && age != null ? " " + formatAge(age).replace(" ago", "") : "");
    });
}

/** The one line at the top. Derived only from what the snapshot holds; never invents a value. */
export function watchStatus(snapshot: WatchkeeperSnapshot): WatchStatus {
  const observation = snapshot.observation;
  const make = (level: StatusLevel, detail: string): WatchStatus => ({ level, label: STATUS_LABEL[level], detail });
  if (!observation) return make("waiting", snapshot.failure ? "Observer stopped: " + snapshot.failure.message + "." : "No observation yet, so nothing is assessed.");
  if (snapshot.failure) return make("watch", "Watchkeeper observer stopped. Deterministic alarms keep running independently.");
  const nowMs = observation.nowMs;
  const cards = decisionCards(snapshot);
  const open = cards.find((c) => cardState(c, nowMs) === "open");
  if (open) return make("decision", open.summary);
  const handled = cards[0];
  if (handled) {
    const state = cardState(handled, nowMs);
    const prefix =
      state === "accepted"
        ? "You chose, nothing sent: " + (handled.ui.accepted?.label ?? "")
        : state === "snoozed"
          ? "Snoozed until " + formatClock(handled.ui.snooze?.untilMs as number)
          : "Seen, not decided";
    return make("watch", prefix + " · " + handled.summary);
  }
  if (snapshot.advisory.failure) return make("watch", "Advisory stopped: " + snapshot.advisory.failure.message + ". Deterministic alarms keep running.");
  if (observation.open.length) {
    const c = observation.open[0];
    return make("watch", KIND_LABEL[c.kind] + " · " + subjectLabel(c.subject, observation) + " · " + describeEvidence(c).replace(/ · \d+ samples.*$/, ""));
  }
  if (observation.degraded) {
    const lost = lostSources(observation, snapshot.instant);
    const ais = observation.sources.find((x) => x.source === "ais")?.quality;
    return make("watch", "Coverage degraded: " + lost.join(", ") + (ais !== "valid" ? ". Silence is not clear water." : "."));
  }
  // A contact already inside the advisory review distance is worth watching even without a trend concern.
  const cfg = DEFAULT_ADVISORY_CONFIG;
  const near = observation.contacts
    .filter((c) => c.quality === "valid" && c.cpaM != null && Number.isFinite(c.cpaM) && c.tcpaS != null && c.tcpaS >= 0 && c.tcpaS <= cfg.horizonS)
    .sort((x, y) => (x.cpaM as number) - (y.cpaM as number))[0];
  if (near && (near.cpaM as number) < cfg.reviewCpaM) {
    return make("watch", "Ship " + near.label + " CPA " + nm(near.cpaM as number) + " NM in " + minutes(near.tcpaS) + ", inside the " + (cfg.reviewCpaM / 1852).toFixed(1) + " NM review distance");
  }
  if (snapshot.activeAlarms > 0) {
    return make("watch", "Deterministic alarm active: see the red banner above. Watchkeeper itself sees no developing concerns.");
  }
  // Never a quiet line above a passage that needs a look.
  if (snapshot.passage?.attention.length) return make("watch", "Passage: " + snapshot.passage.attention[0]);
  const closing = snapshot.trend[snapshot.trend.length - 1]?.cpaNm ?? null;
  const n = observation.contacts.length;
  // Label already reads "No developing concerns"; the detail adds the picture behind it.
  return make(
    "quiet",
    n + " contact" + (n === 1 ? "" : "s") + " tracked" + (closing != null ? " · nearest CPA " + closing.toFixed(2) + " NM" : " · none closing within " + Math.round(cfg.horizonS / 60) + " min"),
  );
}

function statusLine(snapshot: WatchkeeperSnapshot): HTMLElement {
  const status = watchStatus(snapshot);
  const line = el("div", "wk-status");
  line.dataset.status = status.level;
  line.setAttribute("role", "status");
  line.append(el("strong", "wk-status-label", status.label), el("span", "wk-status-detail", status.detail));
  // Persist the radar/visual caveat whenever any observation is being assessed, so a quiet reading
  // is never read as "the water is clear" — Watchkeeper only sees AIS plus own-ship instruments.
  if (status.level !== "waiting") {
    line.append(el("span", "wk-coverage-note", COVERAGE_CAVEAT));
  }
  return line;
}

function decisionButton(snapshot: WatchkeeperSnapshot, root: HTMLElement, revision: number, command: DecisionCommand, label: string, title?: string): HTMLButtonElement {
  const b = el("button", "wk-decision-button", label);
  b.type = "button";
  b.dataset.watchkeeperDecision = command.type;
  b.dataset.card = command.card;
  // Kept on the element: a repaint keeps the button and refreshes this, so it is always the revision on screen.
  b.dataset.revision = String(revision);
  if ("optionId" in command) b.dataset.option = command.optionId;
  if (title) b.title = title;
  const selector = '[data-watchkeeper-decision="' + command.type + '"][data-card="' + command.card + '"]' + ("optionId" in command ? '[data-option="' + command.optionId + '"]' : "");
  b.addEventListener("click", () => {
    const panel = panelOf(b, root);
    const live = mounts.get(panel)?.snapshot ?? snapshot;
    rerender(panel, live.onDecision?.({ ...command, revision: Number(b.dataset.revision) }), selector);
  });
  return b;
}

function projectionLine(option: AdvisoryOption): string {
  const parts = ["Projected CPA " + nm(option.primaryCpaM) + " NM in " + minutes(option.primaryTcpaS)];
  parts.push(option.conflicts.length ? "conflicts with " + option.conflicts.map((c) => c.label).join(", ") : "no conflict with other tracked AIS contacts");
  return parts.join(" · ");
}

function basisLine(snapshot: WatchkeeperSnapshot, card: DecisionCard): string {
  const observation = snapshot.observation as Observation;
  const used: SourceId[] = card.kind === "traffic" ? ["ais", "own-fix", "own-motion", "heading"] : ["wind", "own-motion"];
  const parts = used.map((id) => {
    const q = observation.sources.find((x) => x.source === id)?.quality ?? "missing";
    const age = sourceAge(id, snapshot.instant);
    return (id === "ais" ? "AIS" : SOURCE_LABEL[id]) + " " + q + (age != null && q !== "missing" ? " (" + formatAge(age) + ")" : "");
  });
  const p = card.advisory.provenance;
  return "Based on " + (p.origin === "observed" ? "observed" : "simulated") + " data: " + parts.join(" · ") +
    (p.evidenceFromMs != null && p.evidenceToMs != null ? " · evidence " + formatClock(p.evidenceFromMs) + "–" + formatClock(p.evidenceToMs) : "");
}

function renderCard(snapshot: WatchkeeperSnapshot, root: HTMLElement, card: DecisionCard, withDetail: boolean): HTMLElement {
  const nowMs = snapshot.observation?.nowMs ?? null;
  const state = cardState(card, nowMs);
  const node = el("article", "wk-card");
  node.dataset.card = card.id;
  node.dataset.kind = card.kind;
  node.dataset.cardState = state;
  // Any state bound to an earlier revision means the advisor revised the advisory since the skipper acted on it.
  if (cardHasStaleState(card)) {
    node.dataset.cardRevalidated = "true";
    const note = el(
      "p",
      "wk-revalidate",
      "Situation revised at " + formatClock(card.advisory.updatedAtMs) + " — please review again.",
    );
    note.setAttribute("role", "status");
    node.append(note);
  }
  if (state === "snoozed") {
    node.append(el("p", "wk-snoozed", "Snoozed until " + formatClock(card.ui.snooze?.untilMs as number) + " · " + card.summary));
    node.append(decisionButton(snapshot, root, card.advisory.revision, { type: "unsnooze", card: card.id }, "Show now"));
    return node;
  }
  const head = el("div", "wk-card-head");
  head.append(el("span", "wk-card-kind", card.kind === "traffic" ? "Traffic" : "Wind and sails"));
  if (state === "acknowledged") head.append(el("span", "wk-card-state", "Seen " + formatClock(card.ui.acknowledged?.atMs as number) + ", not decided"));
  if (state === "accepted") head.append(el("span", "wk-card-state", "You chose at " + formatClock(card.ui.accepted?.atMs as number)));
  node.append(head);
  node.append(el("p", "wk-card-what", card.what));
  // dueS is time to closest point of approach (TCPA), not a deadline to act. The skipper owns the
  // review window; Watchkeeper only projects when the approach would happen if both hold course.
  node.append(el("p", "wk-card-due", card.dueS != null ? "Closest approach projected in " + minutes(card.dueS) + "." : "No approach time computed. Review when ready."));
  const liveAccepted = state === "accepted" ? card.ui.accepted : null;
  if (liveAccepted) {
    const done = el("p", "wk-accepted", liveAccepted.message);
    done.setAttribute("role", "status");
    done.dataset.sent = String(liveAccepted.sent);
    node.append(done);
  }
  if (card.proposals.length && !liveAccepted) {
    node.append(el("h3", undefined, "Options to review (projections, not instructions)"));
    const list = el("ul", "wk-proposals");
    for (const { option, action } of card.proposals) {
      const row = el("li", "wk-proposal");
      row.dataset.option = option.id;
      row.dataset.outcome = option.outcome;
      row.dataset.actionKind = action.kind;
      row.append(el("strong", "wk-proposal-label", actionLabel(action)));
      row.append(el("span", "wk-proposal-line", actionDetail(action)));
      row.append(el("span", "wk-proposal-line", projectionLine(option)));
      for (const note of option.notes.filter((n) => /poled out|Drifter|trim or reef|no boom|sail handling/.test(n))) row.append(el("span", "wk-proposal-line", note));
      const buttons = el("div", "wk-proposal-actions");
      buttons.append(
        decisionButton(snapshot, root, card.advisory.revision, { type: "accept", card: card.id, optionId: option.id }, "Note as my choice", "Records your choice here. Nothing is sent to the boat."),
        decisionButton(snapshot, root, card.advisory.revision, { type: "cancel", card: card.id, optionId: option.id }, "Dismiss"),
      );
      row.append(buttons);
      list.append(row);
    }
    node.append(list);
    node.append(el("p", "wk-proposal-limits", OPTION_LIMITS));
  }
  if (card.withheld) node.append(el("p", "wk-withheld-line", card.withheld));
  node.append(el("p", "wk-card-basis", basisLine(snapshot, card)));
  if (state === "open") {
    const actions = el("div", "wk-card-actions");
    actions.append(
      decisionButton(snapshot, root, card.advisory.revision, { type: "acknowledge", card: card.id }, "Mark as seen", "Marks this card as seen in this view. Does not silence any alarm."),
      decisionButton(snapshot, root, card.advisory.revision, { type: "snooze", card: card.id, minutes: SNOOZE_MINUTES }, "Snooze " + SNOOZE_MINUTES + " min"),
    );
    node.append(actions);
  }
  if (withDetail) {
    const more = el("details", "wk-card-detail");
    more.append(el("summary", undefined, "Full reasoning and every option"), advisoryDetail(card.advisory));
    node.append(more);
  }
  return node;
}

function decisionSection(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement | null {
  const { advisory } = snapshot;
  const section = el("section", "wk-advice");
  section.dataset.watchkeeperAdvisory = "skipper-review";
  const head = el("div", "wk-advice-head");
  head.append(el("h2", undefined, "Advisory (skipper review)"), el("span", "wk-badge wk-review", "Review only — nothing is sent to the boat"));
  if (snapshot.failure) {
    section.append(head, el("p", "wk-empty", "Advisory withheld while the observer is stopped."));
    return section;
  }
  if (advisory.failure) {
    const failure = el("p", "wk-failure", "Advisory stopped: " + advisory.failure.message + ". Deterministic alarms keep running independently.");
    failure.setAttribute("role", "status");
    section.append(head, failure);
    return section;
  }
  const cards = decisionCards(snapshot);
  if (!cards.length) return null;
  section.append(head);
  cards.forEach((card, i) => section.append(renderCard(snapshot, root, card, i === 0)));
  return section;
}

// ---- Follow-up --------------------------------------------------------------------------------

const REPORT_COMMAND: Partial<Record<DecisionCommand["type"], FollowUpReport | null>> = {
  "report-done": "done",
  "report-different": "different",
  "report-none": "none",
  "report-undo": null,
};

function situationOf(snapshot: WatchkeeperSnapshot, contactId: string | null): Situation {
  const { observation, instant } = snapshot;
  const valid = (id: SourceId) => !snapshot.failure && observation?.sources.find((x) => x.source === id)?.quality === "valid";
  return situation({
    ownFixValid: valid("own-fix"),
    ownMotionValid: valid("own-motion"),
    cogRad: instant?.own.cogRad ?? null,
    sogMps: instant?.own.sogMps ?? null,
    contacts: observation?.contacts ?? [],
    contactId,
  });
}

/** Asks what was actually done about a noted choice. The answer is the skipper's word and changes nothing else. */
function followUpSection(snapshot: WatchkeeperSnapshot, root: HTMLElement, observation: Observation): HTMLElement | null {
  // Stepping a replay back to before the choice hides it.
  const items = snapshot.followUps.filter((f) => f.chosenAtMs <= observation.nowMs);
  if (!items.length) return null;
  const section = el("section", "wk-followups");
  section.append(el("h2", undefined, "After your choice"));
  const list = el("ul", "wk-followup-list");
  for (const item of items) {
    const row = el("li", "wk-followup");
    row.dataset.card = item.id;
    row.dataset.report = item.report?.what ?? "open";
    row.append(el("strong", "wk-followup-label", item.label + " · chosen " + formatClock(item.chosenAtMs)));
    const button = (type: "report-done" | "report-different" | "report-none" | "report-undo" | "follow-close", label: string) =>
      decisionButton(snapshot, root, 0, { type, card: item.id }, label);
    const actions = el("div", "wk-followup-actions");
    if (item.report) {
      const said = el("p", "wk-followup-report", "You reported at " + formatClock(item.report.atMs) + " that you " + REPORT_TEXT[item.report.what] + ". Your own report, not verified by Watchkeeper.");
      said.setAttribute("role", "status");
      row.append(said);
      actions.append(button("report-undo", "Correct this"));
    } else {
      row.append(el("p", "wk-followup-report", "What did you do?"));
      actions.append(button("report-done", "I made this change"), button("report-different", "I did something else"), button("report-none", "I made no change"));
    }
    actions.append(button("follow-close", "Close"));
    row.append(el("p", "wk-followup-seen", "Seen since: " + observedSince(item, situationOf(snapshot, item.contactId)).join(". ") + "."));
    row.append(actions);
    list.append(row);
  }
  section.append(list, el("p", "wk-timeline-note", "Observed values only; they do not show what caused a change. Kept until you close it or a new watch starts. Changes no card or alarm, and nothing is sent."));
  return section;
}

// ---- Coming up --------------------------------------------------------------------------------

function utcOffset(ms: number): string {
  const min = -new Date(ms).getTimezoneOffset();
  const abs = Math.abs(min);
  return "UTC" + (min < 0 ? "−" : "+") + Math.floor(abs / 60) + (abs % 60 ? ":" + String(abs % 60).padStart(2, "0") : "");
}

/** What the evidence says is ahead. Projected times are shown as estimates and never as a time to act by. */
function comingUp(snapshot: WatchkeeperSnapshot, observation: Observation): HTMLElement {
  const section = el("section", "wk-timeline");
  section.append(el("h2", undefined, "Coming up"));
  if (snapshot.failure) {
    section.append(el("p", "wk-empty", "Not available while the observer is stopped."));
    return section;
  }
  const { nowMs } = observation;
  const valid = (id: SourceId) => observation.sources.find((x) => x.source === id)?.quality === "valid";
  const ownValid = valid("own-fix") && valid("own-motion");
  const timeline = watchTimeline({
    nowMs,
    ownValid,
    contacts: observation.contacts,
    cards: decisionCards(snapshot).map((card) => ({
      id: card.id,
      summary: card.summary,
      state: cardState(card, nowMs),
      snoozedUntilMs: card.ui.snooze?.untilMs ?? null,
      contactId: card.kind === "traffic" ? (card.advisory.primary?.id ?? null) : null,
    })),
    // Bench confirmations run on the live clock, not on the replayed time shown here.
    confirmations: snapshot.replay ? [] : CONSTRAINT_NAMES.flatMap((name) => {
      const untilMs = snapshot.contextUntil[name];
      return untilMs == null ? [] : [{ label: CONSTRAINT_LABEL[name], untilMs }];
    }),
  });
  if (timeline.items.length) {
    const list = el("ol", "wk-timeline-list");
    for (const item of timeline.items) {
      const row = el("li", "wk-timeline-item");
      row.dataset.kind = item.kind;
      row.dataset.item = item.id;
      const when = item.atMs == null
        ? "Review now"
        : (item.estimate ? "About " : "") + formatClock(item.atMs).slice(0, 5) + " · in " + minutes((item.atMs - nowMs) / 1000);
      row.append(el("strong", "wk-timeline-when", when), el("span", "wk-timeline-what", item.text));
      list.append(row);
    }
    section.append(list);
  } else section.append(el("p", "wk-empty", "Nothing ahead in what Watchkeeper sees. That is not a sign that the surroundings are empty."));
  if (timeline.more) section.append(el("p", "wk-timeline-note", timeline.more + " more not shown."));
  const gaps: string[] = [];
  if (!ownValid) gaps.push("Ship approaches are unknown: own position or motion is not valid.");
  else if (timeline.unassessed) gaps.push(timeline.unassessed + " AIS contact" + (timeline.unassessed === 1 ? " is" : "s are") + " not assessed, so " + (timeline.unassessed === 1 ? "its" : "their") + " approach is unknown.");
  if (!valid("ais")) gaps.push("No current AIS reports.");
  if (gaps.length) section.append(el("p", "wk-timeline-gap", gaps.join(" ")));
  section.append(el("p", "wk-timeline-note", "Local time, " + utcOffset(nowMs) + ". Estimates move with the evidence and are not deadlines. Tracked AIS contacts only; forecast weather is not included."));
  return section;
}

/** What the skipper confirmed in the Voyage planner. Read only here. */
function passageSection(snapshot: WatchkeeperSnapshot): HTMLElement | null {
  const passage = snapshot.passage;
  if (!passage) return null;
  const section = el("section", "wk-passage");
  section.dataset.state = passage.state;
  section.append(el("h2", undefined, passage.state === "none" ? "Passage" : "Passage · " + passage.title));
  if (passage.state === "none") section.append(el("p", "wk-empty", "No active passage. Watchkeeper does not know where you intend to go."));
  for (const line of passage.attention) section.append(el("p", "wk-passage-attention", line));
  const list = el("dl", "wk-passage-list");
  for (const [label, value] of passage.rows) list.append(el("dt", undefined, label), el("dd", undefined, value));
  if (passage.rows.length) section.append(list);
  const link = el("a", "wk-passage-link", "Open in the Voyage planner");
  link.setAttribute("href", passage.link);
  section.append(el("p", "wk-timeline-note", passage.note + (snapshot.replay ? " The bench replay above is not this passage." : "")), link);
  return section;
}

// ---- Setup strip ------------------------------------------------------------------------------

function contextFieldset(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement {
  const context = el("fieldset", "wk-context");
  context.append(el("legend", undefined, "Skipper-confirmed context (local view only)"));
  const boxes = el("div", "wk-context-boxes");
  for (const name of CONSTRAINT_NAMES) {
    const label = el("label", "wk-check");
    const input = el("input");
    input.type = "checkbox";
    input.checked = snapshot.constraints[name] === true;
    input.dataset.watchkeeperConstraint = name;
    input.disabled = !snapshot.canConfirm;
    input.addEventListener("change", () => {
      const panel = panelOf(input, root);
      const live = mounts.get(panel)?.snapshot ?? snapshot;
      rerender(panel, live.onConstraint?.(name, input.checked), '[data-watchkeeper-constraint="' + name + '"]');
    });
    const until = snapshot.contextUntil[name];
    label.append(input, document.createTextNode(" " + CONSTRAINT_LABEL[name] + (until != null ? " · until " + formatClock(until).slice(0, 5) : snapshot.contextExpired.includes(name) ? " · expired, check again" : "")));
    boxes.append(label);
  }
  context.append(boxes);
  if (!snapshot.canConfirm) context.append(el("p", "wk-context-waiting", "Can't confirm yet: waiting for the first observation."));
  if (snapshot.contextExpired.length) {
    const note = el("p", "wk-context-expired", "Expired after " + CONTEXT_VALID_MS / 60_000 + " minutes: " + snapshot.contextExpired.map((n) => CONSTRAINT_LABEL[n]).join(", ") + ". Look again before confirming.");
    note.setAttribute("role", "status");
    context.append(note);
  }
  context.append(
    el(
      "p",
      "wk-context-note",
      "Confirming these only unlocks option evaluation in this view, for " + CONTEXT_VALID_MS / 60_000 + " minutes. It sends no commands, changes no alarms and is forgotten when the page reloads.",
    ),
  );
  return context;
}

function setupStrip(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement {
  const section = el("section", "wk-setup");
  const row = el("div", "wk-setup-row");
  const item = (key: string, label: string, value: string) => {
    const node = el("span", "wk-setup-item");
    node.dataset.setup = key;
    node.append(el("span", "wk-setup-key", label), el("span", "wk-setup-value", value));
    return node;
  };
  row.append(item("sails", "Sails", sailText(snapshot.sailState)));
  const own = snapshot.instant?.own;
  const q = (id: SourceId) => snapshot.observation?.sources.find((x) => x.source === id)?.quality ?? "missing";
  const course: string[] = [];
  if (own && q("own-motion") === "valid" && typeof own.cogRad === "number" && typeof own.sogMps === "number") {
    course.push("COG " + degrees(own.cogRad), "SOG " + (own.sogMps / KN).toFixed(1) + " kn");
  } else course.push("course and speed " + q("own-motion"));
  if (own && q("heading") === "valid" && typeof own.headingRad === "number") course.push("HDG " + degrees(own.headingRad));
  row.append(item("course", "Course", course.join(" · ")));
  row.append(item("watch", "Watch", snapshot.watchStartMs != null ? "since " + formatClock(snapshot.watchStartMs).slice(0, 5) : "not started"));
  const confirmed = CONSTRAINT_NAMES.filter((n) => snapshot.constraints[n] === true).length;
  row.append(item("context", "Context", confirmed + "/" + CONSTRAINT_NAMES.length + " confirmed" + (snapshot.contextExpired.length ? " · " + snapshot.contextExpired.length + " expired" : "")));
  section.append(row);
  const drawer = el("details", "wk-setup-drawer");
  drawer.append(el("summary", undefined, "Change setup"), contextFieldset(snapshot, root), sailSelector(snapshot, root));
  section.append(drawer);
  return section;
}

// ---- Trends -----------------------------------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";
const SPARK_W = 160;
const SPARK_H = 40;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[K];
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export type Threshold = { value: number; label: string };

/**
 * A small inline sparkline. Null values break the line: missing data is a gap, never 0 and never a
 * flat line. Thresholds are dashed lines. Returns null when there is no value to draw.
 */
export function sparkline(points: { atMs: number; v: number | null }[], window: [number, number], thresholds: Threshold[], floor?: number): SVGSVGElement | null {
  const values = points.filter((p) => p.v != null && Number.isFinite(p.v)).map((p) => p.v as number);
  if (!values.length) return null;
  const all = [...values, ...thresholds.map((t) => t.value)];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const pad = Math.max((hi - lo) * 0.15, 0.5);
  lo = floor != null ? Math.max(floor, lo - pad) : lo - pad;
  hi += pad;
  const [t0, t1] = window;
  const x = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * (SPARK_W - 4) + 2 : SPARK_W - 2);
  const y = (v: number) => SPARK_H - 2 - ((v - lo) / (hi - lo)) * (SPARK_H - 4);
  const node = svg("svg", { viewBox: "0 0 " + SPARK_W + " " + SPARK_H, width: SPARK_W, height: SPARK_H, class: "wk-spark", role: "img" });
  for (const t of thresholds) {
    const line = svg("line", { x1: 0, x2: SPARK_W, y1: y(t.value).toFixed(1), y2: y(t.value).toFixed(1), class: "wk-spark-threshold" });
    const title = svg("title", {});
    title.textContent = t.label;
    line.append(title);
    node.append(line);
  }
  const sorted = [...points].sort((p, q) => p.atMs - q.atMs);
  const steps = sorted.slice(1).map((p, i) => p.atMs - sorted[i].atMs).sort((p, q) => p - q);
  const typical = steps.length ? steps[Math.floor(steps.length / 2)] : 0;
  const gapMs = Math.max(10_000, typical * 3);
  let run: string[] = [];
  let prevAt: number | null = null;
  const flush = () => {
    if (run.length === 1) {
      const [px, py] = run[0].split(",");
      node.append(svg("circle", { cx: px, cy: py, r: 1.8, class: "wk-spark-dot" }));
    } else if (run.length > 1) node.append(svg("polyline", { points: run.join(" "), class: "wk-spark-line" }));
    run = [];
  };
  for (const p of sorted) {
    if (p.v == null || !Number.isFinite(p.v) || (prevAt != null && p.atMs - prevAt > gapMs)) flush();
    if (p.v != null && Number.isFinite(p.v)) run.push(x(p.atMs).toFixed(1) + "," + y(p.v).toFixed(1));
    prevAt = p.atMs;
  }
  flush();
  return node;
}

function trendsSection(snapshot: WatchkeeperSnapshot): HTMLElement {
  const section = el("section", "wk-trends");
  const observation = snapshot.observation as Observation;
  const trend = snapshot.trend;
  const nowMs = observation.nowMs;
  const first = trend[0]?.atMs ?? nowMs;
  const window: [number, number] = [Math.max(first, nowMs - TREND_WINDOW_MS), nowMs];
  const spanMin = Math.max(1, Math.round((window[1] - window[0]) / 60_000));
  section.append(el("h2", undefined, "Trends · last " + spanMin + " min"));
  const grid = el("div", "wk-trend-grid");
  const latest = trend[trend.length - 1];
  const q = (id: SourceId) => observation.sources.find((x) => x.source === id)?.quality ?? "missing";
  const cfg = DEFAULT_ADVISORY_CONFIG;
  const card = (key: string, label: string, quality: string, value: string, points: { atMs: number; v: number | null }[], thresholds: Threshold[], floor?: number) => {
    const node = el("figure", "wk-trend");
    node.dataset.trend = key;
    node.dataset.quality = quality;
    const head = el("figcaption", "wk-trend-head");
    head.append(el("span", "wk-trend-label", label), el("span", "wk-trend-value", value));
    node.append(head);
    const chart = sparkline(points, window, thresholds, floor);
    if (chart) node.append(chart);
    else node.append(el("p", "wk-trend-missing", "No valid data in this window"));
    node.append(el("p", "wk-trend-note", thresholds.length ? "Dashed: " + thresholds.map((t) => t.label).join(" · ") : "No threshold configured"));
    return node;
  };
  const windQ = q("wind");
  grid.append(
    card("tws", "TWS", windQ, windQ === "valid" && latest?.twsKn != null ? latest.twsKn.toFixed(1) + " kn" : "Wind " + windQ,
      trend.map((p) => ({ atMs: p.atMs, v: p.twsKn })),
      [
        { value: cfg.poweringUpTwsMps / KN, label: Math.round(cfg.poweringUpTwsMps / KN) + " kn full-sail check" },
        ...(snapshot.sailState.drifter ? [{ value: cfg.drifterMaxTwsMps / KN, label: Math.round(cfg.drifterMaxTwsMps / KN) + " kn drifter limit" }] : []),
      ], 0),
  );
  grid.append(
    card("twa", "TWA", windQ,
      windQ === "valid" && latest?.twaDeg != null ? Math.abs(Math.round(latest.twaDeg)) + "° " + (latest.twaDeg < 0 ? "port" : latest.twaDeg > 0 ? "starboard" : "") : "Wind " + windQ,
      trend.map((p) => ({ atMs: p.atMs, v: p.twaDeg == null ? null : Math.abs(p.twaDeg) })),
      [
        { value: cfg.headToWindRad / (Math.PI / 180), label: Math.round(cfg.headToWindRad / (Math.PI / 180)) + "° head to wind" },
        { value: 180 - cfg.gybeMarginRad / (Math.PI / 180), label: Math.round(180 - cfg.gybeMarginRad / (Math.PI / 180)) + "° near gybe" },
      ], 0),
  );
  const aisQ = q("ais");
  grid.append(
    card("cpa", "Nearest CPA · " + Math.round(cfg.horizonS / 60) + " min", aisQ,
      aisQ !== "valid" ? "AIS " + aisQ : latest?.cpaNm != null ? latest.cpaNm.toFixed(2) + " NM" : "None closing",
      trend.map((p) => ({ atMs: p.atMs, v: p.cpaNm })),
      [{ value: cfg.reviewCpaM / 1852, label: (cfg.reviewCpaM / 1852).toFixed(1) + " NM advisory review distance" }], 0),
  );
  if (trend.some((p) => p.pressureHpa != null)) {
    grid.append(
      card("pressure", "Barometer", latest?.pressureHpa != null ? "valid" : "stale", latest?.pressureHpa != null ? latest.pressureHpa.toFixed(1) + " hPa" : "Not current",
        trend.map((p) => ({ atMs: p.atMs, v: p.pressureHpa })), []),
    );
  }
  section.append(grid);
  return section;
}

// ---- Collapsed sections -----------------------------------------------------------------------

function coverageDrawer(snapshot: WatchkeeperSnapshot, observation: Observation): HTMLElement {
  const drawer = el("details", "wk-coverage");
  const summary = el("summary");
  const lost = lostSources(observation, snapshot.instant);
  const chip = el("span", "wk-coverage-chip", lost.length ? lost.join(" · ") : "All sources live");
  chip.dataset.quality = lost.length ? "degraded" : "valid";
  summary.append(chip);
  drawer.append(summary);
  if (observation.degraded) {
    const missing = observation.sources.filter((x) => x.quality !== "valid").map((x) => SOURCE_LABEL[x.source] + " " + QUALITY_LABEL[x.quality].toLowerCase());
    drawer.append(el("p", "wk-degraded", "Degraded coverage: " + missing.join(" · ")));
  }
  const sources = el("div", "wk-sources");
  for (const status of observation.sources) {
    const card = el("article", "wk-source");
    card.dataset.source = status.source;
    card.dataset.quality = status.quality;
    const q = el("span", "wk-quality", QUALITY_LABEL[status.quality]);
    q.dataset.quality = status.quality;
    card.append(el("h3", undefined, SOURCE_LABEL[status.source]), q);
    card.append(el("p", "wk-age", "Last data " + formatAge(sourceAge(status.source, snapshot.instant))));
    card.append(el("p", "wk-since", QUALITY_LABEL[status.quality] + " since " + formatClock(status.sinceMs)));
    const note = sourceNote(status.source, status.quality, observation);
    if (note) card.append(el("p", "wk-source-note", note));
    sources.append(card);
  }
  drawer.append(sources);
  return drawer;
}

function withheldDrawer(observation: Observation): HTMLElement {
  const seen = new Set<string>();
  const withheld = observation.withheld.filter((item) => {
    const key = item.kind + "|" + item.subject + "|" + item.reason;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!withheld.length) {
    const none = el("p", "wk-withheld wk-withheld-none", "Every assessment has the inputs it needs.");
    return none;
  }
  const drawer = el("details", "wk-withheld");
  const reasons = [...new Set(withheld.map((w) => w.reason.replace(/-/g, " ")))];
  drawer.append(el("summary", undefined, withheld.length + " assessment" + (withheld.length === 1 ? "" : "s") + " not made: " + reasons.join(", ")));
  const list = el("ul", "wk-list");
  for (const item of withheld) {
    const row = el("li", undefined, KIND_LABEL[item.kind] + " · " + subjectLabel(item.subject, observation) + " — " + item.reason.replace(/-/g, " "));
    row.dataset.reason = item.reason;
    list.append(row);
  }
  drawer.append(list);
  return drawer;
}

function historyDrawer(snapshot: WatchkeeperSnapshot, observation: Observation): HTMLElement {
  const drawer = el("details", "wk-history-drawer");
  const count = snapshot.decisionLog.length + snapshot.advisory.recent.length + snapshot.history.length + observation.open.length;
  drawer.append(el("summary", undefined, "History · " + count + " entr" + (count === 1 ? "y" : "ies")));

  const log = el("section", "wk-decision-log");
  log.append(el("h3", undefined, "Your decisions (this view only, nothing sent)"));
  if (!snapshot.decisionLog.length) log.append(el("p", "wk-empty", "None yet."));
  else {
    const list = el("ol", "wk-list");
    for (const entry of snapshot.decisionLog) {
      const row = el("li");
      row.dataset.type = entry.type;
      row.dataset.sent = String(entry.sent);
      row.append(el("time", undefined, formatClock(entry.atMs)), document.createTextNode(" " + entry.text));
      list.append(row);
    }
    log.append(list);
  }
  drawer.append(log);

  const concerns = el("section", "wk-concerns");
  concerns.append(el("h3", undefined, "Developing concerns"));
  if (observation.open.length === 0) {
    concerns.append(el("p", "wk-empty", observation.degraded ? "None open. Coverage is degraded, so absence is not reassurance." : "None open."));
  } else {
    const list = el("ul", "wk-list");
    for (const concern of observation.open) {
      const item = el("li", "wk-concern");
      item.dataset.kind = concern.kind;
      item.dataset.key = concern.key;
      item.append(
        el("strong", undefined, KIND_LABEL[concern.kind] + " · " + subjectLabel(concern.subject, observation)),
        el("span", "wk-evidence", describeEvidence(concern)),
        el("span", "wk-when", "Open since " + formatClock(concern.openedAtMs) + " · evidence " + formatClock(concern.evidence.fromMs) + "–" + formatClock(concern.evidence.toMs)),
      );
      list.append(item);
    }
    concerns.append(list);
  }
  drawer.append(concerns);

  if (snapshot.advisory.recent.length > 0) {
    const recent = el("section", "wk-recent");
    recent.append(el("h3", undefined, "Recent advisories and withdrawals"));
    const list = el("ol", "wk-list");
    for (const record of snapshot.advisory.recent) {
      const row = el("li", "wk-withdrawn");
      row.dataset.advisory = record.id;
      row.dataset.reason = record.withdrawalReason ?? "";
      const reason = record.withdrawalReason ? WITHDRAWAL_LABEL[record.withdrawalReason] : "ended";
      row.append(
        el("time", undefined, formatClock(record.withdrawnAtMs ?? record.updatedAtMs)),
        document.createTextNode(" Withdrawn · " + (record.kind === "traffic" ? "traffic" : "conditions") + (record.primary ? " · " + record.primary.label : "") + " · " + reason),
      );
      if (record.withdrawalDetail) row.append(el("span", "wk-when", record.withdrawalDetail));
      list.append(row);
    }
    recent.append(list);
    drawer.append(recent);
  }

  const history = el("section", "wk-history");
  history.append(el("h3", undefined, "Recent changes"));
  if (snapshot.history.length === 0) history.append(el("p", "wk-empty", "No changes recorded yet."));
  else {
    const list = el("ol", "wk-list");
    for (const event of snapshot.history) {
      const row = el("li", undefined);
      row.dataset.type = event.type;
      row.append(el("time", undefined, formatClock(event.atMs)), document.createTextNode(" " + eventText(event, observation)));
      list.append(row);
    }
    history.append(list);
  }
  drawer.append(history);
  return drawer;
}

function benchDrawer(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement {
  const drawer = el("details", "wk-bench");
  if (snapshot.replay) drawer.setAttribute("open", "");
  drawer.append(el("summary", undefined, "Bench tools · simulated feed only"), replayStrip(snapshot, root));
  return drawer;
}

/**
 * Decision-first layout, top to bottom: status line, decision cards (only when something needs the
 * skipper, at most two), current setup strip with a Change setup drawer, trend sparklines, then
 * collapsed drawers for what was not assessed, data sources, history and (simulated feed only) bench
 * tools. The red deterministic alarm banner is the app shell's, above this page, and is never drawn here.
 */
export function renderWatchkeeper(snapshot: WatchkeeperSnapshot, nowMs: number): HTMLElement {
  const root = el("section", "watchkeeper");
  root.dataset.watchkeeper = "observer";
  root.setAttribute("aria-label", "Watchkeeper observer");

  const head = el("div", "wk-head");
  const title = el("div", "wk-title-row");
  title.append(el("h1", undefined, "Watchkeeper"));
  const badges = el("div", "wk-badges");
  badges.append(el("span", "wk-badge wk-advisory", "Observer · Advisory only — independent of alarms"));
  if (snapshot.origin) {
    const origin = el("span", "wk-badge wk-origin", snapshot.origin === "observed" ? "Observed data" : "Simulated data");
    origin.dataset.origin = snapshot.origin;
    badges.append(origin);
  }
  const point = livePointOfSail(snapshot);
  const chip = el("span", "wk-badge wk-pos", point ? describePointOfSail(point) : "Point of sail unavailable");
  chip.dataset.pointOfSail = point ? point.pointOfSail : "unavailable";
  badges.append(chip);
  if (snapshot.replay) {
    const replayBadge = el("span", "wk-badge wk-replay-badge", "Simulated replay — bench only");
    replayBadge.dataset.replayActive = snapshot.replay.scenarioId;
    badges.append(replayBadge);
  }
  title.append(badges);
  head.append(title);
  root.append(head);
  root.append(statusLine(snapshot));

  if (snapshot.failure) {
    const failure = el("p", "wk-failure", "Observer stopped: " + snapshot.failure.message + ". Deterministic alarms keep running independently.");
    root.append(failure);
  }

  const observation = snapshot.observation;
  const passage = passageSection(snapshot);
  if (!observation) {
    root.append(el("p", "wk-empty", "Waiting for the first observation."));
    if (passage) root.append(passage);
    root.append(setupStrip(snapshot, root));
    if (snapshot.allowReplay) root.append(benchDrawer(snapshot, root));
    return root;
  }

  const decisions = decisionSection(snapshot, root);
  if (decisions) root.append(decisions);
  const followUp = followUpSection(snapshot, root, observation);
  if (followUp) root.append(followUp);
  if (passage) root.append(passage);
  root.append(comingUp(snapshot, observation));
  root.append(setupStrip(snapshot, root));
  root.append(trendsSection(snapshot));
  root.append(withheldDrawer(observation));
  root.append(coverageDrawer(snapshot, observation));
  root.append(historyDrawer(snapshot, observation));
  if (snapshot.allowReplay) root.append(benchDrawer(snapshot, root));
  root.append(
    el(
      "p",
      "wk-note",
      "Records what is changing and offers options for the skipper to review. It does not steer, send routes, change alarm limits or silence anything. Keep a proper lookout; local alarms run on their own.",
    ),
  );
  root.append(el("p", "wk-foot", "Observed at " + formatClock(observation.nowMs) + " · view " + formatClock(nowMs)));
  return root;
}

type Mount = {
  read: () => WatchkeeperSnapshot;
  snapshot: WatchkeeperSnapshot;
  nowMs: number;
};

const mounts = new WeakMap<HTMLElement, Mount>();

/**
 * Paint the Watchkeeper panel into a container without replacing interactive controls.
 * The first call renders the panel. Later calls patch the existing panel in place: elements
 * with the same key (control identity, section class, source) are kept and only their
 * attributes, properties and contents change, so an open scenario list, a focused checkbox,
 * radio pill or replay button is never destroyed or blurred by the one-second live repaint.
 * Control handlers read the latest snapshot through the mount, so kept controls never act on
 * stale state.
 */
export function mountWatchkeeper(container: HTMLElement, read: () => WatchkeeperSnapshot, nowMs: number): void {
  const existing = container.firstElementChild as HTMLElement | null;
  const mounted = existing?.classList.contains("watchkeeper") ? mounts.get(existing) : undefined;
  const snapshot = read();
  if (existing && mounted) {
    mounted.read = read;
    mounted.snapshot = withRefresh(snapshot, existing);
    mounted.nowMs = nowMs;
    patchElement(existing, renderWatchkeeper(withRefresh(snapshot, existing), nowMs));
    return;
  }
  const root = renderWatchkeeper(snapshot, nowMs);
  const mount: Mount = { read, snapshot, nowMs };
  mounts.set(root, mount);
  mount.snapshot = withRefresh(snapshot, root);
  root.replaceChildren(...renderWatchkeeper(withRefresh(snapshot, root), nowMs).childNodes);
  container.replaceChildren(root);
}

function withRefresh(snapshot: WatchkeeperSnapshot, root: HTMLElement): WatchkeeperSnapshot {
  return {
    ...snapshot,
    onRefresh(focusSelector) {
      const mount = mounts.get(root);
      if (!mount) return;
      mount.snapshot = mount.read();
      patchElement(root, renderWatchkeeper(withRefresh(mount.snapshot, root), Date.now()));
      if (focusSelector) (root.querySelector(focusSelector) as HTMLElement | null)?.focus?.();
    },
  };
}

/** Details drawers count as controls: they are patched in place, never replaced, so an open drawer stays open. */
const CONTROL_SELECTOR = "input, select, button, textarea, details";

function hasControls(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(CONTROL_SELECTOR) || element.querySelector(CONTROL_SELECTOR) != null;
}

/** Identity of a node among its siblings. Null means "match by position". */
function nodeKey(node: Node): string | null {
  if (node.nodeType === 3) return "#text";
  if (node.nodeType !== 1) return null;
  const element = node as HTMLElement;
  const d = element.dataset ?? {};
  const tag = element.tagName.toLowerCase();
  if (d.watchkeeperReplay) return `replay:${d.watchkeeperReplay}`;
  if (d.watchkeeperConstraint) return `constraint:${d.watchkeeperConstraint}`;
  if (d.watchkeeperDecision) return `decision:${d.watchkeeperDecision}:${d.card ?? ""}:${d.option ?? ""}`;
  if (d.card) return `card:${d.card}`;
  if (d.watchkeeperSail) return `sail:${d.watchkeeperSail}:${element.getAttribute("value") ?? ""}`;
  if (d.source) return `source:${d.source}`;
  if (tag === "option") return `option:${element.getAttribute("value") ?? ""}`;
  const cls = typeof element.className === "string" ? element.className.trim() : "";
  return cls ? `${tag}.${cls}` : tag;
}

function patchElement(current: Element, next: Element): void {
  // Attributes. A drawer's open state belongs to the skipper, so the repaint never changes it.
  const keep = (name: string) => name === "open" && current.tagName.toLowerCase() === "details";
  for (const attr of [...current.attributes]) {
    if (!next.hasAttribute(attr.name) && !keep(attr.name)) current.removeAttribute(attr.name);
  }
  for (const attr of [...next.attributes]) {
    if (current.getAttribute(attr.name) !== attr.value && !keep(attr.name)) current.setAttribute(attr.name, attr.value);
  }
  // Form state lives in properties, not attributes.
  const tag = current.tagName.toLowerCase();
  if (tag === "input") {
    const a = current as HTMLInputElement;
    const b = next as HTMLInputElement;
    if (a.checked !== b.checked) a.checked = b.checked;
    if (a.disabled !== b.disabled) a.disabled = b.disabled;
  } else if (tag === "button") {
    const a = current as HTMLButtonElement;
    const b = next as HTMLButtonElement;
    if (a.disabled !== b.disabled) a.disabled = b.disabled;
  }
  patchChildren(current, next);
  if (tag === "select") {
    // Set the option state rather than select.value, which some DOM implementations expose read-only.
    const wanted = [...(next as HTMLSelectElement).querySelectorAll("option")];
    const options = [...(current as HTMLSelectElement).querySelectorAll("option")] as HTMLOptionElement[];
    options.forEach((option, i) => {
      const on = wanted[i]?.hasAttribute("selected") ?? false;
      if (option.selected !== on) option.selected = on;
    });
  }
}

function patchChildren(current: Node, next: Node): void {
  const nextKids = [...next.childNodes];
  const nextKeys = nextKids.map(nodeKey);
  const dupNext = new Set(nextKeys.filter((k, i) => k != null && nextKeys.indexOf(k) !== i));
  const pool = new Map<string, Node[]>();
  for (const child of [...current.childNodes]) {
    const key = nodeKey(child);
    if (key == null || dupNext.has(key)) continue;
    pool.set(key, [...(pool.get(key) ?? []), child]);
  }
  let cursor: Node | null = current.firstChild;
  nextKids.forEach((want, i) => {
    const key = nextKeys[i];
    let reuse: Node | null = null;
    if (key != null && !dupNext.has(key)) {
      reuse = pool.get(key)?.shift() ?? null;
    } else if (cursor && nodeKey(cursor) === key && (key == null || dupNext.has(key))) {
      reuse = cursor;
    }
    let placed: Node | null = null;
    if (reuse) {
      if (reuse !== cursor) current.insertBefore(reuse, cursor);
      cursor = reuse.nextSibling;
      placed = reuse;
      if (reuse.nodeType === 3) {
        if (reuse.nodeValue !== want.nodeValue) reuse.nodeValue = want.nodeValue;
      } else if (reuse.nodeType === 1 && want.nodeType === 1) {
        const a = reuse as Element;
        const b = want as Element;
        if (a.tagName !== b.tagName) {
          a.replaceWith(b);
          placed = b;
        } else if (a.tagName.toLowerCase() !== "option" && !hasControls(a) && !hasControls(b)) {
          if (!a.isEqualNode(b)) {
            a.replaceWith(b);
            placed = b;
          }
        } else patchElement(a, b);
      }
      // A replaced node leaves the tree; continue after its replacement, which took its place.
      if (reuse.parentNode !== current) cursor = placed ? placed.nextSibling : cursor;
    } else {
      current.insertBefore(want, cursor);
    }
  });
  // Whatever is left after the cursor was not reused.
  while (cursor) {
    const following: Node | null = cursor.nextSibling;
    current.removeChild(cursor);
    cursor = following;
  }
}
