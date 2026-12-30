/**
 * The cruising goals of one simulated session, and how they are kept in this browser.
 *
 * A session is one exact scenario. Its goals are never used in another one, and at any time only what had been
 * reported by then is known. `cruising-intent` makes every change and checks every saved history.
 */
import { activeSummary, createIntent, editIntent, intentAt, restoreIntent, serializeIntent, type Edit, type Goal, type Intent, type Revision } from "./cruising-intent/index.js";
import type { Scenario } from "./scenario.js";

export type { Goal };
export type Session = { id: string; start: number; end: number };
/** `problem` says that something is saved but cannot be used. It is then left alone until the skipper deletes it. */
export type Goals = { list: readonly Intent[]; problem: "all" | "session" | null };
export type Change = { kind: "save"; goal: Goal } | { kind: "pause" | "resume" | "archive" };
export type Current = { id: string; revision: Revision };

const MAX_SESSIONS = 20;
const MAX_GOALS = 10;
/** One less than the history can hold, so that a goal can always be archived. */
const MAX_REVISIONS = 63;
const MAX_TEXT = 1_000_000;

/** What the skipper is told when a change is not made. */
export class GoalError extends Error {}

/** The same file gives the same session. Any change to it gives another one. */
export function sessionOf(scenario: Scenario): Session {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const char of JSON.stringify(scenario)) {
    const code = char.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return { id: `${scenario.id}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`, start: scenario.start, end: scenario.end };
}

type Saved = { session: string; horizon: number; goals: string[] };
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Null when the store cannot be read. One damaged session does not take the others with it. */
function entries(raw: string | null): Record<string, unknown>[] | null {
  if (raw === null) return [];
  if (raw.length > MAX_TEXT) return null;
  try {
    const store: unknown = JSON.parse(raw);
    if (!isObject(store) || store.version !== 1 || store.source !== "simulation" || !Array.isArray(store.sessions) || store.sessions.length > MAX_SESSIONS) return null;
    return store.sessions.every((entry) => isObject(entry) && typeof entry.session === "string") ? store.sessions : null;
  } catch {
    return null;
  }
}

function restore(entry: Record<string, unknown>, { start, end }: Session): Intent[] | null {
  const { horizon, goals } = entry as Partial<Saved>;
  if (typeof horizon !== "number" || !(horizon >= start && horizon <= end) || !Array.isArray(goals) || !goals.length || goals.length > MAX_GOALS) return null;
  const list: Intent[] = [];
  for (const text of goals) {
    const intent = restoreIntent(text, horizon);
    const before = list.at(-1)?.revisions.at(-1);
    if (!intent || intent.id !== `goal-${list.length + 1}` || intent.revisions[0]!.effectiveAt < Math.max(start, before?.reportedAt ?? start) || (before && before.status !== "archived")) return null;
    list.push(intent);
  }
  return lastChange(list) === horizon ? list : null;
}

export function readGoals(raw: string | null, session: Session): Goals {
  const all = entries(raw);
  if (!all) return { list: [], problem: "all" };
  const mine = all.filter((entry) => entry.session === session.id);
  if (!mine.length) return { list: [], problem: null };
  const list = mine.length === 1 ? restore(mine[0]!, session) : null;
  return list ? { list, problem: null } : { list: [], problem: "session" };
}

/** The store with this session's goals replaced, and every other session as it was. */
export function writeGoals(raw: string | null, session: Session, list: readonly Intent[]): string {
  const all = entries(raw);
  if (!all) throw new GoalError("The saved goals cannot be read.");
  const others = all.filter((entry) => entry.session !== session.id);
  if (others.length >= MAX_SESSIONS) throw new GoalError("Goals are already saved for too many scenarios.");
  const saved: Saved = { session: session.id, horizon: lastChange(list)!, goals: list.map(serializeIntent) };
  const text = JSON.stringify({ version: 1, source: "simulation", sessions: [...others, saved] });
  if (text.length > MAX_TEXT) throw new GoalError("There is no room for more goals.");
  return text;
}

/** The store without this session, or null when nothing is left or nothing could be read. */
export function withoutGoals(raw: string | null, session: Session): string | null {
  const others = entries(raw)?.filter((entry) => entry.session !== session.id);
  return others?.length ? JSON.stringify({ version: 1, source: "simulation", sessions: others }) : null;
}

/** When the last change was reported. */
export const lastChange = (list: readonly Intent[]): number | null => list.at(-1)?.revisions.at(-1)!.reportedAt ?? null;

/** The goal as it was known then, or null when there was none or it had been archived. */
export function goalAt(list: readonly Intent[], now: number): Current | null {
  for (const intent of [...list].reverse()) {
    const revision = intentAt(intent, now);
    if (revision) return revision.status === "archived" ? null : { id: intent.id, revision };
  }
  return null;
}

/** The goal in one line, or null when there is none. */
export function goalLine(list: readonly Intent[], now: number): string | null {
  const current = goalAt(list, now);
  if (!current) return null;
  return activeSummary(list.find(({ id }) => id === current.id)!, now) ?? `${current.revision.goal.objective} · Paused`;
}

/** A later change is never overwritten, so the goal can be changed only from the last one on. */
export const isLocked = (list: readonly Intent[], now: number): boolean => (lastChange(list) ?? now) > now;

/** Makes one change to what the skipper was looking at. The old history is never altered. */
export function changeGoals(list: readonly Intent[], seen: Current | null, change: Change, now: number): readonly Intent[] {
  if (isLocked(list, now)) throw new GoalError("The goal was changed later in this run.");
  const time = { effectiveAt: now, reportedAt: now };
  const current = goalAt(list, now);
  if (current?.id !== seen?.id || current?.revision.revision !== seen?.revision.revision) throw new GoalError("The goal has changed since you opened it.");
  if (change.kind === "save" && !change.goal.objective.trim()) throw new GoalError("Write a goal first.");
  try {
    if (!current) {
      if (change.kind !== "save") throw new GoalError("There is no goal.");
      if (list.length >= MAX_GOALS) throw new GoalError(`This scenario already has ${MAX_GOALS} goals.`);
      return [...list, createIntent(`goal-${list.length + 1}`, change.goal, time, now)];
    }
    const intent = list.at(-1)!;
    if (change.kind !== "archive" && intent.revisions.length >= MAX_REVISIONS) throw new GoalError("This goal has been changed too many times. Archive it and set a new one.");
    const edit: Edit = change.kind === "save" ? { kind: "revise", changes: change.goal } : { kind: change.kind };
    return [...list.slice(0, -1), editIntent(intent, current.revision.revision, edit, time, now)];
  } catch (error) {
    if (error instanceof GoalError) throw error;
    throw new GoalError("Use plain text that is not too long.");
  }
}
