/**
 * Watchkeeper phase 2: electronic observer.
 *
 * A pure, deterministic reducer over phase 1 evidence instants. It tracks contacts,
 * own motion and wind across instants, labels every source with the data quality
 * contract, and records developing concerns with hysteresis and a cooldown.
 *
 * Observe only. It emits no command, no notice text and no alarm. It does not change
 * alarm limits, and services/alarm-engine does not depend on it.
 */
import type { Approach } from "./ais";
import { replay, type ContactObservation, type EvidenceInstant, type Gap, type Origin } from "./watchkeeper-evidence";

/** The shared data-quality states (packages/data-quality). */
export type { Quality } from "@sailboat/data-quality";
import { STREAM_STALE_MS, type Quality } from "@sailboat/data-quality";

export const SOURCE_IDS = ["own-fix", "own-motion", "heading", "wind", "ais"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];
export type SourceStatus = { source: SourceId; quality: Quality; sinceMs: number };

export type ConcernKind = "contact-closing" | "contact-course-change" | "wind-rising" | "wind-shift";

export type CloseReason =
  | "cleared"
  | "input-stale"
  | "input-missing"
  | "input-invalid"
  | "not-assessable"
  | "contact-dropped";

export type ConcernEvidence = {
  origin: Origin;
  unit: "m" | "rad" | "mps";
  fromMs: number;
  toMs: number;
  from: number;
  to: number;
  samples: number;
};

export type ObserverEvent =
  | { atMs: number; type: "concern-opened"; key: string; kind: ConcernKind; subject: string; evidence: ConcernEvidence }
  | {
      atMs: number;
      type: "concern-closed";
      key: string;
      kind: ConcernKind;
      subject: string;
      reason: CloseReason;
      openedAtMs: number;
    }
  | { atMs: number; type: "source-changed"; source: SourceId; from: Quality; to: Quality };

export type OpenConcern = { key: string; kind: ConcernKind; subject: string; openedAtMs: number; evidence: ConcernEvidence };

export type Withheld = { kind: ConcernKind; subject: string; reason: string };

export type ContactView = {
  id: string;
  label: string;
  quality: Quality;
  rangeM: number | null;
  bearingRad: number | null;
  cpaM: number | null;
  tcpaS: number | null;
  sogMps: number | null;
  cogRad: number | null;
  approach: Approach;
};

export type Observation = {
  origin: Origin;
  id: string;
  nowMs: number;
  sources: SourceStatus[];
  degraded: boolean;
  contacts: ContactView[];
  gaps: Gap[];
  withheld: Withheld[];
  open: OpenConcern[];
  events: ObserverEvent[];
};

export type ObserverConfig = {
  trendWindowMs: number;
  enterSamples: number;
  exitSamples: number;
  cooldownMs: number;
  cpaClosingM: number;
  contactCourseChangeRad: number;
  minSogForCourseMps: number;
  windRiseMps: number;
  windShiftRad: number;
  windMaxAgeMs: number;
  futureToleranceMs: number;
  historyLimit: number;
};

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

/** Observer sensitivities. These are not alarm limits and do not change the alarm engine. */
export const DEFAULT_OBSERVER_CONFIG: ObserverConfig = {
  trendWindowMs: 5 * 60_000,
  enterSamples: 2,
  exitSamples: 2,
  cooldownMs: 2 * 60_000,
  cpaClosingM: 0.1 * 1852,
  contactCourseChangeRad: 15 * DEG,
  minSogForCourseMps: 1 * KN,
  windRiseMps: 5 * KN,
  windShiftRad: 15 * DEG,
  windMaxAgeMs: STREAM_STALE_MS,
  futureToleranceMs: 1_000,
  historyLimit: 500,
};

type Sample = { atMs: number; value: number };

export type ConcernState = {
  kind: ConcernKind;
  subject: string;
  open: boolean;
  holdCount: number;
  clearCount: number;
  openedAtMs: number | null;
  lastClosedAtMs: number | null;
  evidence: ConcernEvidence | null;
  series: Sample[];
};

