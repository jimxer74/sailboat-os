import { validatePassage, type Passage, type Plan } from "./voyage-saved-passages";

/** Playback only. Nothing here is read by a live boat, and nothing here commands one. */
export const executionKey = "sailboat-os.desktop-playback.passage-execution";
const maxChars = 2_000_000;
export const maxExecutions = 30;
const maxEvents = 200;
const invalid = "The active passage record is damaged or unsupported. Nothing was changed.";
function check(ok: unknown, reason = invalid): asserts ok {
  if (!ok) throw Error(reason);
}

export const states = ["active", "suspended", "completed", "abandoned"] as const;
export type State = typeof states[number];
export const sailStates = ["Unknown", "Sailing", "Motorsailing", "Motoring"] as const;
export type Position = { latitude: number; longitude: number; at: number };
/** What the skipper was shown when confirming. */
export type Evidence = { position: Position | null; offRouteNm: number | null; forecast: string; issues: string[]; sail: string };
export type PassageEvent = {
  at: number;
  type: "started" | "suspended" | "resumed" | "completed" | "abandoned" | "accepted" | "declined";
  from: State | null; to: State; revisionId: string; reason: string;
  evidence?: Evidence;
};
export type Concern = { kind: string; text: string; first: number; last: number; revisionId: string; cleared: number | null };
export type ForecastCheck = {
  at: number; retrieved: number | null; revisionId: string; status: "review" | "no-change" | "not-assessed";
  summary: string; windKn: number | null; waveM: number | null; unknownLegs: number;
  /** Delay the check used. Null when progress was unknown. Absent in the first records. */
  delayMs?: number | null;
};
export type Debrief = {
  at: number; coveredMs: number; activeMs: number; miles: number | null; maxWindKn: number | null;
  offRouteMs: number | null; maxOffRouteNm: number | null; simulated: true;
};
export type ExecutionRevision = { planId: string; revisionId: string; number: number; from: number; passage: Passage };
export type Execution = {
  executionId: string; context: "desktop-playback"; state: State; name: string;
  started: number; ended: number | null; outcome: string;
  /** Copies, so archiving or editing the library never changes this record. The first is the original plan. */
  revisions: ExecutionRevision[];
  declined: string[];
  events: PassageEvent[]; concerns: Concern[]; checks: ForecastCheck[];
  replaces: string | null; replacedBy: string | null; debrief: Debrief | null;
};
export type Executions = { version: 1; next: { planId: string; revisionId: string } | null; executions: Execution[] };

const time = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0 && (n as number) < 8640000000000000;
const text = (s: unknown, max = 1024, min = 1): s is string => typeof s === "string" && s.length <= max && s.trim().length >= min;
const amount = (n: unknown) => n === null || (Number.isFinite(n) && (n as number) >= 0);
const list = (a: unknown, min: number, max: number) => Array.isArray(a) && a.length >= min && a.length <= max;

export const current = (e: Execution) => e.revisions[e.revisions.length - 1];
export const activeOf = (data: Executions) => data.executions.find(e => e.state === "active");
export const openConcerns = (e: Execution) => e.concerns.filter(c => c.cleared === null);

function validateEvidence(e: Evidence) {
  check(list(e.issues, 0, 60) && e.issues.every(i => text(i)) && text(e.forecast) && text(e.sail, 40) && amount(e.offRouteNm));
  if (e.position !== null) check(Math.abs(e.position.latitude) <= 90 && Math.abs(e.position.longitude) <= 180 && time(e.position.at));
}

