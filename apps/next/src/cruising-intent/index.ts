/** A fictional strategic objective, independent of position, departure and passage state.
 * All times are Unix milliseconds on the caller's simulation clock. A period is
 * always an aspiration. It is never parsed as a date or used to change status.
 */
export type Goal = Readonly<{
  objective: string;
  preferredPeriod: string | null;
  preferences: string | null;
  constraints: string | null;
}>;
type Draft = Pick<Goal, "objective"> & Partial<Goal>;
type Time = Readonly<{ effectiveAt: number; reportedAt: number }>;
type Status = "active" | "paused" | "archived";
export type Revision = Time & Readonly<{ revision: number; status: Status; goal: Goal }>;
export type Intent = Readonly<{
  version: 1;
  source: "simulation";
  id: string;
  revisions: readonly Revision[];
}>;
export type Edit = { kind: "revise"; changes: Partial<Goal> } | { kind: "pause" | "resume" | "archive" };

const MAX_REVISIONS = 64;
const MAX_LENGTH = 400_000; // UTF-16 code units, including escaped text.
const fields = ["objective", "preferredPeriod", "preferences", "constraints"] as const;

function requireValid(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new RangeError(reason);
}

function checkKeys(value: unknown, allowed: readonly string[]) {
  requireValid(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key)), "Unexpected record fields");
}

function timestamp(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;
}

function clean(value: string, limit: number) {
  requireValid(typeof value === "string" && value.length <= limit && value.trim() &&
    !/[\u0000-\u001f\u007f]/u.test(value), "Invalid intent text");
  return value.trim();
}

function goalOf(draft: Draft): Goal {
  checkKeys(draft, fields);
  const optional = (key: Exclude<keyof Goal, "objective">, limit: number) =>
    !Object.hasOwn(draft, key) || draft[key] === null ? null : clean(draft[key]!, limit);
  return Object.freeze({
    objective: clean(draft.objective, 200),
    preferredPeriod: optional("preferredPeriod", 80),
    preferences: optional("preferences", 200),
    constraints: optional("constraints", 200),
  });
}

function sameGoal(a: Goal, b: Goal) {
  return fields.every(key => a[key] === b[key]);
}

function validateTime(time: Time, now: number, previous?: Revision) {
  const { effectiveAt, reportedAt } = time;
  requireValid(timestamp(now) && timestamp(effectiveAt) && timestamp(reportedAt) &&
    effectiveAt <= reportedAt && reportedAt <= now, "Invalid or future intent time");
  requireValid(!previous || (effectiveAt >= previous.effectiveAt && reportedAt >= previous.reportedAt),
    "Cannot reorder or overwrite history");
}

function snapshot(revision: number, status: Status, goal: Goal, time: Time): Revision {
  return Object.freeze({ revision, status, goal, effectiveAt: time.effectiveAt, reportedAt: time.reportedAt });
}

export function createIntent(id: string, draft: Draft, time: Time, now: number): Intent {
  requireValid(typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id), "Invalid intent id");
  validateTime(time, now);
  const first = snapshot(1, "active", goalOf(draft), time);
  return Object.freeze({ version: 1, source: "simulation", id, revisions: Object.freeze([first]) });
}

/** Apply only to the head that was edited. Invalid edits throw without changing
 * history. Equal timestamps are ordered by revision, including while paused.
 * Null clears a preference. An unchanged edit returns the original intent.
 */
export function editIntent(intent: Intent, expectedRevision: number, edit: Edit, time: Time, now: number): Intent {
  const head = intent.revisions.at(-1)!;
  requireValid(head.revision === expectedRevision, "Stale intent revision");
  requireValid(head.status !== "archived", "Archived intent is final");
  validateTime(time, now, head);
  checkKeys(edit, edit.kind === "revise" ? ["kind", "changes"] : ["kind"]);
  let goal = head.goal;
  let status: Status = head.status;
  switch (edit.kind) {
    case "revise":
      checkKeys(edit.changes, fields);
      goal = goalOf({ ...goal, ...edit.changes });
      if (sameGoal(goal, head.goal)) return intent;
      break;
    case "pause":
      requireValid(status === "active", "Only active intents can pause");
      status = "paused";
      break;
    case "resume":
      requireValid(status === "paused", "Only paused intents can resume");
      status = "active";
      break;
    case "archive":
      status = "archived";
      break;
    default:
      throw new RangeError("Unknown intent edit");
  }
  requireValid(intent.revisions.length < MAX_REVISIONS, "Intent history full");
  const next = snapshot(head.revision + 1, status, goal, time);
  return Object.freeze({ ...intent, revisions: Object.freeze([...intent.revisions, next]) });
}

/** A late report never changes what was known at an earlier simulation time. */
export function intentAt(intent: Intent, at: number): Revision | null {
  requireValid(timestamp(at), "Invalid replay time");
  for (let i = intent.revisions.length - 1; i >= 0; i--) {
    const revision = intent.revisions[i]!;
    if (revision.reportedAt <= at && revision.effectiveAt <= at) return revision;
  }
  return null;
}

/** Plain text for an active goal line. Use intentAt for paused/archive editing. */
export function activeSummary(intent: Intent, at: number): string | null {
  const current = intentAt(intent, at);
  if (current?.status !== "active") return null;
  const { objective, preferredPeriod } = current.goal;
  return [objective, preferredPeriod && "Prefer " + preferredPeriod, "Flexible timing"].filter(Boolean).join(" · ");
}

export function serializeIntent(intent: Intent): string {
  const text = JSON.stringify({ ...intent, headRevision: intent.revisions.at(-1)?.revision });
  requireValid(restoreIntent(text, 8.64e15) !== null, "Invalid intent history");
  return text;
}

/** Validate every snapshot against the same transitions used by the editor.
 * Supply the saved simulation horizon, then use intentAt for earlier playback.
 * Reject the entire record on error, without silently recovering a prefix.
 */
export function restoreIntent(text: string, horizon: number): Intent | null {
  if (typeof text !== "string" || text.length > MAX_LENGTH || !timestamp(horizon)) return null;
  try {
    const record = JSON.parse(text) as Intent & { headRevision: number };
    checkKeys(record, ["version", "source", "id", "revisions", "headRevision"]);
    if (record.version !== 1 || record.source !== "simulation" || !Array.isArray(record.revisions) ||
        !record.revisions.length || record.revisions.length > MAX_REVISIONS ||
        record.headRevision !== record.revisions.length) return null;
    let intent: Intent | null = null;
    for (const row of record.revisions) {
      checkKeys(row, ["revision", "status", "goal", "effectiveAt", "reportedAt"]);
      const goal = goalOf(row.goal);
      if (!sameGoal(goal, row.goal)) return null;
      if (!intent) {
        intent = createIntent(record.id, goal, row, horizon);
      } else {
        const last: Revision = intent.revisions.at(-1)!;
        if (row.status === last.status) {
          if (sameGoal(last.goal, goal)) return null;
          intent = editIntent(intent, last.revision, { kind: "revise", changes: goal }, row, horizon);
        } else {
          if (!sameGoal(last.goal, goal)) return null;
          const kind = row.status === "paused" ? "pause" : row.status === "active" ? "resume" : "archive";
          intent = editIntent(intent, last.revision, { kind }, row, horizon);
        }
      }
      const head = intent.revisions.at(-1)!;
      if (row.status !== head.status || row.revision !== head.revision) return null;
    }
    return intent;
  } catch {
    return null;
  }
}
