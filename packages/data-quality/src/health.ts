import { isUsable, REASON_TEXT, type Envelope } from "./quality.js";

/** What the boat file says about a piece of equipment. */
export type Fitted = "present" | "absent" | "planned" | "unknown";
export type SubsystemState = "ok" | "degraded" | "down" | "not-fitted" | "unknown";

export type SubsystemDef = {
  id: string;
  label: string;
  /** The equipment that feeds it, in words, from the boat file. */
  equipment: string;
  fitted: Fitted;
  /** Paths that must be usable for the subsystem to be ok. Patterns may use "*". */
  required: readonly string[];
  /** Paths that add to it. A path that never arrived is noted, one that stopped or went bad degrades it. */
  optional?: readonly string[];
  /** Paths whose equipment is planned or absent. Shown, never counted. */
  notFitted?: readonly { path: string; fitted: Fitted; note?: string }[];
  /** When the boat file does not record the equipment but the alarms still rely on the data. */
  expected?: boolean;
  note?: string;
};

export type PathRole = "required" | "optional" | "not-fitted";
export type PathHealth = Envelope & { role: PathRole; pattern: string; note?: string };

export type SubsystemHealth = {
  id: string;
  label: string;
  equipment: string;
  fitted: Fitted;
  state: SubsystemState;
  reason: string;
  /** Age of the freshest usable required reading, ms. */
  lastUpdateAgeMs: number | null;
  source: string | null;
  paths: PathHealth[];
  note?: string;
};

/** Returns every reading matching a pattern. An empty list means nothing matched. */
export type EnvelopeLookup = (pattern: string) => Envelope[];

export type RollupContext = { signalkConnected: boolean };

function missingEnvelope(pattern: string): Envelope {
  return { path: pattern, value: null, observedAt: null, receivedAt: null, source: null, quality: "missing", reason: "no-reading", ageMs: null };
}

function seconds(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 120) return s + " s";
  if (s < 7200) return Math.round(s / 60) + " min";
  return Math.round(s / 3600) + " h";
}

/** One short phrase for a reading that is not usable. */
export function describeProblem(envelope: Envelope): string {
  if (envelope.quality === "missing") return envelope.path + ": no data";
  if (envelope.quality === "stale") return envelope.path + ": no update for " + (envelope.ageMs == null ? "a while" : seconds(envelope.ageMs));
  if (envelope.quality === "invalid") return envelope.path + ": invalid, " + REASON_TEXT[envelope.reason];
  if (envelope.quality === "estimated") return envelope.path + ": estimated";
  return envelope.path + ": valid";
}

function expand(pattern: string, lookup: EnvelopeLookup, role: PathRole, note?: string): PathHealth[] {
  const found = lookup(pattern);
  const list = found.length ? found : [missingEnvelope(pattern)];
  return list.map((envelope) => ({ ...envelope, role, pattern, ...(note ? { note } : {}) }));
}

/**
 * Roll the readings of one subsystem up into a state.
 *
 * - not-fitted: the boat file says planned or absent, and nothing usable arrives anyway.
 * - unknown: Signal K is disconnected, or the equipment is not recorded and nothing arrives.
 * - down: no required reading is usable.
 * - degraded: some required readings are not usable, an optional one stopped or went bad, or the
 *   required values are only estimates.
 * - ok: every required reading is valid.
 */
export function rollupSubsystem(def: SubsystemDef, lookup: EnvelopeLookup, context: RollupContext): SubsystemHealth {
  const required = def.required.flatMap((pattern) => expand(pattern, lookup, "required"));
  const optional = (def.optional ?? []).flatMap((pattern) => expand(pattern, lookup, "optional"));
  const notFitted = (def.notFitted ?? []).flatMap((item) => expand(item.path, lookup, "not-fitted", item.note ?? (item.fitted === "planned" ? "Planned, not fitted" : "Not fitted")));
  const paths = [...required, ...optional, ...notFitted];
  const usable = required.filter((p) => isUsable(p.quality));
  const freshest = [...usable].sort((a, b) => (a.ageMs ?? Infinity) - (b.ageMs ?? Infinity))[0];
  const anyWithAge = [...paths].filter((p) => p.ageMs != null).sort((a, b) => (a.ageMs ?? 0) - (b.ageMs ?? 0))[0];
  const result = (state: SubsystemState, reason: string): SubsystemHealth => ({
    id: def.id,
    label: def.label,
    equipment: def.equipment,
    fitted: def.fitted,
    state,
    reason,
    lastUpdateAgeMs: freshest?.ageMs ?? anyWithAge?.ageMs ?? null,
    source: freshest?.source ?? anyWithAge?.source ?? null,
    paths,
    ...(def.note ? { note: def.note } : {}),
  });

  if ((def.fitted === "planned" || def.fitted === "absent") && usable.length === 0) {
    return result("not-fitted", def.fitted === "planned" ? "Planned, not fitted yet." : "Not fitted on this boat.");
  }
  if (!context.signalkConnected) return result("unknown", "Signal K is disconnected, so nothing current is known.");
  const bad = required.filter((p) => !isUsable(p.quality));
  if (usable.length === 0) {
    if (def.fitted === "unknown" && !def.expected && bad.every((p) => p.quality === "missing")) {
      return result("unknown", "Not recorded in the boat file, and no data is arriving.");
    }
    return result("down", bad.map(describeProblem).join("; "));
  }
  if (bad.length > 0) return result("degraded", bad.map(describeProblem).join("; "));
  const brokenOptional = optional.filter((p) => p.quality === "stale" || p.quality === "invalid");
  if (brokenOptional.length > 0) return result("degraded", brokenOptional.map(describeProblem).join("; "));
  const estimated = usable.filter((p) => p.quality === "estimated");
  if (estimated.length > 0) return result("degraded", "Estimated values only: " + estimated.map((p) => p.path).join(", "));
  const absentOptional = optional.filter((p) => p.quality === "missing");
  const extra = absentOptional.length ? ". Not published: " + absentOptional.map((p) => p.path).join(", ") : "";
  return result("ok", (usable.length === 1 ? "Valid" : "All " + usable.length + " required readings valid") + extra + ".");
}