export function decode(raw: string | null): Executions {
  if (raw === null) return { version: 1, next: null, executions: [] };
  try {
    check(raw.length <= maxChars);
    const data: Executions = JSON.parse(raw);
    check(data.version === 1 && list(data.executions, 0, maxExecutions));
    if (data.next !== null) check(text(data.next.planId, 64) && text(data.next.revisionId, 64));
    const ids = new Set<string>();
    for (const e of data.executions) {
      check(text(e.executionId, 64) && !ids.has(e.executionId) && e.context === "desktop-playback" && states.includes(e.state) &&
        text(e.name, 80) && time(e.started) && text(e.outcome, 500, 0) && list(e.revisions, 1, 20) &&
        list(e.declined, 0, 40) && e.declined.every(d => text(d, 64)) && list(e.events, 1, maxEvents) &&
        list(e.concerns, 0, 40) && list(e.checks, 0, 20));
      ids.add(e.executionId);
      check((e.state === "completed" || e.state === "abandoned") === (e.ended !== null) && (e.ended === null || time(e.ended)));
      for (const link of [e.replaces, e.replacedBy]) check(link === null || text(link, 64));
      for (const r of e.revisions) {
        check(text(r.planId, 64) && text(r.revisionId, 64) && Number.isInteger(r.number) && r.number > 0 && time(r.from));
        validatePassage(r.passage);
      }
      // The state must be the one its own history ends in, never one set some other way.
      let state: State | null = null;
      for (const v of e.events) {
        check(time(v.at) && v.from === state && states.includes(v.to) && text(v.revisionId, 64) && text(v.reason, 500, 0) &&
          ["started", "suspended", "resumed", "completed", "abandoned", "accepted", "declined"].includes(v.type));
        if (v.evidence) validateEvidence(v.evidence);
        state = v.to;
      }
      check(state === e.state);
      for (const c of e.concerns) check(text(c.kind, 40) && text(c.text) && time(c.first) && time(c.last) && text(c.revisionId, 64) &&
        (c.cleared === null || time(c.cleared)));
      for (const c of e.checks) check(time(c.at) && (c.retrieved === null || time(c.retrieved)) && text(c.revisionId, 64) &&
        ["review", "no-change", "not-assessed"].includes(c.status) && text(c.summary) && amount(c.windKn) && amount(c.waveM) &&
        Number.isInteger(c.unknownLegs) && c.unknownLegs >= 0 && (c.delayMs == null || Number.isFinite(c.delayMs)));
      const d = e.debrief;
      if (d !== null) check(time(d.at) && d.simulated === true && [d.coveredMs, d.activeMs].every(n => Number.isFinite(n) && n >= 0) &&
        [d.miles, d.maxWindKn, d.offRouteMs, d.maxOffRouteNm].every(amount));
    }
    check(data.executions.filter(e => e.state === "active").length <= 1);
    return data;
  } catch { throw Error(invalid); }
}

type Target = { executionId: string; base: string };
export type Action =
  | { type: "next"; choice: { planId: string; revisionId: string } | null }
  | { type: "start"; planId: string; revisionId: string; started: number; evidence: Evidence;
      previous?: { executionId: string; to: "suspended" | "abandoned"; reason: string } }
  | Target & { type: "suspend" | "complete" | "abandon"; reason: string }
  | Target & { type: "resume"; reason: string; evidence: Evidence }
  | Target & { type: "accept"; revisionId: string; evidence: Evidence; reason: string }
  | Target & { type: "decline"; revisionId: string; reason: string }
  | Target & { type: "check"; check: Omit<ForecastCheck, "revisionId" | "at">; breaches: { kind: string; text: string }[] }
  | { type: "debrief"; executionId: string; debrief: Debrief }
  | { type: "remove"; executionId: string };

const changed = "The passage changed after this was shown. Review it again.";

function move(e: Execution, type: PassageEvent["type"], to: State, at: number, reason: string, evidence?: Evidence) {
  // Two slots stay free so a full record can always still be ended.
  check(e.events.length < maxEvents - (to === "completed" || to === "abandoned" ? 0 : 2), "This passage has too many events. Finish it and start a new one.");
  check(text(reason, 500, 0), "Keep the reason under 500 characters.");
  e.events.push({ at, type, from: e.events.length ? e.state : null, to, revisionId: current(e).revisionId, reason: reason.trim(), ...(evidence ? { evidence } : {}) });
  e.state = to;
  if (to === "completed" || to === "abandoned") { e.ended = at; e.outcome = reason.trim(); }
}