export type ObserverState = {
  schema: 1;
  origin: Origin;
  id: string;
  config: ObserverConfig;
  lastNowMs: number | null;
  lastInstant: EvidenceInstant | null;
  sources: SourceStatus[] | null;
  concerns: Record<string, ConcernState>;
  events: ObserverEvent[];
};

const ORIGINS = new Set<Origin>(["simulated", "observed"]);

export function createObserver(input: { origin: Origin; id: string; config?: Partial<ObserverConfig> }): ObserverState {
  if (!ORIGINS.has(input.origin)) throw new Error("Watchkeeper observer needs origin simulated or observed");
  const config = { ...DEFAULT_OBSERVER_CONFIG, ...input.config };
  for (const [key, value] of Object.entries(config)) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`Watchkeeper observer config ${key} must be a finite, non-negative number`);
    }
  }
  if (!Number.isInteger(config.enterSamples) || config.enterSamples < 1) throw new Error("enterSamples must be an integer of at least 1");
  if (!Number.isInteger(config.exitSamples) || config.exitSamples < 1) throw new Error("exitSamples must be an integer of at least 1");
  return {
    schema: 1,
    origin: input.origin,
    id: input.id,
    config,
    lastNowMs: null,
    lastInstant: null,
    sources: null,
    concerns: {},
    events: [],
  };
}

/** Input to one hysteresis step. Unavailable input closes an open concern at once. */
export type ConcernInput =
  | { available: true; holds: boolean; evidence: ConcernEvidence | null }
  | { available: false; reason: CloseReason };

/**
 * One deterministic hysteresis step. A concern opens after enterSamples consecutive
 * holding instants, and only when its cooldown since the last close has passed. It
 * closes after exitSamples consecutive non-holding instants, or at once when input
 * becomes unavailable. While open it updates evidence silently, so it never repeats.
 */
export function advanceConcern(
  concern: ConcernState,
  input: ConcernInput,
  nowMs: number,
  config: Pick<ObserverConfig, "enterSamples" | "exitSamples" | "cooldownMs">,
  key: string,
): { concern: ConcernState; event: ObserverEvent | null } {
  const next: ConcernState = { ...concern, series: [...concern.series] };
  const close = (reason: CloseReason): ObserverEvent => {
    const event: ObserverEvent = {
      atMs: nowMs,
      type: "concern-closed",
      key,
      kind: next.kind,
      subject: next.subject,
      reason,
      openedAtMs: next.openedAtMs as number,
    };
    next.open = false;
    next.openedAtMs = null;
    next.evidence = null;
    next.clearCount = 0;
    next.lastClosedAtMs = nowMs;
    return event;
  };
  if (!input.available) {
    next.holdCount = 0;
    next.clearCount = 0;
    return { concern: next, event: next.open ? close(input.reason) : null };
  }
  if (input.holds) {
    next.holdCount += 1;
    next.clearCount = 0;
    if (next.open) {
      next.evidence = input.evidence;
      return { concern: next, event: null };
    }
    const cooled = next.lastClosedAtMs == null || nowMs - next.lastClosedAtMs >= config.cooldownMs;
    if (next.holdCount >= config.enterSamples && cooled && input.evidence) {
      next.open = true;
      next.openedAtMs = nowMs;
      next.evidence = input.evidence;
      return {
        concern: next,
        event: { atMs: nowMs, type: "concern-opened", key, kind: next.kind, subject: next.subject, evidence: input.evidence },
      };
    }
    return { concern: next, event: null };
  }
  next.holdCount = 0;
  if (!next.open) return { concern: next, event: null };
  next.clearCount += 1;
  return { concern: next, event: next.clearCount >= config.exitSamples ? close("cleared") : null };
}

export function emptyConcern(kind: ConcernKind, subject: string): ConcernState {
  return { kind, subject, open: false, holdCount: 0, clearCount: 0, openedAtMs: null, lastClosedAtMs: null, evidence: null, series: [] };
}

