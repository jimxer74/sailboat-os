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
 * Observe and advise only. The only inputs are four local checkboxes for context the
 * skipper confirms (sea room, depth, visibility, wind limits). They live in memory, start
 * unconfirmed on every load, and only unlock option evaluation in this view. The panel has
 * no buttons or links, sends nothing to the boat, never calls the alarm engine and is
 * styled apart from alarms.
 */
import type { AisContact, AisLimits } from "./ais";
import {
  scenarioById,
  scenarioTotalS,
  stepScenario,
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
  normalizeSailState,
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
import {
  createObserver,
  expire,
  observeGuarded,
  type ConcernKind,
  type Observation,
  type ObserverEvent,
  type ObserverState,
  type OpenConcern,
  type Quality,
  type SourceId,
} from "./watchkeeper-observer";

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

export const OWN_FIX_MAX_AGE_MS = 15_000;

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
};

export type WatchkeeperBridge = {
  sample(instant: EvidenceInstant, origin: Origin): void;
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
};

const unconfirmed = (): WatchkeeperConstraints => ({ seaRoomVerified: null, depthClear: null, visibilityClear: null, windLimitsKnown: null });

export function createWatchkeeperBridge(options: number | BridgeOptions = {}): WatchkeeperBridge {
  const opts: BridgeOptions = typeof options === "number" ? { historyShown: options } : options;
  const historyShown = opts.historyShown ?? 12;
  const recentShown = opts.recentAdvisories ?? 6;
  const adviseStep = opts.adviseStep ?? adviseGuarded;
  let state: ObserverState | null = null;
  let observation: Observation | null = null;
  let instant: EvidenceInstant | null = null;
  let failure: WatchkeeperFailure | null = null;
  let advisor: AdvisoryState | null = null;
  let advisoryFailure: WatchkeeperFailure | null = null;
  let constraints = unconfirmed();
  let sailState: SailState = { ...DEFAULT_SAIL_STATE };
  let liveOrigin: Origin | null = null;
  let replay: { scenarioId: string; stepIndex: number; playing: boolean } | null = null;
  let replayCache: { key: string; frame: ScenarioFrame } | null = null;
  const replayFrame = (): { frame: ScenarioFrame; info: ReplayInfo } | null => {
    if (!replay) return null;
    const scenario = scenarioById(replay.scenarioId);
    if (!scenario) {
      replay = null;
      return null;
    }
    const key = JSON.stringify([replay.scenarioId, replay.stepIndex, constraints, sailState]);
    if (replayCache?.key !== key) {
      replayCache = { key, frame: stepScenario(scenario, replay.stepIndex, { constraints, sailState }) };
    }
    const frame = replayCache.frame;
    return {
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
    constraints = unconfirmed();
    sailState = { ...DEFAULT_SAIL_STATE };
  };
  const stepAdvisor = (seen: Observation, evidence: EvidenceInstant) => {
    if (!advisor) advisor = createAdvisor({ origin: seen.origin, id: seen.id });
    let result: GuardedAdvice;
    try {
      result = adviseStep(advisor, seen, evidence, { constraints: { ...constraints }, sailState: { ...sailState } });
    } catch (error) {
      result = { ok: false, state: advisor, failure: { atMs: seen.nowMs, message: error instanceof Error ? error.message : String(error) } };
    }
    if (result.ok) {
      advisor = result.state;
      advisoryFailure = null;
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
    stepAdvisor(seen, evidence);
  };
  const replayExtras = () => ({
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
        origin: "simulated",
        observation: frame.observation,
        instant: frame.instant,
        failure: null,
        history: [...frame.observer.events].reverse().slice(0, historyShown),
        advisory: { current: frame.advisor.current, recent: [...frame.advisor.history].reverse().slice(0, recentShown), failure: null },
        constraints: { ...constraints },
        sailState: { ...sailState },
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
    constraints: { ...constraints },
    onConstraint(name, confirmed) {
      bridge.setConstraint(name, confirmed);
      return bridge.snapshot();
    },
    sailState: { ...sailState },
    onSail(patch) {
      bridge.setSailState(patch);
      return bridge.snapshot();
    },
  });
  const bridge: WatchkeeperBridge = {
    sample(next, origin) {
      liveOrigin = origin;
      // Observed data is never masked by a bench scenario. A running replay advances one step per sample.
      if (origin === "observed") replay = null;
      else if (replay?.playing) moveReplay(replay.stepIndex + 1);
      if (!state || state.origin !== origin) startWatch(origin);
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
      try {
        const result = expire(state, nowMs);
        accept(result.state, result.observation, { ...state.lastInstant, nowMs });
      } catch (error) {
        failure = { atMs: nowMs, message: error instanceof Error ? error.message : String(error) };
      }
    },
    setConstraint(name, confirmed) {
      if (!CONSTRAINT_NAMES.includes(name)) return;
      constraints = { ...constraints, [name]: confirmed ? true : null };
      // Re-assess the last evidence at the same instant so the view reflects the change at once.
      if (observation && instant && !failure) stepAdvisor(observation, instant);
    },
    setSailState(patch) {
      const merged = { ...sailState, ...patch };
      sailState = normalizeSailState({ ...merged, source: merged.mode === "unknown" ? "unknown" : "skipper-manual" });
      if (observation && instant && !failure) stepAdvisor(observation, instant);
    },
    selectScenario(id) {
      if (liveOrigin === "observed") {
        replay = null;
        return;
      }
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
  cleared: "condition cleared",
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
    snapshot.advisory.recent.length,
    snapshot.advisory.failure?.message ?? null,
    CONSTRAINT_NAMES.map((name) => snapshot.constraints[name]),
    snapshot.sailState,
    snapshot.allowReplay,
    snapshot.replay ? [snapshot.replay.scenarioId, snapshot.replay.stepIndex, snapshot.replay.playing] : null,
    Math.floor(nowMs / 1000),
  ]);
}

const CONSTRAINT_LABEL: Record<ConstraintName, string> = {
  seaRoomVerified: "Sea room clear",
  depthClear: "Depth clear",
  visibilityClear: "Visibility clear",
  windLimitsKnown: "Wind limits known",
};

const OUTCOME_LABEL: Record<OptionOutcome, string> = {
  clear: "No conflict found",
  insufficient: "Does not clear the contact",
  conflicted: "Second-contact conflict",
  "sailing-check": "Sailing check",
};

const WITHDRAWAL_LABEL: Record<WithdrawalReason, string> = {
  cleared: "condition cleared",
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

function advisorySection(snapshot: WatchkeeperSnapshot, root: HTMLElement): HTMLElement {
  const section = el("section", "wk-advice");
  section.dataset.watchkeeperAdvisory = "skipper-review";
  const head = el("div", "wk-advice-head");
  head.append(el("h2", undefined, "Advisory (skipper review)"), el("span", "wk-badge wk-review", "Review only — nothing is sent to the boat"));
  section.append(head);

  // Local context. Unchecked means unconfirmed. This only unlocks option evaluation in this view.
  const context = el("fieldset", "wk-context");
  context.append(el("legend", undefined, "Skipper-confirmed context (local view only)"));
  const boxes = el("div", "wk-context-boxes");
  for (const name of CONSTRAINT_NAMES) {
    const label = el("label", "wk-check");
    const input = el("input");
    input.type = "checkbox";
    input.checked = snapshot.constraints[name] === true;
    input.dataset.watchkeeperConstraint = name;
    input.addEventListener("change", () => {
      const panel = panelOf(input, root);
      const live = mounts.get(panel)?.snapshot ?? snapshot;
      rerender(panel, live.onConstraint?.(name, input.checked), `[data-watchkeeper-constraint="${name}"]`);
    });
    label.append(input, document.createTextNode(` ${CONSTRAINT_LABEL[name]}`));
    boxes.append(label);
  }
  context.append(boxes);
  context.append(
    el(
      "p",
      "wk-context-note",
      "Confirming these only unlocks option evaluation in this view. It sends no commands, changes no alarms and is forgotten when the page reloads.",
    ),
  );
  section.append(context);
  section.append(sailSelector(snapshot, root));

  const { advisory } = snapshot;
  if (snapshot.failure) {
    section.append(el("p", "wk-empty", "Advisory withheld while the observer is stopped."));
  } else if (advisory.failure) {
    const failure = el("p", "wk-failure", `Advisory stopped: ${advisory.failure.message}. Deterministic alarms keep running independently.`);
    failure.setAttribute("role", "status");
    section.append(failure);
  } else if (!advisory.current) {
    const degraded = snapshot.observation?.degraded;
    section.append(
      el("p", "wk-empty", degraded ? "No advisory open. Coverage is degraded, so absence is not reassurance." : "No advisory open."),
    );
  } else {
    const current = advisory.current;
    const narration = narrateAdvisory(current);
    const body = el("div", "wk-advice-body");
    body.dataset.advisory = current.id;
    body.dataset.kind = current.kind;
    body.dataset.status = current.status;
    const headline = el("p", "wk-advice-headline", narration.headline);
    body.append(headline);
    const lines = el("ul", "wk-advice-lines");
    for (const line of narration.lines) lines.append(el("li", undefined, line));
    body.append(lines);
    const p = current.provenance;
    body.append(
      el(
        "p",
        "wk-provenance",
        `${p.origin === "observed" ? "Observed" : "Simulated"} data · ${current.id} · opened ${formatClock(current.openedAtMs)} · assessed ${formatClock(p.assessedAtMs)}` +
          (p.evidenceFromMs != null && p.evidenceToMs != null ? ` · evidence ${formatClock(p.evidenceFromMs)}–${formatClock(p.evidenceToMs)}` : "") +
          ` · from ${p.concernKeys.length} concern${p.concernKeys.length === 1 ? "" : "s"}${p.degraded ? " · coverage degraded" : ""}`,
      ),
    );
    if (current.status === "options") {
      const options = el("section", "wk-options");
      options.append(el("h3", undefined, "Options to review (projections, not instructions)"));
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
    section.append(body);
  }

  if (advisory.recent.length > 0) {
    const recent = el("section", "wk-recent");
    recent.append(el("h3", undefined, "Recent advisories and withdrawals"));
    const list = el("ol", "wk-list");
    for (const record of advisory.recent) {
      const row = el("li", "wk-withdrawn");
      row.dataset.advisory = record.id;
      row.dataset.reason = record.withdrawalReason ?? "";
      const reason = record.withdrawalReason ? WITHDRAWAL_LABEL[record.withdrawalReason] : "ended";
      row.append(
        el("time", undefined, formatClock(record.withdrawnAtMs ?? record.updatedAtMs)),
        document.createTextNode(` Withdrawn · ${record.kind === "traffic" ? "traffic" : "conditions"}${record.primary ? ` · ${record.primary.label}` : ""} · ${reason}`),
      );
      if (record.withdrawalDetail) row.append(el("span", "wk-when", record.withdrawalDetail));
      list.append(row);
    }
    recent.append(list);
    section.append(recent);
  }
  return section;
}

export function renderWatchkeeper(snapshot: WatchkeeperSnapshot, nowMs: number): HTMLElement {
  const root = el("section", "watchkeeper");
  root.dataset.watchkeeper = "observer";
  root.setAttribute("aria-label", "Watchkeeper observer");

  const head = el("div", "wk-head");
  head.append(el("p", "wk-eyebrow", "Intelligent Watchkeeper · Phase 2 observer · Phase 3 advisory"), el("h1", undefined, "Watchkeeper"));
  const badges = el("div", "wk-badges");
  badges.append(el("span", "wk-badge wk-advisory", "Observer · Advisory only — independent of alarms"));
  if (snapshot.origin) {
    const origin = el("span", `wk-badge wk-origin`, snapshot.origin === "observed" ? "Observed data" : "Simulated data");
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
  head.append(
    badges,
    el(
      "p",
      "wk-note",
      "Records what is changing and offers options for the skipper to review. It does not steer, send routes, change alarm limits or acknowledge anything. Keep a proper lookout; local alarms run on their own.",
    ),
  );
  root.append(head);
  if (snapshot.allowReplay) root.append(replayStrip(snapshot, root));

  if (snapshot.failure) {
    const failure = el("p", "wk-failure", `Observer stopped: ${snapshot.failure.message}. Deterministic alarms keep running independently.`);
    failure.setAttribute("role", "status");
    root.append(failure);
  }

  const observation = snapshot.observation;
  if (!observation) {
    root.append(el("p", "wk-empty", "Waiting for the first observation."));
    return root;
  }

  if (observation.degraded) {
    const lost = observation.sources
      .filter((s) => s.quality !== "valid")
      .map((s) => `${SOURCE_LABEL[s.source]} ${QUALITY_LABEL[s.quality].toLowerCase()}`);
    const banner = el("p", "wk-degraded", `Degraded coverage: ${lost.join(" · ")}`);
    banner.setAttribute("role", "status");
    root.append(banner);
  }

  const sources = el("div", "wk-sources");
  for (const status of observation.sources) {
    const card = el("article", "wk-source");
    card.dataset.source = status.source;
    card.dataset.quality = status.quality;
    const chip = el("span", "wk-quality", QUALITY_LABEL[status.quality]);
    chip.dataset.quality = status.quality;
    card.append(el("h2", undefined, SOURCE_LABEL[status.source]), chip);
    card.append(el("p", "wk-age", `Last data ${formatAge(sourceAge(status.source, snapshot.instant))}`));
    card.append(el("p", "wk-since", `${QUALITY_LABEL[status.quality]} since ${formatClock(status.sinceMs)}`));
    const note = sourceNote(status.source, status.quality, observation);
    if (note) card.append(el("p", "wk-source-note", note));
    sources.append(card);
  }
  root.append(sources);
  root.append(advisorySection(snapshot, root));

  const concerns = el("section", "wk-concerns");
  concerns.append(el("h2", undefined, "Developing concerns"));
  if (observation.open.length === 0) {
    concerns.append(el("p", "wk-empty", observation.degraded ? "None open. Coverage is degraded, so absence is not reassurance." : "None open."));
  } else {
    const list = el("ul", "wk-list");
    for (const concern of observation.open) {
      const item = el("li", "wk-concern");
      item.dataset.kind = concern.kind;
      item.dataset.key = concern.key;
      item.append(
        el("strong", undefined, `${KIND_LABEL[concern.kind]} · ${subjectLabel(concern.subject, observation)}`),
        el("span", "wk-evidence", describeEvidence(concern)),
        el("span", "wk-when", `Open since ${formatClock(concern.openedAtMs)} · evidence ${formatClock(concern.evidence.fromMs)}–${formatClock(concern.evidence.toMs)}`),
      );
      list.append(item);
    }
    concerns.append(list);
  }
  root.append(concerns);

  const seen = new Set<string>();
  const withheld = observation.withheld.filter((item) => {
    const key = `${item.kind}|${item.subject}|${item.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const held = el("section", "wk-withheld");
  held.append(el("h2", undefined, "Not assessed"));
  if (withheld.length === 0) held.append(el("p", "wk-empty", "Every assessment has the inputs it needs."));
  else {
    const list = el("ul", "wk-list");
    for (const item of withheld) {
      const row = el("li", undefined, `${KIND_LABEL[item.kind]} · ${subjectLabel(item.subject, observation)} — ${item.reason.replace(/-/g, " ")}`);
      row.dataset.reason = item.reason;
      list.append(row);
    }
    held.append(list);
  }
  root.append(held);

  const history = el("section", "wk-history");
  history.append(el("h2", undefined, "Recent changes"));
  if (snapshot.history.length === 0) history.append(el("p", "wk-empty", "No changes recorded yet."));
  else {
    const list = el("ol", "wk-list");
    for (const event of snapshot.history) {
      const row = el("li", undefined);
      row.dataset.type = event.type;
      row.append(el("time", undefined, formatClock(event.atMs)), document.createTextNode(` ${eventText(event, observation)}`));
      list.append(row);
    }
    history.append(list);
  }
  root.append(history);

  root.append(el("p", "wk-foot", `Observed at ${formatClock(observation.nowMs)} · view ${formatClock(nowMs)}`));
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

const CONTROL_SELECTOR = "input, select, button, textarea";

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
  if (d.watchkeeperSail) return `sail:${d.watchkeeperSail}:${element.getAttribute("value") ?? ""}`;
  if (d.source) return `source:${d.source}`;
  if (tag === "option") return `option:${element.getAttribute("value") ?? ""}`;
  const cls = typeof element.className === "string" ? element.className.trim() : "";
  return cls ? `${tag}.${cls}` : tag;
}

function patchElement(current: Element, next: Element): void {
  // Attributes.
  for (const attr of [...current.attributes]) {
    if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
  }
  for (const attr of [...next.attributes]) {
    if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
  }
  // Form state lives in properties, not attributes.
  const tag = current.tagName.toLowerCase();
  if (tag === "input") {
    const a = current as HTMLInputElement;
    const b = next as HTMLInputElement;
    if (a.checked !== b.checked) a.checked = b.checked;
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
