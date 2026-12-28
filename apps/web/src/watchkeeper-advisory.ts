/**
 * Watchkeeper phase 3: advisory watchkeeper.
 *
 * A pure, deterministic reducer over phase 2 observations. It combines open developing
 * concerns into one skipper-review advisory at a time, evaluates a small bounded set of
 * review options against every valid tracked contact, flags second-contact conflicts,
 * suppresses options when required constraints are missing or unverified, and withdraws
 * an advisory at once when it no longer holds.
 *
 * Observe and advise only. It emits no command, sends nothing to a chartplotter or pilot,
 * changes no alarm limit and reads nothing from services/alarm-engine. Every option is a
 * projection for the skipper to review, never an instruction. A language model, if one is
 * ever added, may only phrase an existing record through the narration seam at the end of
 * this file; it cannot alter geometry, conflicts, suppression or withdrawal.
 */
import { cpaTcpa, METERS_PER_NM } from "./ais";
import type { EvidenceInstant, Origin } from "./watchkeeper-evidence";
import {
  angleDiff,
  createObserver,
  observe,
  type CloseReason,
  type ConcernEvidence,
  type ConcernKind,
  type ContactView,
  type Observation,
  type ObserverConfig,
  type Quality,
  type SourceId,
  type SourceStatus,
} from "./watchkeeper-observer";

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

/** External context Watchkeeper cannot verify itself. Absent or null means unverified. */
export const CONSTRAINT_NAMES = ["seaRoomVerified", "depthClear", "visibilityClear", "windLimitsKnown"] as const;
export type ConstraintName = (typeof CONSTRAINT_NAMES)[number];
export type AdvisoryConstraints = Partial<Record<ConstraintName, boolean | null>>;
const CONSTRAINT_SLUG: Record<ConstraintName, string> = {
  seaRoomVerified: "sea-room",
  depthClear: "depth",
  visibilityClear: "visibility",
  windLimitsKnown: "wind-limits",
};

/** Points of sail by absolute true wind angle. Bands: ≤35° head to wind, ≤60° close-hauled, ≤80° close reach, ≤110° beam reach, <160° broad reach, ≥160° running. */
export type PointOfSail = "head-to-wind" | "close-hauled" | "close-reach" | "beam-reach" | "broad-reach" | "running";
/** Signal K convention: positive TWA is wind from starboard (starboard tack). "none" when dead ahead or dead astern. */
export type Tack = "starboard" | "port" | "none";
export type PointOfSailReading = { pointOfSail: PointOfSail; tack: Tack; twaDeg: number };

/** Classify a boat-relative true wind angle. Returns null for a non-finite angle. */
export function classifyPointOfSail(twaRad: number): PointOfSailReading | null {
  if (typeof twaRad !== "number" || !Number.isFinite(twaRad)) return null;
  const twaDeg = angleDiff(twaRad, 0) / DEG;
  const abs = Math.abs(twaDeg);
  const pointOfSail: PointOfSail =
    abs <= 35 ? "head-to-wind" : abs <= 60 ? "close-hauled" : abs <= 80 ? "close-reach" : abs <= 110 ? "beam-reach" : abs < 160 ? "broad-reach" : "running";
  const tack: Tack = abs < 0.5 || abs > 179.5 ? "none" : twaDeg > 0 ? "starboard" : "port";
  return { pointOfSail, tack, twaDeg };
}

const POINT_TEXT: Record<PointOfSail, string> = {
  "head-to-wind": "head to wind",
  "close-hauled": "close-hauled",
  "close-reach": "close reach",
  "beam-reach": "beam reach",
  "broad-reach": "broad reach",
  running: "running",
};

/** Plain text such as "Port broad reach · TWA −135°". */
export function describePointOfSail(reading: PointOfSailReading): string {
  const side = reading.tack === "none" || reading.pointOfSail === "head-to-wind" ? "" : reading.tack === "port" ? "Port " : "Starboard ";
  const text = side ? side + POINT_TEXT[reading.pointOfSail] : POINT_TEXT[reading.pointOfSail].charAt(0).toUpperCase() + POINT_TEXT[reading.pointOfSail].slice(1);
  const deg = Math.round(reading.twaDeg);
  return text + " · TWA " + (deg < 0 ? "−" + Math.abs(deg) : String(deg)) + "°";
}

/**
 * HR38 sail state. Skipper-declared for now ("skipper-manual"); "estimated" is the seam for
 * future inference (for example a camera). Unknown is conservative: the boat is assumed to be
 * under sail, and rig-specific checks are not applied.
 */
export type SailStateSource = "unknown" | "skipper-manual" | "estimated";
export type PropulsionMode = "unknown" | "sailing" | "motorsailing" | "motoring";
export type MainsailState = "down" | "full" | "r1" | "r2" | "r3";
export type GenoaState = "off" | "full" | "reefed";
export type SailState = {
  source: SailStateSource;
  mode: PropulsionMode;
  mainsail: MainsailState;
  genoa: GenoaState;
  staysail: boolean;
  drifter: boolean;
  poledOut: boolean;
};

export const DEFAULT_SAIL_STATE: SailState = {
  source: "unknown",
  mode: "unknown",
  mainsail: "down",
  genoa: "off",
  staysail: false,
  drifter: false,
  poledOut: false,
};

const SAIL_SOURCES: SailStateSource[] = ["unknown", "skipper-manual", "estimated"];
export const PROPULSION_MODES: PropulsionMode[] = ["unknown", "sailing", "motorsailing", "motoring"];
export const MAINSAIL_STATES: MainsailState[] = ["down", "full", "r1", "r2", "r3"];
export const GENOA_STATES: GenoaState[] = ["off", "full", "reefed"];

/** Fill gaps and reject unknown values with the conservative defaults. */
export function normalizeSailState(input?: Partial<SailState> | null): SailState {
  const s = input ?? {};
  const mode = PROPULSION_MODES.includes(s.mode as PropulsionMode) ? (s.mode as PropulsionMode) : "unknown";
  return {
    source: mode === "unknown" ? "unknown" : SAIL_SOURCES.includes(s.source as SailStateSource) ? (s.source as SailStateSource) : "skipper-manual",
    mode,
    mainsail: MAINSAIL_STATES.includes(s.mainsail as MainsailState) ? (s.mainsail as MainsailState) : "down",
    genoa: GENOA_STATES.includes(s.genoa as GenoaState) ? (s.genoa as GenoaState) : "off",
    staysail: s.staysail === true,
    drifter: s.drifter === true,
    poledOut: s.poledOut === true,
  };
}

/** Short text such as "sailing · main R2 · genoa reefed · staysail". */
export function describeSailState(sail: SailState): string {
  if (sail.mode === "unknown") return "unknown";
  if (sail.mode === "motoring") return "motoring";
  const parts: string[] = [sail.mode];
  parts.push("main " + (sail.mainsail === "full" || sail.mainsail === "down" ? sail.mainsail : sail.mainsail.toUpperCase()));
  parts.push("genoa " + sail.genoa);
  if (sail.staysail) parts.push("staysail");
  if (sail.drifter) parts.push("drifter");
  if (sail.poledOut) parts.push("poled out");
  return parts.join(" · ");
}