/** Signed difference a - b wrapped to (-pi, pi]. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (2 * Math.PI);
  if (d <= -Math.PI) d += 2 * Math.PI;
  if (d > Math.PI) d -= 2 * Math.PI;
  return d;
}

function normalizeAngle(a: number): number {
  const r = a % (2 * Math.PI);
  return r < 0 ? r + 2 * Math.PI : r;
}

const finite = (v: number | null): v is number => typeof v === "number" && Number.isFinite(v);
const badNumber = (v: number | null) => v != null && !Number.isFinite(v);

function ownFixQuality(instant: EvidenceInstant, config: ObserverConfig): Quality {
  const { own, nowMs } = instant;
  if (own.latitude == null || own.longitude == null || own.observedAtMs == null) return "missing";
  if (
    !finite(own.latitude) ||
    !finite(own.longitude) ||
    !finite(own.observedAtMs) ||
    Math.abs(own.latitude) > 90 ||
    Math.abs(own.longitude) > 180 ||
    own.observedAtMs - nowMs > config.futureToleranceMs
  ) {
    return "invalid";
  }
  if (nowMs - own.observedAtMs > instant.ownFixMaxAgeMs) return "stale";
  return "valid";
}

function ownMotionQuality(instant: EvidenceInstant, fix: Quality): Quality {
  const { cogRad, sogMps } = instant.own;
  if (cogRad == null || sogMps == null) return "missing";
  if (!finite(cogRad) || !finite(sogMps) || sogMps < 0) return "invalid";
  return fix;
}

function headingQuality(instant: EvidenceInstant, config: ObserverConfig): Quality {
  const { headingRad, observedAtMs } = instant.own;
  if (headingRad == null || observedAtMs == null) return "missing";
  if (!finite(headingRad) || !finite(observedAtMs) || observedAtMs - instant.nowMs > config.futureToleranceMs) return "invalid";
  if (instant.nowMs - observedAtMs > instant.ownFixMaxAgeMs) return "stale";
  return "valid";
}

function windQuality(instant: EvidenceInstant, config: ObserverConfig): Quality {
  const wind = instant.wind;
  if (wind == null || wind.speedTrueMps == null || wind.angleTrueWaterRad == null || wind.observedAtMs == null) return "missing";
  if (
    !finite(wind.speedTrueMps) ||
    !finite(wind.angleTrueWaterRad) ||
    !finite(wind.observedAtMs) ||
    wind.speedTrueMps < 0 ||
    wind.observedAtMs - instant.nowMs > config.futureToleranceMs
  ) {
    return "invalid";
  }
  if (instant.nowMs - wind.observedAtMs > config.windMaxAgeMs) return "stale";
  return "valid";
}

/** Contact quality, or "dropped" when evaluateAis would omit it. Stale wins over value checks, as in phase 1 gaps. */
function contactQuality(contact: ContactObservation, instant: EvidenceInstant, config: ObserverConfig): Quality | "dropped" {
  if (!finite(contact.observedAtMs) || contact.observedAtMs - instant.nowMs > config.futureToleranceMs) return "invalid";
  const ageS = (instant.nowMs - contact.observedAtMs) / 1000;
  if (ageS >= instant.aisLimits.dropAfterS) return "dropped";
  if (ageS >= instant.aisLimits.staleAfterS) return "stale";
  if (
    badNumber(contact.latitude) ||
    badNumber(contact.longitude) ||
    badNumber(contact.cogRad) ||
    badNumber(contact.sogMps) ||
    (finite(contact.latitude) && Math.abs(contact.latitude) > 90) ||
    (finite(contact.longitude) && Math.abs(contact.longitude) > 180) ||
    (finite(contact.sogMps) && contact.sogMps < 0)
  ) {
    return "invalid";
  }
  if (contact.latitude == null || contact.longitude == null || contact.cogRad == null || contact.sogMps == null) return "missing";
  return "valid";
}

function aisQuality(qualities: (Quality | "dropped")[]): Quality {
  // Silence is never clear water: no recent report means the AIS source is missing.
  if (qualities.some((q) => q !== "dropped" && q !== "stale")) return "valid";
  if (qualities.some((q) => q === "stale")) return "stale";
  return "missing";
}