export type AisInput = {
  fitted: Fitted;
  equipment: string;
  signalkConnected: boolean;
  subscribed: boolean;
  /** Age of each heard target's newest data, ms. */
  targetAgesMs: readonly number[];
  staleAfterMs: number;
  source?: string | null;
};

/** AIS has no single path. Silence is never reported as clear water. */
export function aisSubsystem(input: AisInput): SubsystemHealth {
  const fresh = input.targetAgesMs.filter((age) => age <= input.staleAfterMs);
  const newest = input.targetAgesMs.length ? Math.min(...input.targetAgesMs) : null;
  const base = { id: "ais", label: "AIS", equipment: input.equipment, fitted: input.fitted, lastUpdateAgeMs: newest, source: input.source ?? null, paths: [] as PathHealth[] };
  if ((input.fitted === "planned" || input.fitted === "absent") && fresh.length === 0) {
    return { ...base, state: "not-fitted", reason: input.fitted === "planned" ? "Planned, not fitted yet." : "Not fitted on this boat." };
  }
  if (!input.signalkConnected) return { ...base, state: "unknown", reason: "Signal K is disconnected, so nothing current is known." };
  if (!input.subscribed) return { ...base, state: "unknown", reason: "Not yet subscribed to other vessels." };
  if (fresh.length > 0) {
    return { ...base, state: "ok", reason: fresh.length + " target" + (fresh.length === 1 ? "" : "s") + " heard within " + seconds(input.staleAfterMs) + (input.targetAgesMs.length > fresh.length ? ", " + (input.targetAgesMs.length - fresh.length) + " stale" : "") + "." };
  }
  if (input.targetAgesMs.length > 0) return { ...base, state: "degraded", reason: "Only stale targets. Silence is not clear water." };
  return { ...base, state: "unknown", reason: "No targets heard. An empty sea and a silent receiver look the same." };
}

export type ProcessState = "up" | "degraded" | "down" | "off" | "unknown";
export type ProcessHealth = {
  id: string;
  label: string;
  state: ProcessState;
  detail: string;
  pid?: number | null;
  restarts?: number | null;
  startedAt?: string | null;
};

export type OverallState = "ok" | "degraded" | "down";
export type Overall = { state: OverallState; headline: string; reasons: string[] };

/**
 * The top line. Down when the alarms cannot work: Signal K disconnected, the alarm engine down, or
 * no usable position. Degraded when any fitted subsystem or process is not ok. Not-fitted gear and
 * processes switched off do not count.
 */
export function overallHealth(subsystems: readonly SubsystemHealth[], processes: readonly ProcessHealth[], context: RollupContext): Overall {
  const reasons: string[] = [];
  const alarm = processes.find((p) => p.id === "alarm");
  const position = subsystems.find((s) => s.id === "position");
  if (!context.signalkConnected) reasons.push("Signal K is disconnected.");
  if (alarm && alarm.state === "down") reasons.push("The alarm engine is not answering.");
  if (position && position.state === "down") reasons.push("No usable position.");
  if (reasons.length > 0) return { state: "down", headline: "Down: " + reasons[0].replace(/\.$/, ""), reasons };
  for (const p of processes) if (p.state === "down" || p.state === "degraded") reasons.push(p.label + ": " + p.detail);
  for (const s of subsystems) if (s.state === "down" || s.state === "degraded" || s.state === "unknown") reasons.push(s.label + " " + s.state + ": " + s.reason);
  if (reasons.length > 0) return { state: "degraded", headline: reasons.length + " item" + (reasons.length === 1 ? "" : "s") + " need attention", reasons };
  return { state: "ok", headline: "All fitted systems reporting", reasons };
}