export const OPTION_IDS = ["hold", "starboard-15", "starboard-30", "port-15", "port-30", "reduce-speed"] as const;
export type OptionId = (typeof OPTION_IDS)[number];
export type OptionKind = "hold" | "alter-course" | "reduce-speed";

export type AdvisoryConfig = {
  /** Projected CPA below which an option does not clear a contact. A review distance, not an alarm limit. */
  reviewCpaM: number;
  /** Only closest approaches within this many seconds count as conflicts. */
  horizonS: number;
  smallAlterationRad: number;
  largeAlterationRad: number;
  /** Fraction of present speed for the reduce-speed option. */
  speedRatio: number;
  /** A projected true wind angle within this of dead downwind is flagged near-gybe. */
  gybeMarginRad: number;
  /** A projected true wind angle inside this is flagged head-to-wind. */
  headToWindRad: number;
  /** A poled-out headsail needs a sail change when heading up inside this true wind angle. */
  poledOutMinTwaRad: number;
  /** A drifter needs a sail change when heading up inside this true wind angle. */
  drifterMinTwaRad: number;
  /** A drifter needs a sail change at or above this true wind speed. */
  drifterMaxTwsMps: number;
  /** Full main or genoa heading up from off the wind at or above this true wind speed is flagged powering-up. */
  poweringUpTwsMps: number;
  /** "Off the wind" for the powering-up check: present true wind angle at least this. */
  offWindTwaRad: number;
  /** Minimum head-up (reduction in true wind angle) for the powering-up check. */
  poweringUpHeadUpRad: number;
  /** Order in which clear options are listed for review. "hold" is the baseline and never listed first. */
  optionOrder: Exclude<OptionId, "hold">[];
  /** External constraints that must be explicitly true before options are shown. */
  requiredConstraints: ConstraintName[];
  historyLimit: number;
  /** A projected CPA this much closer than when the advisory was last revised is a material escalation. */
  escalationCpaM: number;
  /** A closest approach projected this much earlier than when the advisory was last revised is a material escalation. */
  escalationEarlierS: number;
  /** Passing below this time to closest approach is a material escalation. A review sensitivity, not a deadline or an alarm limit. */
  escalationTcpaS: number;
  /** True wind this much stronger than when the advisory was last revised is a material escalation. */
  escalationWindMps: number;
};

/** Advisory sensitivities. Separate from the AIS display limits and the alarm engine, which are not read or changed. */
export const DEFAULT_ADVISORY_CONFIG: AdvisoryConfig = {
  reviewCpaM: 0.5 * 1852,
  horizonS: 30 * 60,
  smallAlterationRad: 15 * DEG,
  largeAlterationRad: 30 * DEG,
  speedRatio: 0.5,
  gybeMarginRad: 20 * DEG,
  headToWindRad: 35 * DEG,
  poledOutMinTwaRad: 110 * DEG,
  drifterMinTwaRad: 85 * DEG,
  drifterMaxTwsMps: 15 * KN,
  poweringUpTwsMps: 18 * KN,
  offWindTwaRad: 110 * DEG,
  poweringUpHeadUpRad: 10 * DEG,
  optionOrder: ["starboard-30", "starboard-15", "reduce-speed", "port-30", "port-15"],
  requiredConstraints: [...CONSTRAINT_NAMES],
  historyLimit: 200,
  escalationCpaM: 0.1 * 1852,
  escalationEarlierS: 3 * 60,
  escalationTcpaS: 6 * 60,
  escalationWindMps: 5 * KN,
};

export type Side = "ahead" | "starboard" | "port" | "astern";

export type AdvisoryContact = {
  id: string;
  label: string;
  quality: Quality;
  rangeM: number | null;
  bearingRad: number | null;
  /** Bearing relative to heading (or COG when heading is not valid), (-pi, pi]. */
  relativeBearingRad: number | null;
  side: Side | null;
  cpaM: number | null;
  tcpaS: number | null;
  assessedAtMs: number;
};

export type OptionConflict = {
  contactId: string;
  label: string;
  cpaM: number;
  tcpaS: number | null;
  /** The same contact's CPA and TCPA if present course and speed are held. */
  holdCpaM: number;
  holdTcpaS: number | null;
};

export type SailingFlag = "near-gybe" | "head-to-wind" | "tack-required" | "gybe-required" | "sail-change-needed" | "powering-up";
export type OptionOutcome = "clear" | "insufficient" | "conflicted" | "sailing-check";

export type AdvisoryOption = {
  id: OptionId;
  kind: OptionKind;
  label: string;
  courseChangeRad: number;
  speedRatio: number;
  projectedCogRad: number;
  projectedSogMps: number;
  primaryCpaM: number;
  primaryTcpaS: number | null;
  primaryClears: boolean;
  conflicts: OptionConflict[];
  projectedTwaRad: number;
  sailingFlags: SailingFlag[];
  outcome: OptionOutcome;
  notes: string[];
};

export type AdvisoryConcern = { key: string; kind: ConcernKind; subject: string; openedAtMs: number; evidence: ConcernEvidence };

export type AdvisoryKind = "traffic" | "conditions";
/** options: review options evaluated; suppressed: options withheld; brief: no manoeuvre question (conditions only). */
export type AdvisoryStatus = "options" | "suppressed" | "brief";
export type AdvisoryLifecycle = "opened" | "updated" | "withdrawn";
export type WithdrawalReason =
  | CloseReason
  | "primary-changed"
  | "option-conflicted"
  | "option-invalid"
  | "constraints-unverified"
  | "superseded";

export type AdvisoryProvenance = {
  origin: Origin;
  watchId: string;
  assessedAtMs: number;
  evidenceFromMs: number | null;
  evidenceToMs: number | null;
  concernKeys: string[];
  sources: SourceStatus[];
  degraded: boolean;
  constraints: Record<ConstraintName, boolean | null>;
  sailState: SailState;
};

/** Null means the value was not available, so it can neither escalate nor stand for zero. */
export type EscalationBaseline = { cpaM: number | null; cpaAtMs: number | null; tcpaS: number | null; windMps: number | null };

export type AdvisoryRecord = {
  id: string;
  seq: number;
  /**
   * Material-change counter for this advisory. Starts at 0 on `opened`, increments by 1 on every
   * update where `signature()` changes or the situation escalates materially. Stable across updates within the same `nowMs` (where
   * `updatedAtMs` would collide), so consumers can safely bind decisions to a specific revision.
   */
  revision: number;
  /** What the skipper could see when this revision was made. Escalation is measured from here. */
  revisedFrom: EscalationBaseline;
  kind: AdvisoryKind;
  status: AdvisoryStatus;
  lifecycle: AdvisoryLifecycle;
  /** Always true: nothing here is sent anywhere. */
  reviewOnly: true;
  openedAtMs: number;
  updatedAtMs: number;
  withdrawnAtMs: number | null;
  withdrawalReason: WithdrawalReason | null;
  withdrawalDetail: string | null;
  supersedes: string | null;
  /** Present point of sail, or null when wind is not valid. */
  pointOfSail: PointOfSailReading | null;
  primary: AdvisoryContact | null;
  otherTraffic: AdvisoryContact[];
  unassessedContacts: { id: string; label: string; quality: Quality }[];
  concerns: AdvisoryConcern[];
  options: AdvisoryOption[];
  leadingOptionId: OptionId | null;
  suppressedReasons: string[];
  caveats: string[];
  changes: string[];
  provenance: AdvisoryProvenance;
};