/** Saved legs already over the skipper's own trip limits stay visible as concerns from the start. */
export function plannedBreaches(p: Passage) {
  const found: { kind: string; text: string }[] = [];
  const over = (kind: string, label: string, limit: string, unit: string, values: (number | null)[]) => {
    const max = Number(limit), peak = Math.max(...values.map(v => v ?? 0));
    if (p.settings.weather && limit && peak > max) found.push({ kind, text: label + " " + peak.toFixed(1) + " " + unit + " over your " + limit + " " + unit + " trip limit" });
  };
  over("wind", "Planned wind", p.settings.maxWindKn, "kn", p.legs.map(l => l.windKn));
  over("waves", "Planned waves", p.settings.maxWaveM, "m", p.legs.map(l => l.waveM));
  return found;
}

function raise(e: Execution, breaches: { kind: string; text: string }[], at: number) {
  for (const b of breaches) {
    const known = e.concerns.find(c => c.kind === b.kind && c.cleared === null);
    if (known) Object.assign(known, { text: b.text, last: at });
    else {
      if (e.concerns.length >= 40) e.concerns.splice(e.concerns.findIndex(c => c.cleared !== null), 1);
      e.concerns.push({ ...b, first: at, last: at, revisionId: current(e).revisionId, cleared: null });
    }
  }
}