const unavailable = (quality: Quality): CloseReason =>
  quality === "stale" ? "input-stale" : quality === "invalid" ? "input-invalid" : "input-missing";

function extreme(series: Sample[], score: (s: Sample, last: Sample) => number): { from: Sample; to: Sample; score: number } {
  const last = series[series.length - 1];
  let from = series[0];
  let best = score(from, last);
  for (const sample of series) {
    const value = score(sample, last);
    if (value > best) {
      from = sample;
      best = value;
    }
  }
  return { from, to: last, score: best };
}

/**
 * Advance the observer by one evidence instant. Pure: the input state is not mutated.
 * Throws when time goes backwards, so a replay cannot silently reorder evidence.
 */
export function observe(state: ObserverState, instant: EvidenceInstant): { state: ObserverState; observation: Observation } {
  if (!Number.isFinite(instant.nowMs)) throw new Error("Watchkeeper instant needs a finite nowMs");
  if (state.lastNowMs != null && instant.nowMs < state.lastNowMs) {
    throw new Error("Watchkeeper instants must not go back in time");
  }
  const s: ObserverState = structuredClone(state);
  const { config } = s;
  const { nowMs } = instant;
  const events: ObserverEvent[] = [];
  const withheld: Withheld[] = [];
  const replayed = replay({ schema: 1, origin: s.origin, id: s.id, instants: [instant] }).instants[0];

  // Sources.
  const fix = ownFixQuality(instant, config);
  const motion = ownMotionQuality(instant, fix);
  const heading = headingQuality(instant, config);
  const wind = windQuality(instant, config);
  const contactQ = instant.contacts.map((contact) => contactQuality(contact, instant, config));
  const qualities: Record<SourceId, Quality> = { "own-fix": fix, "own-motion": motion, heading, wind, ais: aisQuality(contactQ) };
  const previous = s.sources;
  s.sources = SOURCE_IDS.map((source) => {
    const before = previous?.find((item) => item.source === source);
    const quality = qualities[source];
    if (before && before.quality !== quality) {
      events.push({ atMs: nowMs, type: "source-changed", source, from: before.quality, to: quality });
      return { source, quality, sinceMs: nowMs };
    }
    return before ? { ...before } : { source, quality, sinceMs: nowMs };
  });

  const step = (kind: ConcernKind, subject: string, input: ConcernInput) => {
    const key = `${kind}:${subject}`;
    const current = s.concerns[key] ?? emptyConcern(kind, subject);
    const result = advanceConcern(current, input, nowMs, config, key);
    s.concerns[key] = result.concern;
    if (result.event) events.push(result.event);
  };
  const series = (kind: ConcernKind, subject: string, sample: Sample | null): Sample[] => {
    const key = `${kind}:${subject}`;
    const concern = (s.concerns[key] ??= emptyConcern(kind, subject));
    concern.series = sample ? [...concern.series, sample].filter((item) => item.atMs >= nowMs - config.trendWindowMs) : [];
    return concern.series;
  };
  const evidence = (unit: ConcernEvidence["unit"], from: Sample, to: Sample, count: number): ConcernEvidence => ({
    origin: s.origin,
    unit,
    fromMs: from.atMs,
    toMs: to.atMs,
    from: from.value,
    to: to.value,
    samples: count,
  });

  // Contacts.
  const trackById = new Map(replayed.tracks.map((track) => [track.id, track]));
  const present = new Set<string>();
  const contacts: ContactView[] = [];
  const ownUsable = fix === "valid" && motion === "valid";
  instant.contacts.forEach((contact, index) => {
    const quality = contactQ[index];
    if (quality === "dropped") return;
    present.add(contact.id);
    const track = trackById.get(contact.id);
    const trusted = quality !== "invalid" && fix !== "invalid" && track != null;
    contacts.push({
      id: contact.id,
      label: track?.label ?? contact.id,
      quality,
      rangeM: trusted ? track.rangeM : null,
      bearingRad: trusted ? track.bearingRad : null,
      cpaM: trusted ? track.cpaM : null,
      tcpaS: trusted ? track.tcpaS : null,
      sogMps: quality === "invalid" ? null : contact.sogMps,
      cogRad: quality === "invalid" ? null : contact.cogRad,
      approach: trusted ? track.approach : "none",
    });

    // Closing trend: needs own fix and motion, and a valid contact with a CPA estimate.
    if (!ownUsable) {
      series("contact-closing", contact.id, null);
      const q = fix !== "valid" ? fix : motion;
      step("contact-closing", contact.id, { available: false, reason: unavailable(q) });
      withheld.push({ kind: "contact-closing", subject: contact.id, reason: `own-${fix !== "valid" ? "fix" : "motion"}-${q}` });
    } else if (quality !== "valid" || track?.cpaM == null) {
      series("contact-closing", contact.id, null);
      step("contact-closing", contact.id, { available: false, reason: unavailable(quality === "valid" ? "missing" : quality) });
      withheld.push({ kind: "contact-closing", subject: contact.id, reason: `contact-${quality === "valid" ? "missing" : quality}` });
    } else {
      const list = series("contact-closing", contact.id, { atMs: nowMs, value: track.cpaM });
      const trend = extreme(list, (sample, last) => sample.value - last.value);
      const tightening = trend.score >= config.cpaClosingM;
      // Tightening opens the concern. A steady closest approach does not end it: once open, it lasts while the
      // contact is still approaching inside the skipper's AIS warning limits.
      const stillClose = s.concerns["contact-closing:" + contact.id].open && track.approach !== "none";
      const holds = list.length >= 2 && track.converging && (tightening || stillClose);
      step("contact-closing", contact.id, { available: true, holds, evidence: evidence("m", trend.from, trend.to, list.length) });
    }

    // Course change: needs a valid contact moving fast enough for COG to mean something.
    if (quality !== "valid") {
      series("contact-course-change", contact.id, null);
      step("contact-course-change", contact.id, { available: false, reason: unavailable(quality) });
      withheld.push({ kind: "contact-course-change", subject: contact.id, reason: `contact-${quality}` });
    } else if ((contact.sogMps as number) < config.minSogForCourseMps) {
      series("contact-course-change", contact.id, null);
      step("contact-course-change", contact.id, { available: false, reason: "not-assessable" });
      withheld.push({ kind: "contact-course-change", subject: contact.id, reason: "contact-too-slow" });
    } else {
      const list = series("contact-course-change", contact.id, { atMs: nowMs, value: contact.cogRad as number });
      const trend = extreme(list, (sample, last) => Math.abs(angleDiff(last.value, sample.value)));
      const holds = list.length >= 2 && trend.score >= config.contactCourseChangeRad;
      step("contact-course-change", contact.id, { available: true, holds, evidence: evidence("rad", trend.from, trend.to, list.length) });
    }
  });

  // Contacts that were dropped or disappeared: close their concerns and forget their series.
  for (const [key, concern] of Object.entries(s.concerns)) {
    if ((concern.kind === "contact-closing" || concern.kind === "contact-course-change") && !present.has(concern.subject)) {
      concern.series = [];
      step(concern.kind, concern.subject, { available: false, reason: "contact-dropped" });
      if (!s.concerns[key].open && s.concerns[key].lastClosedAtMs == null) delete s.concerns[key];
    }
  }

  // Wind.
  if (wind !== "valid") {
    series("wind-rising", "wind", null);
    step("wind-rising", "wind", { available: false, reason: unavailable(wind) });
    withheld.push({ kind: "wind-rising", subject: "wind", reason: `wind-${wind}` });
  } else {
    const list = series("wind-rising", "wind", { atMs: nowMs, value: instant.wind!.speedTrueMps as number });
    const trend = extreme(list, (sample, last) => last.value - sample.value);
    const holds = list.length >= 2 && trend.score >= config.windRiseMps;
    step("wind-rising", "wind", { available: true, holds, evidence: evidence("mps", trend.from, trend.to, list.length) });
  }
  // Wind direction is heading plus boat-relative true wind angle, so it needs both.
  if (wind !== "valid" || heading !== "valid") {
    const q = wind !== "valid" ? wind : heading;
    series("wind-shift", "wind", null);
    step("wind-shift", "wind", { available: false, reason: unavailable(q) });
    withheld.push({ kind: "wind-shift", subject: "wind", reason: wind !== "valid" ? `wind-${wind}` : `heading-${heading}` });
  } else {
    const direction = normalizeAngle((instant.own.headingRad as number) + (instant.wind!.angleTrueWaterRad as number));
    const list = series("wind-shift", "wind", { atMs: nowMs, value: direction });
    const trend = extreme(list, (sample, last) => Math.abs(angleDiff(last.value, sample.value)));
    const holds = list.length >= 2 && trend.score >= config.windShiftRad;
    step("wind-shift", "wind", { available: true, holds, evidence: evidence("rad", trend.from, trend.to, list.length) });
  }

  // Forget idle concerns whose cooldown has passed.
  for (const [key, concern] of Object.entries(s.concerns)) {
    const cooled = concern.lastClosedAtMs == null || nowMs - concern.lastClosedAtMs >= config.cooldownMs;
    if (!concern.open && concern.holdCount === 0 && concern.series.length === 0 && cooled) delete s.concerns[key];
  }

  s.events = [...s.events, ...events].slice(-config.historyLimit);
  s.lastNowMs = nowMs;
  s.lastInstant = structuredClone(instant);

  const open: OpenConcern[] = Object.entries(s.concerns)
    .filter(([, concern]) => concern.open)
    .map(([key, concern]) => ({
      key,
      kind: concern.kind,
      subject: concern.subject,
      openedAtMs: concern.openedAtMs as number,
      evidence: concern.evidence as ConcernEvidence,
    }))
    .sort((a, b) => a.openedAtMs - b.openedAtMs || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  return {
    state: s,
    observation: {
      origin: s.origin,
      id: s.id,
      nowMs,
      sources: s.sources.map((item) => ({ ...item })),
      degraded: s.sources.some((item) => item.quality !== "valid"),
      contacts,
      gaps: replayed.gaps,
      withheld,
      open,
      events,
    },
  };
}

/**
 * Re-age the last evidence at a later clock when no new instant has arrived.
 * A feed that stops therefore turns stale and then missing instead of freezing as valid.
 */
export function expire(state: ObserverState, nowMs: number): { state: ObserverState; observation: Observation } {
  if (!state.lastInstant) throw new Error("Watchkeeper observer has no evidence to expire");
  return observe(state, { ...state.lastInstant, nowMs });
}

export type GuardedStep =
  | { ok: true; state: ObserverState; observation: Observation }
  | { ok: false; state: ObserverState; failure: { atMs: number | null; message: string } };

/**
 * Run one observer step without letting a failure escape. On failure the previous
 * state is returned unchanged and the failure is reported, so a UI can show
 * "observer failed" while the independent alarm engine keeps running.
 */
export function observeGuarded(state: ObserverState, instant: EvidenceInstant): GuardedStep {
  try {
    return { ok: true, ...observe(state, instant) };
  } catch (error) {
    return {
      ok: false,
      state,
      failure: {
        atMs: Number.isFinite(instant?.nowMs) ? instant.nowMs : null,
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

/** Replay a whole fixture through the observer. Same fixture, same observations. */
export function runObserver(
  fixture: { schema: 1; origin: Origin; id: string; instants: EvidenceInstant[] },
  config?: Partial<ObserverConfig>,
): Observation[] {
  if (fixture.schema !== 1) throw new Error("Watchkeeper fixture needs schema 1 and origin simulated or observed");
  let state = createObserver({ origin: fixture.origin, id: fixture.id, config });
  const out: Observation[] = [];
  for (const instant of fixture.instants) {
    const result = observe(state, instant);
    state = result.state;
    out.push(result.observation);
  }
  return out;
}