export type AdvisoryEvent =
  | { atMs: number; type: "advisory-opened"; advisoryId: string; kind: AdvisoryKind; status: AdvisoryStatus; supersedes: string | null }
  | { atMs: number; type: "advisory-updated"; advisoryId: string; status: AdvisoryStatus; changes: string[] }
  | { atMs: number; type: "advisory-suppressed"; advisoryId: string; reasons: string[] }
  | { atMs: number; type: "advisory-withdrawn"; advisoryId: string; reason: WithdrawalReason; detail: string };

export type AdvisoryState = {
  schema: 1;
  origin: Origin;
  id: string;
  config: AdvisoryConfig;
  seq: number;
  lastNowMs: number | null;
  current: AdvisoryRecord | null;
  history: AdvisoryRecord[];
  events: AdvisoryEvent[];
};

export type AdvisoryOutput = {
  origin: Origin;
  id: string;
  nowMs: number;
  current: AdvisoryRecord | null;
  withdrawn: AdvisoryRecord[];
  events: AdvisoryEvent[];
};

export type AdvisoryContext = { constraints?: AdvisoryConstraints; sailState?: Partial<SailState> | null };

const ORIGINS = new Set<Origin>(["simulated", "observed"]);

export function createAdvisor(input: { origin: Origin; id: string; config?: Partial<AdvisoryConfig> }): AdvisoryState {
  if (!ORIGINS.has(input.origin)) throw new Error("Watchkeeper advisor needs origin simulated or observed");
  const config: AdvisoryConfig = { ...DEFAULT_ADVISORY_CONFIG, ...input.config };
  for (const key of [
    "reviewCpaM",
    "horizonS",
    "smallAlterationRad",
    "largeAlterationRad",
    "speedRatio",
    "gybeMarginRad",
    "headToWindRad",
    "poledOutMinTwaRad",
    "drifterMinTwaRad",
    "drifterMaxTwsMps",
    "poweringUpTwsMps",
    "offWindTwaRad",
    "poweringUpHeadUpRad",
    "historyLimit",
    "escalationCpaM",
    "escalationEarlierS",
    "escalationTcpaS",
    "escalationWindMps",
  ] as const) {
    const value = config[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error("Watchkeeper advisor config " + key + " must be a finite, non-negative number");
    }
  }
  if (config.speedRatio >= 1) throw new Error("speedRatio must be below 1");
  if (config.optionOrder.some((id) => !OPTION_IDS.includes(id) || id === ("hold" as OptionId))) throw new Error("optionOrder lists an unknown option");
  if (config.requiredConstraints.some((name) => !CONSTRAINT_NAMES.includes(name))) throw new Error("requiredConstraints lists an unknown constraint");
  return {
    schema: 1,
    origin: input.origin,
    id: input.id,
    config: structuredClone(config),
    seq: 0,
    lastNowMs: null,
    current: null,
    history: [],
    events: [],
  };
}

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

function normalizeAngle(a: number): number {
  const r = a % (2 * Math.PI);
  return r < 0 ? r + 2 * Math.PI : r;
}

const sourceQuality = (observation: Observation, source: SourceId): Quality =>
  observation.sources.find((item) => item.source === source)?.quality ?? "missing";

function normalizeConstraints(constraints: AdvisoryConstraints | undefined): Record<ConstraintName, boolean | null> {
  const out = {} as Record<ConstraintName, boolean | null>;
  for (const name of CONSTRAINT_NAMES) {
    const value = constraints?.[name];
    out[name] = value === true ? true : value === false ? false : null;
  }
  return out;
}

/** Reference direction for relative bearings: heading when valid, else COG when own motion is valid. */
function referenceDirection(observation: Observation, instant: EvidenceInstant): number | null {
  if (sourceQuality(observation, "heading") === "valid" && finite(instant.own.headingRad)) return instant.own.headingRad;
  if (sourceQuality(observation, "own-motion") === "valid" && finite(instant.own.cogRad)) return instant.own.cogRad;
  return null;
}

function contactOf(view: ContactView, reference: number | null, nowMs: number): AdvisoryContact {
  const relative = view.bearingRad != null && reference != null ? angleDiff(view.bearingRad, reference) : null;
  const side: Side | null =
    relative == null
      ? null
      : Math.abs(relative) <= 10 * DEG
        ? "ahead"
        : Math.abs(relative) >= 170 * DEG
          ? "astern"
          : relative > 0
            ? "starboard"
            : "port";
  return {
    id: view.id,
    label: view.label,
    quality: view.quality,
    rangeM: view.rangeM,
    bearingRad: view.bearingRad,
    relativeBearingRad: relative,
    side,
    cpaM: view.cpaM,
    tcpaS: view.tcpaS,
    assessedAtMs: nowMs,
  };
}

/** A contact that can be the primary of a traffic advisory: valid, with a CPA ahead in time. */
function qualifies(view: ContactView | undefined): view is ContactView {
  return view != null && view.quality === "valid" && view.cpaM != null && view.tcpaS != null && view.tcpaS >= 0;
}

/**
 * Why manoeuvre options cannot be shown. Empty means every required input and
 * constraint is present and valid. Order is fixed so output is deterministic.
 */
export function suppressionReasons(
  observation: Observation,
  primaryId: string | null,
  constraints: Record<ConstraintName, boolean | null>,
  config: AdvisoryConfig,
): string[] {
  const reasons: string[] = [];
  for (const source of ["own-fix", "own-motion", "heading", "wind"] as const) {
    const quality = sourceQuality(observation, source);
    if (quality !== "valid") reasons.push(source + "-" + quality);
  }
  if (primaryId != null) {
    const primary = observation.contacts.find((view) => view.id === primaryId);
    if (!primary) reasons.push("primary-contact-dropped");
    else if (primary.quality !== "valid") reasons.push("primary-contact-" + primary.quality);
  }
  for (const view of observation.contacts) {
    if (view.id !== primaryId && view.quality !== "valid") reasons.push("contact-" + view.quality + ":" + view.id);
  }
  for (const name of CONSTRAINT_NAMES) {
    if (!config.requiredConstraints.includes(name)) continue;
    const value = constraints[name];
    if (value === false) reasons.push(CONSTRAINT_SLUG[name] + "-not-clear");
    else if (value !== true) reasons.push(CONSTRAINT_SLUG[name] + "-unverified");
  }
  return reasons;
}

type OptionSpec = { id: OptionId; kind: OptionKind; delta: number; ratio: number; label: string };