/** Pure and total: returns new data or throws with a reason. No transition happens by itself. */
export function apply(data: Executions, action: Action, plans: Plan[], now: number, id: () => string): Executions {
  const next = structuredClone(data);
  const revisionOf = (planId: string, revisionId: string): Omit<ExecutionRevision, "from"> & { name: string } => {
    const plan = plans.find(p => p.planId === planId), index = plan?.revisions.findIndex(r => r.revisionId === revisionId) ?? -1;
    check(plan && index >= 0, "That saved revision is no longer in the library.");
    check(!plan.archived, "That passage is archived.");
    const { revisionId: _, saved: __, ...passage } = plan.revisions[index];
    return { name: plan.name, planId, revisionId, number: index + 1, passage: structuredClone(passage) };
  };
  if (action.type === "next") {
    if (action.choice) revisionOf(action.choice.planId, action.choice.revisionId);
    next.next = action.choice;
    return next;
  }
  if (action.type === "start") {
    const { name, ...revision } = revisionOf(action.planId, action.revisionId);
    validateEvidence(action.evidence);
    check(time(action.started) && action.started <= now + 60000 && action.started >= now - 48 * 3600000,
      "Enter a start time within the last 48 hours, not in the future.");
    check(next.executions.length < maxExecutions, "Passage history is full. Delete a finished passage first. Nothing was removed.");
    const active = activeOf(next), executionId = id();
    if (active) {
      const p = action.previous;
      check(p, "Another passage is active. Choose what happens to it first.");
      check(p.executionId === active.executionId, changed);
      move(active, p.to === "suspended" ? "suspended" : "abandoned", p.to, now, p.reason);
      if (p.to === "abandoned") active.replacedBy = executionId;
    } else check(!action.previous, changed);
    const execution: Execution = { executionId, context: "desktop-playback", state: "active", name, started: action.started, ended: null, outcome: "",
      revisions: [{ ...revision, from: now }], declined: [], events: [], concerns: [], checks: [],
      replaces: active && action.previous?.to === "abandoned" ? active.executionId : null, replacedBy: null, debrief: null };
    move(execution, "started", "active", now, "", action.evidence);
    raise(execution, plannedBreaches(revision.passage), now);
    next.executions.push(execution);
    if (next.next?.planId === action.planId && next.next.revisionId === action.revisionId) next.next = null;
    return next;
  }
  const e = next.executions.find(x => x.executionId === action.executionId);
  check(e, changed);
  if (action.type === "remove") {
    check(e.ended !== null, "Only a finished passage can be deleted.");
    next.executions = next.executions.filter(x => x !== e);
    return next;
  }
  if (action.type === "debrief") {
    check(e.ended !== null && !e.debrief, changed);
    e.debrief = action.debrief;
    return next;
  }
  // Bound to the revision on screen, so a late answer can never overwrite newer intent.
  check(current(e).revisionId === action.base, changed);
  if (action.type === "resume") {
    check(e.state === "suspended", changed);
    check(!activeOf(next), "Another passage is active. Suspend or finish it first.");
    validateEvidence(action.evidence);
    move(e, "resumed", "active", now, action.reason, action.evidence);
    return next;
  }
  if (action.type === "abandon") check(e.state === "active" || e.state === "suspended", changed);
  else check(e.state === "active", changed);
  switch (action.type) {
    case "suspend": move(e, "suspended", "suspended", now, action.reason); break;
    case "complete": move(e, "completed", "completed", now, action.reason); break;
    case "abandon": move(e, "abandoned", "abandoned", now, action.reason); break;
    case "accept": {
      const { name: _, ...revision } = revisionOf(current(e).planId, action.revisionId);
      check(revision.number > current(e).number && !e.declined.includes(action.revisionId), changed);
      check(e.revisions.length < 20, "This passage has too many revisions. Finish it and start a new one.");
      validateEvidence(action.evidence);
      e.revisions.push({ ...revision, from: now });
      move(e, "accepted", "active", now, action.reason, action.evidence);
      raise(e, plannedBreaches(revision.passage), now);
      break;
    }
    case "decline": {
      const { number } = revisionOf(current(e).planId, action.revisionId);
      check(number > current(e).number && !e.declined.includes(action.revisionId), changed);
      check(e.declined.length < 40, "Too many declined revisions.");
      e.declined.push(action.revisionId);
      move(e, "declined", "active", now, action.reason);
      break;
    }
    case "check": {
      e.checks = [...e.checks, { ...action.check, at: now, revisionId: action.base }].slice(-20);
      raise(e, action.breaches, now);
      // A concern ends only when a complete check no longer finds it. A gap clears nothing.
      if (action.check.status !== "not-assessed" && !action.check.unknownLegs)
        for (const c of openConcerns(e)) if (!action.breaches.some(b => b.kind === c.kind)) c.cleared = now;
    }
  }
  return next;
}

type Exclusive = <T>(work: () => T) => Promise<T>;
export function executionStore(storage: () => Pick<Storage, "getItem" | "setItem">, exclusive: Exclusive,
    plans: () => Plan[], now: () => number, id = () => crypto.randomUUID() as string) {
  function raw() {
    try { return storage().getItem(executionKey); }
    catch { throw Error("Browser storage denied. The active passage is unknown."); }
  }
  return {
    raw,
    read: () => { const found = raw(); return { raw: found, data: decode(found) }; },
    /** expected is the record the skipper was looking at. Any other change since then refuses this one. */
    change: (expected: string | null, action: Action) => exclusive(() => {
      check(raw() === expected, changed);
      const wanted = JSON.stringify(apply(decode(expected), action, plans(), now(), id));
      check(wanted.length <= maxChars, "Passage history is too large. Delete a finished passage first. Nothing was changed.");
      const data = decode(wanted);
      try { storage().setItem(executionKey, wanted); }
      catch { throw Error("Not saved. Check browser storage permission and free space. The previous state stands."); }
      check(raw() === wanted, "The change could not be confirmed. Reload the page and check the passage state.");
      return { raw: wanted, data };
    }),
  };
}
export type ExecutionStore = ReturnType<typeof executionStore>;
