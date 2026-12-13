/**
 * Read-only Intelligent Watchkeeper panel (phase 2 observer).
 *
 * Builds evidence instants from the browser's live Signal K readings and AIS targets,
 * feeds them to the pure observer through observeGuarded, and renders what the
 * observer sees: source quality, developing concerns with provenance, withheld
 * assessments and recent changes.
 *
 * Observe and advise only. The panel has no buttons, inputs or links that act on the
 * boat. It never calls the alarm engine and it is styled apart from alarms.
 */
import type { AisContact, AisLimits } from "./ais";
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

export type WatchkeeperSnapshot = {
  origin: Origin | null;
  observation: Observation | null;
  instant: EvidenceInstant | null;
  failure: WatchkeeperFailure | null;
  /** Most recent first. */
  history: ObserverEvent[];
};

export type WatchkeeperBridge = {
  sample(instant: EvidenceInstant, origin: Origin): void;
  /** Re-age the last evidence when nothing new can be built, so a stopped feed turns stale. */
  tick(nowMs: number): void;
  snapshot(): WatchkeeperSnapshot;
};

export function createWatchkeeperBridge(historyShown = 12): WatchkeeperBridge {
  let state: ObserverState | null = null;
  let observation: Observation | null = null;
  let instant: EvidenceInstant | null = null;
  let failure: WatchkeeperFailure | null = null;
  const accept = (next: ObserverState, seen: Observation, evidence: EvidenceInstant) => {
    state = next;
    observation = seen;
    instant = evidence;
    failure = null;
  };
  return {
    sample(next, origin) {
      if (!state || state.origin !== origin) {
        state = createObserver({ origin, id: "live" });
        observation = null;
      }
      const result = observeGuarded(state, next);
      if (result.ok) {
        accept(result.state, result.observation, next);
        return;
      }
      failure = result.failure;
      // A clock that stepped backwards starts a fresh watch instead of stalling forever.
      if (/back in time/.test(result.failure.message)) state = null;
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
    snapshot() {
      return {
        origin: state?.origin ?? observation?.origin ?? null,
        observation,
        instant,
        failure,
        history: state ? [...state.events].reverse().slice(0, historyShown) : [],
      };
    },
  };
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
    Math.floor(nowMs / 1000),
  ]);
}

export function renderWatchkeeper(snapshot: WatchkeeperSnapshot, nowMs: number): HTMLElement {
  const root = el("section", "watchkeeper");
  root.dataset.watchkeeper = "observer";
  root.setAttribute("aria-label", "Watchkeeper observer");

  const head = el("div", "wk-head");
  head.append(el("p", "wk-eyebrow", "Intelligent Watchkeeper · Phase 2"), el("h1", undefined, "Watchkeeper"));
  const badges = el("div", "wk-badges");
  badges.append(el("span", "wk-badge wk-advisory", "Observer · Advisory only — independent of alarms"));
  if (snapshot.origin) {
    const origin = el("span", `wk-badge wk-origin`, snapshot.origin === "observed" ? "Observed data" : "Simulated data");
    origin.dataset.origin = snapshot.origin;
    badges.append(origin);
  }
  head.append(
    badges,
    el(
      "p",
      "wk-note",
      "Records what is changing. It does not steer, send routes, change alarm limits or acknowledge anything. Keep a proper lookout; local alarms run on their own.",
    ),
  );
  root.append(head);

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