function optionSpecs(config: AdvisoryConfig): OptionSpec[] {
  const small = Math.round(config.smallAlterationRad / DEG);
  const large = Math.round(config.largeAlterationRad / DEG);
  const percent = Math.round(config.speedRatio * 100);
  return [
    { id: "hold", kind: "hold", delta: 0, ratio: 1, label: "Hold present course and speed and monitor" },
    { id: "starboard-15", kind: "alter-course", delta: config.smallAlterationRad, ratio: 1, label: "Alter course " + small + "° to starboard" },
    { id: "starboard-30", kind: "alter-course", delta: config.largeAlterationRad, ratio: 1, label: "Alter course " + large + "° to starboard" },
    { id: "port-15", kind: "alter-course", delta: -config.smallAlterationRad, ratio: 1, label: "Alter course " + small + "° to port" },
    { id: "port-30", kind: "alter-course", delta: -config.largeAlterationRad, ratio: 1, label: "Alter course " + large + "° to port" },
    { id: "reduce-speed", kind: "reduce-speed", delta: 0, ratio: config.speedRatio, label: "Reduce speed to " + percent + "% of present" },
  ];
}

function clears(result: { cpaM: number; tcpaS: number | null }, config: AdvisoryConfig): boolean {
  if (result.tcpaS == null) return result.cpaM >= config.reviewCpaM;
  if (result.tcpaS < 0) return true;
  return result.cpaM >= config.reviewCpaM || result.tcpaS > config.horizonS;
}

function conflicts(result: { cpaM: number; tcpaS: number | null }, config: AdvisoryConfig): boolean {
  if (result.tcpaS == null) return result.cpaM < config.reviewCpaM;
  return result.tcpaS >= 0 && result.tcpaS <= config.horizonS && result.cpaM < config.reviewCpaM;
}

/**
 * Project each bounded option against every valid tracked contact. Assumes the change is
 * made at once and every contact holds its course and speed. Callers must have checked
 * that own fix, motion, heading and wind are valid (suppressionReasons is empty).
 */
export function evaluateOptions(
  observation: Observation,
  instant: EvidenceInstant,
  primaryId: string,
  primarySide: Side | null,
  config: AdvisoryConfig,
  sailState: SailState = DEFAULT_SAIL_STATE,
): AdvisoryOption[] {
  const own = instant.own;
  const twa = instant.wind?.angleTrueWaterRad;
  const tws = instant.wind?.speedTrueMps;
  const sail = normalizeSailState(sailState);
  if (!finite(own.latitude) || !finite(own.longitude) || !finite(own.cogRad) || !finite(own.sogMps) || !finite(twa)) {
    throw new Error("Watchkeeper advisor needs valid own fix, motion and wind to evaluate options");
  }
  const assessed = observation.contacts
    .filter((view) => view.quality === "valid")
    .map((view) => ({ view, raw: instant.contacts.find((contact) => contact.id === view.id) }))
    .filter(
      (item): item is { view: ContactView; raw: NonNullable<typeof item.raw> } =>
        item.raw != null && finite(item.raw.latitude) && finite(item.raw.longitude) && finite(item.raw.cogRad) && finite(item.raw.sogMps),
    );
  if (!assessed.some((item) => item.view.id === primaryId)) throw new Error("Watchkeeper advisor primary contact is not assessable");
  const project = (cogRad: number, sogMps: number) =>
    assessed.map(({ view, raw }) => ({
      view,
      ...cpaTcpa(
        { latitude: own.latitude as number, longitude: own.longitude as number, cogRad, sogMps },
        { latitude: raw.latitude as number, longitude: raw.longitude as number, cogRad: raw.cogRad as number, sogMps: raw.sogMps as number },
      ),
    }));
  const hold = new Map(project(own.cogRad, own.sogMps).map((item) => [item.view.id, item]));
  const portCare = primarySide === "starboard" || primarySide === "ahead";
  return optionSpecs(config).map((spec) => {
    const projectedCogRad = normalizeAngle((own.cogRad as number) + spec.delta);
    const projectedSogMps = (own.sogMps as number) * spec.ratio;
    const results = project(projectedCogRad, projectedSogMps);
    const primary = results.find((item) => item.view.id === primaryId)!;
    const found: OptionConflict[] = results
      .filter((item) => item.view.id !== primaryId && conflicts(item, config))
      .map((item) => {
        const base = hold.get(item.view.id)!;
        return { contactId: item.view.id, label: item.view.label, cpaM: item.cpaM, tcpaS: item.tcpaS, holdCpaM: base.cpaM, holdTcpaS: base.tcpaS };
      })
      .sort((a, b) => a.cpaM - b.cpaM || (a.contactId < b.contactId ? -1 : a.contactId > b.contactId ? 1 : 0));
    const projectedTwaRad = angleDiff((twa as number) - spec.delta, 0);
    const sailing = sailingChecks(twa as number, spec.delta, finite(tws) ? tws : null, sail, config);
    const sailingFlags = sailing.flags;
    const primaryClears = clears(primary, config);
    const outcome: OptionOutcome = found.length > 0 ? "conflicted" : sailingFlags.length > 0 ? "sailing-check" : primaryClears ? "clear" : "insufficient";
    const notes: string[] = [];
    if (spec.kind === "hold") notes.push("Baseline: present course and speed.");
    else notes.push("Assumes the change is made at once and every contact holds course and speed.");
    if (spec.kind === "alter-course" && spec.delta < 0 && portCare) {
      notes.push("A port alteration for a vessel forward of the beam to starboard needs particular care under COLREGs; the skipper decides.");
    }
    if (spec.kind === "reduce-speed") notes.push("Under sail, slowing needs sail handling that Watchkeeper does not verify.");
    notes.push(...sailing.notes);
    if (sail.mode === "motoring" && spec.kind === "alter-course") notes.push("Motoring (skipper-declared): sailing checks are not applied.");
    return {
      id: spec.id,
      kind: spec.kind,
      label: spec.label,
      courseChangeRad: spec.delta,
      speedRatio: spec.ratio,
      projectedCogRad,
      projectedSogMps,
      primaryCpaM: primary.cpaM,
      primaryTcpaS: primary.tcpaS,
      primaryClears,
      conflicts: found,
      projectedTwaRad,
      sailingFlags,
      outcome,
      notes,
    };
  });
}

/**
 * Deterministic sailing checks for one projected alteration. A positive delta is a turn to
 * starboard, which lowers the boat-relative true wind angle. Motoring skips every sailing-only
 * flag. Unknown is treated as under sail, but rig-specific checks need a declared sail state.
 */
export function sailingChecks(
  twaRad: number,
  deltaRad: number,
  twsMps: number | null,
  sailState: SailState,
  config: AdvisoryConfig,
): { flags: SailingFlag[]; notes: string[] } {
  const sail = normalizeSailState(sailState);
  const flags: SailingFlag[] = [];
  const notes: string[] = [];
  if (sail.mode === "motoring") return { flags, notes };
  const current = angleDiff(twaRad, 0);
  const raw = current - deltaRad;
  const projected = angleDiff(raw, 0);
  const abs = Math.abs(projected);
  const declared = sail.mode === "sailing" || sail.mode === "motorsailing";
  const headsailOnly = declared && sail.mainsail === "down" && !sail.poledOut;
  const add = (flag: SailingFlag, note: string) => {
    if (!flags.includes(flag)) flags.push(flag);
    if (!notes.includes(note)) notes.push(note);
  };
  const tackRequired = deltaRad !== 0 && ((current > 0 && raw < 0) || (current < 0 && raw > 0));
  const gybeRequired = deltaRad !== 0 && (raw > Math.PI || raw < -Math.PI);
  if (abs >= Math.PI - config.gybeMarginRad) {
    add("near-gybe", headsailOnly
      ? "Projected course puts the wind near dead astern; headsail only, no boom to gybe, but the headsail may collapse."
      : "Projected course puts the wind near dead astern: possible gybe.");
  }
  if (abs <= config.headToWindRad) add("head-to-wind", "Projected course is close to head to wind: possible tack or loss of drive.");
  if (tackRequired) add("tack-required", "This alteration turns the bow through the wind: a tack is required.");
  if (gybeRequired) {
    add("gybe-required", headsailOnly
      ? "This alteration turns the stern through the wind: the headsail must be gybed (no boom with the main down)."
      : "This alteration turns the stern through the wind: a gybe is required.");
  }
  if (declared) {
    if (sail.poledOut && (gybeRequired || tackRequired || flags.includes("near-gybe") || abs < config.poledOutMinTwaRad)) {
      add("sail-change-needed", "Headsail poled out — unpole before heading up or gybing.");
    }
    if (sail.drifter && (abs < config.drifterMinTwaRad || (twsMps != null && twsMps >= config.drifterMaxTwsMps))) {
      add("sail-change-needed", "Drifter set — douse/furl before heading up or in freshening wind.");
    }
    const fullCanvas = sail.mainsail === "full" || sail.genoa === "full";
    const headUp = Math.abs(current) - abs;
    if (
      fullCanvas &&
      twsMps != null &&
      twsMps >= config.poweringUpTwsMps &&
      Math.abs(current) >= config.offWindTwaRad &&
      headUp >= config.poweringUpHeadUpRad - 1e-9
    ) {
      add("powering-up", "Heading up with full main/genoa in strong breeze — check trim or reef.");
    }
  }
  return { flags, notes };
}

const FLAG_TEXT: Record<SailingFlag, string> = {
  "near-gybe": "near a possible gybe",
  "head-to-wind": "close to head to wind",
  "tack-required": "a tack is required",
  "gybe-required": "a gybe is required",
  "sail-change-needed": "a sail change is needed",
  "powering-up": "powering up with full sail in strong breeze",
};

const flagText = (flags: SailingFlag[]) => flags.map((flag) => FLAG_TEXT[flag]).join(", ");

const BASE_CAVEATS = [
  "Skipper review only. Nothing has been sent to the chartplotter or pilot, and no course or speed change has been made.",
  "Lookout and the applicable COLREGs remain the skipper's responsibility; a larger projected CPA alone does not make a course suitable.",
  "Radar tracks are unavailable. Non-AIS and unlit targets are not covered.",
  "Sea room, depth, sail trim and vessel limits are not verified by Watchkeeper.",
];

type Draft = Omit<
  AdvisoryRecord,
  "id" | "seq" | "revision" | "revisedFrom" | "lifecycle" | "openedAtMs" | "updatedAtMs" | "withdrawnAtMs" | "withdrawalReason" | "withdrawalDetail" | "supersedes" | "changes"
>;

function assess(
  observation: Observation,
  instant: EvidenceInstant,
  constraints: Record<ConstraintName, boolean | null>,
  sailState: SailState,
  config: AdvisoryConfig,
): Draft | null {
  const nowMs = observation.nowMs;
  const viewById = new Map(observation.contacts.map((view) => [view.id, view]));
  const closing = observation.open
    .filter((concern) => concern.kind === "contact-closing" && qualifies(viewById.get(concern.subject)))
    .map((concern) => viewById.get(concern.subject) as ContactView)
    .sort(
      (a, b) =>
        (a.tcpaS as number) - (b.tcpaS as number) || (a.cpaM as number) - (b.cpaM as number) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const contributing = observation.open.filter(
    (concern) => concern.kind !== "contact-closing" || qualifies(viewById.get(concern.subject)),
  );
  if (contributing.length === 0) return null;
  const reference = referenceDirection(observation, instant);
  const primaryView = closing[0] ?? null;
  const primary = primaryView ? contactOf(primaryView, reference, nowMs) : null;
  const otherTraffic = observation.contacts
    .filter((view) => view.quality === "valid" && view.id !== primaryView?.id)
    .map((view) => contactOf(view, reference, nowMs))
    .sort((a, b) => (a.rangeM ?? Infinity) - (b.rangeM ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const unassessedContacts = observation.contacts
    .filter((view) => view.quality !== "valid")
    .map((view) => ({ id: view.id, label: view.label, quality: view.quality }));
  const concerns: AdvisoryConcern[] = contributing.map((concern) => ({
    key: concern.key,
    kind: concern.kind,
    subject: concern.subject,
    openedAtMs: concern.openedAtMs,
    evidence: { ...concern.evidence },
  }));
  let status: AdvisoryStatus = "brief";
  let options: AdvisoryOption[] = [];
  let leadingOptionId: OptionId | null = null;
  let suppressedReasons: string[] = [];
  if (primary) {
    suppressedReasons = suppressionReasons(observation, primary.id, constraints, config);
    if (suppressedReasons.length > 0) {
      status = "suppressed";
    } else {
      status = "options";
      options = evaluateOptions(observation, instant, primary.id, primary.side, config, sailState);
      leadingOptionId = config.optionOrder.find((id) => options.find((option) => option.id === id)?.outcome === "clear") ?? null;
    }
  }
  const caveats = [...BASE_CAVEATS];
  for (const contact of unassessedContacts) caveats.push("Contact " + contact.label + " is " + contact.quality + " and was not assessed.");
  const fromTimes = concerns.map((concern) => concern.evidence.fromMs);
  const toTimes = concerns.map((concern) => concern.evidence.toMs);
  const twa = instant.wind?.angleTrueWaterRad;
  const pointOfSail =
    sourceQuality(observation, "wind") === "valid" && finite(twa) ? classifyPointOfSail(twa) : null;
  return {
    kind: primary ? "traffic" : "conditions",
    status,
    reviewOnly: true,
    pointOfSail,
    primary,
    otherTraffic,
    unassessedContacts,
    concerns,
    options,
    leadingOptionId,
    suppressedReasons,
    caveats,
    provenance: {
      origin: observation.origin,
      watchId: observation.id,
      assessedAtMs: nowMs,
      evidenceFromMs: fromTimes.length ? Math.min(...fromTimes) : null,
      evidenceToMs: toTimes.length ? Math.max(...toTimes) : null,
      concernKeys: concerns.map((concern) => concern.key),
      sources: observation.sources.map((item) => ({ ...item })),
      degraded: observation.degraded,
      constraints: { ...constraints },
      sailState: { ...sailState },
    },
  };
}

function signature(record: Draft): string {
  return JSON.stringify({
    kind: record.kind,
    status: record.status,
    primary: record.primary?.id ?? null,
    concerns: record.concerns.map((concern) => concern.key),
    leading: record.leadingOptionId,
    options: record.options.map((option) => [option.id, option.outcome, option.conflicts.map((c) => c.contactId), option.sailingFlags]),
    suppressed: record.suppressedReasons,
    sail: record.provenance.sailState,
  });
}

const fmtNm = (m: number) => (m / METERS_PER_NM).toFixed(2);
const fmtMin = (s: number | null) => (s == null ? "no relative motion" : Math.max(0, Math.round(s / 60)) + " min");
const fmtDeg = (rad: number) => Math.round(Math.abs(rad) / DEG) + "°";

function escalationBaseline(draft: Draft, nowMs: number): EscalationBaseline {
  const { cpaM = null, tcpaS = null } = draft.primary ?? {};
  const wind = draft.concerns.find((concern) => concern.kind === "wind-rising");
  return { cpaM, tcpaS, cpaAtMs: tcpaS == null ? null : nowMs + tcpaS * 1000, windMps: wind ? wind.evidence.to : null };
}

/**
 * Material worsening since the last revision that leaves the signature unchanged: the same contact
 * closing tighter, sooner or soon, or the wind rising further. Only worsening counts, and the baseline
 * moves only with a revision, so slow drift adds up and jitter around one value does not repeat.
 */
function escalations(from: EscalationBaseline, now: EscalationBaseline, config: AdvisoryConfig): string[] {
  const out: string[] = [];
  if (from.cpaM != null && now.cpaM != null && from.cpaM - now.cpaM >= config.escalationCpaM) {
    out.push("Projected closest approach tightened to " + fmtNm(now.cpaM) + " NM, was " + fmtNm(from.cpaM) + " NM.");
  }
  if (from.cpaAtMs != null && now.cpaAtMs != null && from.cpaAtMs - now.cpaAtMs >= config.escalationEarlierS * 1000) {
    out.push("Closest approach is now projected " + fmtMin((from.cpaAtMs - now.cpaAtMs) / 1000) + " earlier.");
  }
  if (from.tcpaS != null && now.tcpaS != null && from.tcpaS > config.escalationTcpaS && now.tcpaS <= config.escalationTcpaS) {
    out.push("Closest approach is now projected in " + fmtMin(now.tcpaS) + ".");
  }
  if (from.windMps != null && now.windMps != null && now.windMps - from.windMps >= config.escalationWindMps) {
    out.push("True wind rose further to " + Math.round(now.windMps / KN) + " knots, was " + Math.round(from.windMps / KN) + " knots.");
  }
  return out;
}

function optionProblem(option: AdvisoryOption): string {
  if (option.outcome === "conflicted") {
    const c = option.conflicts[0];
    return option.label + " now conflicts with " + c.label + ": projected CPA " + fmtNm(c.cpaM) + " NM in " + fmtMin(c.tcpaS) + ".";
  }
  if (option.outcome === "sailing-check") {
    const near = option.sailingFlags.includes("near-gybe") && option.sailingFlags.length === 1;
    return option.label + (near ? " now projects near a possible gybe" : " now needs a sailing check: " + flagText(option.sailingFlags)) + " (true wind angle " + fmtDeg(option.projectedTwaRad) + ").";
  }
  return option.label + " no longer keeps the primary contact outside the review distance: projected CPA " + fmtNm(option.primaryCpaM) + " NM.";
}

function unavailableReason(reason: string): WithdrawalReason {
  if (reason.endsWith("-stale") || reason.startsWith("contact-stale")) return "input-stale";
  if (reason.endsWith("-invalid") || reason.startsWith("contact-invalid")) return "input-invalid";
  if (reason.endsWith("-missing") || reason.endsWith("-dropped") || reason.startsWith("contact-missing")) return "input-missing";
  return "constraints-unverified";
}

function closeReasonFor(previous: AdvisoryRecord, observation: Observation): { reason: WithdrawalReason; detail: string } {
  const keys = previous.primary ? ["contact-closing:" + previous.primary.id] : previous.concerns.map((concern) => concern.key);
  for (const key of keys) {
    const event = observation.events.find((item) => item.type === "concern-closed" && item.key === key);
    if (event && event.type === "concern-closed") {
      return { reason: event.reason, detail: "Concern " + key + " closed: " + event.reason + "." };
    }
  }
  if (previous.primary) {
    const view = observation.contacts.find((item) => item.id === previous.primary!.id);
    if (!view) return { reason: "contact-dropped", detail: "Contact " + previous.primary.label + " dropped." };
    if (view.quality !== "valid") {
      const reason: WithdrawalReason = view.quality === "stale" ? "input-stale" : view.quality === "invalid" ? "input-invalid" : "input-missing";
      return { reason, detail: "Contact " + view.label + " is " + view.quality + "." };
    }
    return { reason: "cleared", detail: "Contact " + view.label + " is past its closest point, or no longer closing and outside the AIS warning limits." };
  }
  return { reason: "cleared", detail: "No developing concern remains open." };
}

function withdrawalFor(
  previous: AdvisoryRecord,
  draft: Draft | null,
  observation: Observation,
): { reason: WithdrawalReason; detail: string } | null {
  if (!draft) return closeReasonFor(previous, observation);
  const before = previous.primary?.id ?? null;
  const after = draft.primary?.id ?? null;
  if (before !== after) {
    if (before != null && after == null) return closeReasonFor(previous, observation);
    if (before == null) return { reason: "superseded", detail: "A closing contact now needs a traffic advisory." };
    return { reason: "primary-changed", detail: "Contact " + draft.primary!.label + " now has the earliest closest approach." };
  }
  if (previous.status === "options" && draft.status === "suppressed") {
    const reason = draft.suppressedReasons[0];
    return { reason: unavailableReason(reason), detail: "Options withheld: " + draft.suppressedReasons.join(", ") + "." };
  }
  if (previous.status === "options" && draft.status === "options" && previous.leadingOptionId) {
    const option = draft.options.find((item) => item.id === previous.leadingOptionId);
    if (option && option.outcome !== "clear") {
      return { reason: option.outcome === "conflicted" ? "option-conflicted" : "option-invalid", detail: optionProblem(option) };
    }
  }
  return null;
}

const OUTCOME_CHANGE: Record<OptionOutcome, string> = {
  clear: "no conflict with tracked AIS contacts",
  insufficient: "still inside the review distance",
  conflicted: "conflict",
  "sailing-check": "needs a sailing check",
};

function describeChanges(previous: AdvisoryRecord, draft: Draft): string[] {
  const changes: string[] = [];
  const beforeKeys = new Set(previous.concerns.map((concern) => concern.key));
  const afterKeys = new Set(draft.concerns.map((concern) => concern.key));
  for (const key of afterKeys) if (!beforeKeys.has(key)) changes.push("Concern opened: " + key + ".");
  for (const key of beforeKeys) if (!afterKeys.has(key)) changes.push("Concern closed: " + key + ".");
  if (previous.status !== draft.status) changes.push("Status " + previous.status + " → " + draft.status + ".");
  if (previous.leadingOptionId !== draft.leadingOptionId) {
    changes.push("Option listed first: " + (previous.leadingOptionId ?? "none") + " → " + (draft.leadingOptionId ?? "none") + ".");
  }
  for (const option of draft.options) {
    const old = previous.options.find((item) => item.id === option.id);
    if (old && old.outcome !== option.outcome) changes.push(option.label + ": " + OUTCOME_CHANGE[old.outcome] + " → " + OUTCOME_CHANGE[option.outcome] + ".");
  }
  if (JSON.stringify(previous.provenance.sailState) !== JSON.stringify(draft.provenance.sailState)) {
    changes.push("Sail state: " + describeSailState(previous.provenance.sailState) + " → " + describeSailState(draft.provenance.sailState) + ".");
  }
  if (JSON.stringify(previous.suppressedReasons) !== JSON.stringify(draft.suppressedReasons)) {
    changes.push("Withheld because: " + (draft.suppressedReasons.join(", ") || "nothing") + ".");
  }
  return changes;
}

/**
 * Advance the advisor by one phase 2 observation and its evidence instant. Pure: the
 * input state is not mutated. Throws when time goes backwards or the observation does
 * not belong to this watch and instant.
 */
export function advise(
  state: AdvisoryState,
  observation: Observation,
  instant: EvidenceInstant,
  context: AdvisoryContext = {},
): { state: AdvisoryState; output: AdvisoryOutput } {
  if (!Number.isFinite(observation.nowMs) || observation.nowMs !== instant.nowMs) {
    throw new Error("Watchkeeper advisory needs an observation and instant at the same finite time");
  }
  if (observation.origin !== state.origin || observation.id !== state.id) {
    throw new Error("Watchkeeper advisory observation belongs to another watch or origin");
  }
  if (state.lastNowMs != null && observation.nowMs < state.lastNowMs) throw new Error("Watchkeeper advisory must not go back in time");
  const s: AdvisoryState = structuredClone(state);
  const nowMs = observation.nowMs;
  const constraints = normalizeConstraints(context.constraints);
  const sailState = normalizeSailState(context.sailState);
  const draft = assess(observation, instant, constraints, sailState, s.config);
  const events: AdvisoryEvent[] = [];
  const withdrawn: AdvisoryRecord[] = [];
  const previous = s.current;

  if (previous) {
    const withdrawal = withdrawalFor(previous, draft, observation);
    if (withdrawal) {
      const record: AdvisoryRecord = {
        ...previous,
        lifecycle: "withdrawn",
        updatedAtMs: nowMs,
        withdrawnAtMs: nowMs,
        withdrawalReason: withdrawal.reason,
        withdrawalDetail: withdrawal.detail,
        options: [],
        leadingOptionId: null,
        suppressedReasons:
          previous.kind === "traffic" ? suppressionReasons(observation, previous.primary?.id ?? null, constraints, s.config) : [],
      };
      withdrawn.push(record);
      events.push({ atMs: nowMs, type: "advisory-withdrawn", advisoryId: record.id, reason: withdrawal.reason, detail: withdrawal.detail });
      s.current = null;
    }
  }

  if (draft) {
    const current = s.current;
    if (current) {
      const now = escalationBaseline(draft, nowMs);
      const worse = escalations(current.revisedFrom, now, s.config);
      const changed = worse.length > 0 || signature(current) !== signature(draft);
      const fresh = changed ? [...worse, ...describeChanges(current, draft)] : [];
      // Changes accumulate for the life of an advisory, so the reason for an earlier withdrawal stays visible.
      const changes = changed ? [...current.changes, ...fresh].slice(-12) : current.changes;
      s.current = {
        ...current,
        ...draft,
        lifecycle: changed ? "updated" : current.lifecycle,
        updatedAtMs: changed ? nowMs : current.updatedAtMs,
        revision: changed ? current.revision + 1 : current.revision,
        revisedFrom: changed ? now : current.revisedFrom,
        changes,
      };
      if (changed) {
        events.push({ atMs: nowMs, type: "advisory-updated", advisoryId: current.id, status: draft.status, changes: fresh });
        if (draft.status === "suppressed" && JSON.stringify(current.suppressedReasons) !== JSON.stringify(draft.suppressedReasons)) {
          events.push({ atMs: nowMs, type: "advisory-suppressed", advisoryId: current.id, reasons: [...draft.suppressedReasons] });
        }
      }
    } else {
      s.seq += 1;
      const supersedes = withdrawn[0]?.id ?? null;
      const record: AdvisoryRecord = {
        ...draft,
        id: s.id + "#" + s.seq,
        seq: s.seq,
        revision: 0,
        revisedFrom: escalationBaseline(draft, nowMs),
        lifecycle: "opened",
        openedAtMs: nowMs,
        updatedAtMs: nowMs,
        withdrawnAtMs: null,
        withdrawalReason: null,
        withdrawalDetail: null,
        supersedes,
        changes: withdrawn[0] ? ["Earlier advisory " + withdrawn[0].id + " withdrawn: " + withdrawn[0].withdrawalDetail] : [],
      };
      s.current = record;
      events.push({ atMs: nowMs, type: "advisory-opened", advisoryId: record.id, kind: record.kind, status: record.status, supersedes });
      if (record.status === "suppressed") {
        events.push({ atMs: nowMs, type: "advisory-suppressed", advisoryId: record.id, reasons: [...record.suppressedReasons] });
      }
    }
  }

  s.history = [...s.history, ...withdrawn].slice(-s.config.historyLimit);
  s.events = [...s.events, ...events].slice(-s.config.historyLimit);
  s.lastNowMs = nowMs;
  return {
    state: s,
    output: {
      origin: s.origin,
      id: s.id,
      nowMs,
      current: s.current ? structuredClone(s.current) : null,
      withdrawn: structuredClone(withdrawn),
      events,
    },
  };
}

export type GuardedAdvice =
  | { ok: true; state: AdvisoryState; output: AdvisoryOutput }
  | { ok: false; state: AdvisoryState; failure: { atMs: number | null; message: string } };

/**
 * Run one advisory step without letting a failure escape. On failure the previous state
 * is returned unchanged and the failure is reported. Nothing else depends on this step:
 * the observer, the AIS display and the independent alarm engine keep running.
 */
export function adviseGuarded(
  state: AdvisoryState,
  observation: Observation,
  instant: EvidenceInstant,
  context: AdvisoryContext = {},
): GuardedAdvice {
  try {
    return { ok: true, ...advise(state, observation, instant, context) };
  } catch (error) {
    return {
      ok: false,
      state,
      failure: {
        atMs: Number.isFinite(observation?.nowMs) ? observation.nowMs : null,
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

/** Replay a whole fixture through the observer and the advisor. Same fixture, same advisories. */
export function runAdvisory(
  fixture: { schema: 1; origin: Origin; id: string; instants: EvidenceInstant[] },
  options: {
    observerConfig?: Partial<ObserverConfig>;
    advisoryConfig?: Partial<AdvisoryConfig>;
    constraints?: AdvisoryConstraints | ((nowMs: number) => AdvisoryConstraints);
    sailState?: Partial<SailState> | ((nowMs: number) => Partial<SailState>);
  } = {},
): AdvisoryOutput[] {
  if (fixture.schema !== 1) throw new Error("Watchkeeper fixture needs schema 1 and origin simulated or observed");
  let observer = createObserver({ origin: fixture.origin, id: fixture.id, config: options.observerConfig });
  let advisor = createAdvisor({ origin: fixture.origin, id: fixture.id, config: options.advisoryConfig });
  const out: AdvisoryOutput[] = [];
  for (const instant of fixture.instants) {
    const observed = observe(observer, instant);
    observer = observed.state;
    const constraints = typeof options.constraints === "function" ? options.constraints(instant.nowMs) : options.constraints;
    const sailState = typeof options.sailState === "function" ? options.sailState(instant.nowMs) : options.sailState;
    const advised = advise(advisor, observed.observation, instant, { constraints, sailState });
    advisor = advised.state;
    out.push(advised.output);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Narration seam.
//
// A narrator turns an existing AdvisoryRecord into words. It receives a frozen copy and
// its output is plain text, so it cannot change geometry, conflicts, suppression,
// withdrawal or anything the reducer above decided. The built-in template narrator is
// the default and the fallback. A future local language model (for example on a
// Jetson) may implement AdvisoryNarrator; if it throws, is slow to be wired, or returns
// anything malformed, narrateAdvisory falls back to the template.
// ---------------------------------------------------------------------------

export type AdvisoryNarration = {
  advisoryId: string;
  narrator: string;
  fallback: boolean;
  headline: string;
  lines: string[];
};

export type AdvisoryNarrator = {
  name: string;
  narrate: (advisory: Readonly<AdvisoryRecord>) => { headline: string; lines: string[] };
};

const SOURCE_LABEL: Record<SourceId, string> = {
  "own-fix": "Own position",
  "own-motion": "Own course and speed",
  heading: "Heading",
  wind: "Wind",
  ais: "AIS",
};

const SIDE_TEXT: Record<Side, string> = { ahead: "ahead", starboard: "to starboard", port: "to port", astern: "astern" };

function outcomeText(option: AdvisoryOption): string {
  const primary = "primary CPA " + fmtNm(option.primaryCpaM) + " NM";
  if (option.outcome === "conflicted") {
    const c = option.conflicts[0];
    return "conflicts with " + c.label + " (projected CPA " + fmtNm(c.cpaM) + " NM in " + fmtMin(c.tcpaS) + "); " + primary + ".";
  }
  if (option.outcome === "sailing-check") {
    return "sailing check: " + flagText(option.sailingFlags) + " (true wind angle " + fmtDeg(option.projectedTwaRad) + "); " + primary + ".";
  }
  if (option.outcome === "insufficient") return "still passes the primary contact inside the review distance; " + primary + ".";
  return "keeps every tracked AIS contact outside the review distance; " + primary + ".";
}

/** Deterministic default narrator. Phrasing follows the specification's worked example. */
export const templateNarrator: AdvisoryNarrator = {
  name: "template",
  narrate(advisory) {
    const origin = advisory.provenance.origin === "simulated" ? "Simulated playback" : "Observed";
    const level = advisory.kind === "traffic" ? "Attention required" : "Developing conditions";
    const headline =
      advisory.lifecycle === "withdrawn"
        ? origin + " · Withdrawn"
        : origin + " · " + level + " · Skipper review";
    const lines: string[] = [];
    if (advisory.primary && advisory.primary.cpaM != null) {
      const side = advisory.primary.side ? " " + SIDE_TEXT[advisory.primary.side] : "";
      lines.push(
        "AIS contact " + advisory.primary.label + side + " has a projected closest approach of " + fmtNm(advisory.primary.cpaM) +
          " NM in " + fmtMin(advisory.primary.tcpaS) + " if both tracks hold.",
      );
    }
    for (const concern of advisory.concerns) {
      const e = concern.evidence;
      if (concern.kind === "wind-rising") lines.push("Wind has risen from" + " " + Math.round(e.from / KN) + " to " + Math.round(e.to / KN) + " knots.");
      if (concern.kind === "wind-shift") lines.push("Wind has shifted " + fmtDeg(angleDiff(e.to, e.from)) + ".");
      if (concern.kind === "contact-course-change") lines.push("Contact " + concern.subject + " has altered course by " + fmtDeg(angleDiff(e.to, e.from)) + ".");
      if (concern.kind === "contact-closing" && concern.subject !== advisory.primary?.id) {
        lines.push("Contact " + concern.subject + " is also closing.");
      }
    }
    if (advisory.pointOfSail) lines.push("Point of sail: " + describePointOfSail(advisory.pointOfSail) + ".");
    const sail = advisory.provenance.sailState;
    if (sail.mode === "unknown") {
      if (advisory.kind === "traffic") lines.push("Sail state not declared: sailing checks assume the boat is under sail.");
    } else if (sail.mode === "motoring") {
      lines.push("Sail state (skipper-declared): motoring. Sailing checks are not applied.");
    } else {
      lines.push("Sail state (" + (sail.source === "estimated" ? "estimated" : "skipper-declared") + "): " + describeSailState(sail) + ".");
    }
    lines.push("Radar tracks are unavailable.");
    for (const source of advisory.provenance.sources) {
      if (source.quality !== "valid") lines.push(SOURCE_LABEL[source.source] + " is " + source.quality + ".");
    }
    for (const change of advisory.changes) lines.push("What changed — " + change);
    if (advisory.lifecycle === "withdrawn") {
      lines.push("This advisory has been withdrawn: " + (advisory.withdrawalDetail ?? "") + " Its options no longer apply.");
    } else if (advisory.status === "suppressed") {
      lines.push("Options withheld until confirmed: " + advisory.suppressedReasons.map((r) => r.replace(/-/g, " ")).join(", ") + ".");
    } else if (advisory.status === "options") {
      for (const option of advisory.options) {
        if (option.kind !== "hold") lines.push("Option for review — " + option.label + ": " + outcomeText(option));
      }
      const leading = advisory.options.find((option) => option.id === advisory.leadingOptionId);
      lines.push(leading ? "Listed first for review: " + leading.label + "." : "No evaluated option keeps every tracked AIS contact outside the review distance.");
    }
    lines.push(
      "Skipper review — Check the contact and surrounding traffic on independent instruments and by lookout. Confirm the sail configuration. No course change has been sent.",
    );
    return { headline, lines };
  },
};

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const MAX_LINES = 40;
const MAX_LINE_CHARS = 600;

/**
 * Narrate a record through a narrator, defaulting to the template. The narrator sees a
 * frozen copy; malformed output or a thrown error falls back to the template narration.
 */
export function narrateAdvisory(advisory: AdvisoryRecord, narrator: AdvisoryNarrator = templateNarrator): AdvisoryNarration {
  const template = () => {
    const out = templateNarrator.narrate(deepFreeze(structuredClone(advisory)));
    return { headline: out.headline, lines: [...out.lines] };
  };
  if (narrator === templateNarrator) return { advisoryId: advisory.id, narrator: "template", fallback: false, ...template() };
  try {
    const out = narrator.narrate(deepFreeze(structuredClone(advisory)));
    const ok =
      out != null &&
      typeof out.headline === "string" &&
      out.headline.length > 0 &&
      out.headline.length <= MAX_LINE_CHARS &&
      Array.isArray(out.lines) &&
      out.lines.length <= MAX_LINES &&
      out.lines.every((line) => typeof line === "string" && line.length <= MAX_LINE_CHARS);
    if (ok) return { advisoryId: advisory.id, narrator: narrator.name, fallback: false, headline: out.headline, lines: [...out.lines] };
  } catch {
    // Fall through to the template.
  }
  return { advisoryId: advisory.id, narrator: "template", fallback: true, ...template() };
}

/** Plain-text summary from the deterministic template narrator. */
export function renderAdvisorySummary(advisory: AdvisoryRecord): string {
  const narration = narrateAdvisory(advisory);
  return [narration.headline, ...narration.lines].join("\n");
}
