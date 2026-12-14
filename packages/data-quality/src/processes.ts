import { overallHealth, type Overall, type ProcessHealth, type ProcessState, type SubsystemHealth } from "./health.js";

/** data/supervisor-status.json as the supervisor writes it. */
export type SupervisorStatus = {
  startedAt?: string;
  children?: Record<string, { state?: string; pid?: number | null; restarts?: number; startedAt?: string | null }>;
};

/** The alarm engine's GET /api/health. */
export type AlarmHealth = {
  ok?: boolean;
  simulated?: boolean;
  signalk?: string;
  components?: {
    signalk?: { status?: string };
    feed?: { status?: string; ageS?: number | null };
    notifier?: { status?: string; pending?: number };
  };
};

/** The parts of the recorder's GET /api/recorder/status used here. */
export type RecorderStatusLite = { enabled?: boolean; state?: string; lastError?: string | null; signalkConnected?: boolean | null };

/** The alarm engine's GET /api/data-quality. */
export type DataQualityReport = {
  generatedAt: number;
  simulated: boolean;
  signalkConnected: boolean;
  subsystems: SubsystemHealth[];
};

export type SystemHealthInput = {
  now: number;
  supervisor: SupervisorStatus | null;
  alarmHealth: AlarmHealth | null;
  dataQuality: DataQualityReport | null;
  /** "off" when the stack runs without the recorder. Null when it did not answer. */
  recorder: RecorderStatusLite | "off" | null;
};

export type SystemHealth = {
  generatedAt: number;
  simulated: boolean | null;
  playback: boolean;
  dataLabel: string;
  overall: Overall;
  subsystems: SubsystemHealth[];
  processes: ProcessHealth[];
};

const RECENT_RESTART_MS = 10 * 60_000;

function child(input: SystemHealthInput, name: string) {
  return input.supervisor?.children?.[name];
}

function withChild(input: SystemHealthInput, id: string, label: string, state: ProcessState, detail: string): ProcessHealth {
  const c = child(input, id);
  let finalState = state;
  let finalDetail = detail;
  if (c) {
    if (c.state && c.state !== "running" && state !== "off") {
      finalState = "down";
      finalDetail = "Not running under the supervisor. " + detail;
    }
    const restarts = c.restarts ?? 0;
    if (restarts > 0) {
      finalDetail += " Restarted " + restarts + " time" + (restarts === 1 ? "" : "s") + ".";
      const started = c.startedAt ? Date.parse(c.startedAt) : NaN;
      if (finalState === "up" && Number.isFinite(started) && input.now - started < RECENT_RESTART_MS) finalState = "degraded";
    }
  }
  return { id, label, state: finalState, detail: finalDetail.trim(), pid: c?.pid ?? null, restarts: c?.restarts ?? null, startedAt: c?.startedAt ?? null };
}

export function processHealth(input: SystemHealthInput): ProcessHealth[] {
  const rows: ProcessHealth[] = [];
  const alarm = input.alarmHealth;
  const supervisor = input.supervisor;
  rows.push(
    supervisor
      ? { id: "supervisor", label: "Supervisor", state: "up", detail: "Running.", pid: null, restarts: null, startedAt: supervisor.startedAt ?? null }
      : { id: "supervisor", label: "Supervisor", state: "unknown", detail: "No supervisor status file. The stack may have been started another way.", pid: null, restarts: null, startedAt: null },
  );
  const sk = alarm?.components?.signalk?.status;
  rows.push(withChild(input, "signalk", "Signal K", alarm == null ? "unknown" : sk === "up" ? "up" : "down",
    alarm == null ? "The alarm engine is not answering, so the connection cannot be checked." : sk === "up" ? "Connected." : "The alarm engine cannot reach Signal K."));
  const feed = alarm?.components?.feed;
  if (alarm) {
    const age = feed?.ageS == null ? "" : " Last delta " + feed.ageS + " s ago.";
    rows.push({ id: "feed", label: "Data feed", state: feed?.status === "fresh" ? "up" : feed?.status === "stale" ? "degraded" : "down",
      detail: (feed?.status === "fresh" ? "Deltas arriving." : feed?.status === "stale" ? "Deltas have slowed or stopped." : "No delta received yet.") + age, pid: null, restarts: null, startedAt: null });
  }
  rows.push(withChild(input, "alarm", "Alarm engine", alarm ? "up" : "down", alarm ? "Answering." : "Not answering on its API."));
  const pending = alarm?.components?.notifier?.pending;
  rows.push(withChild(input, "ntfy", "Notifier (ntfy)", pending == null ? "unknown" : pending > 0 ? "degraded" : "up",
    pending == null ? "Queue depth unknown while the alarm engine is not answering." : pending > 0 ? pending + " notification" + (pending === 1 ? "" : "s") + " waiting in the offline queue." : "Offline queue empty."));
  const rec = input.recorder;
  if (rec === "off") {
    rows.push({ id: "recorder", label: "Recorder", state: "off", detail: "Left out of the stack (SAILBOAT_RECORDER=off).", pid: null, restarts: null, startedAt: null });
  } else if (rec == null) {
    rows.push(withChild(input, "recorder", "Recorder", "down", "Not answering. The alarms do not depend on it."));
  } else {
    const state: ProcessState = rec.enabled === false || rec.state === "disabled" ? "off" : rec.state === "recording" ? "up" : rec.state === "error" ? "degraded" : "unknown";
    const detail = state === "off" ? "Paused in its config." : state === "up" ? "Recording." : state === "degraded" ? "Cannot write" + (rec.lastError ? ": " + rec.lastError : ".") : "Starting.";
    rows.push(withChild(input, "recorder", "Recorder", state, detail));
  }
  if (child(input, "playback")) rows.push(withChild(input, "playback", "Playback feed", "up", "Replays a recorded log into Signal K. The data is simulated."));
  if (child(input, "web")) rows.push(withChild(input, "web", "Web server", "up", "Serving this page."));
  return rows;
}

export function systemHealth(input: SystemHealthInput): SystemHealth {
  const processes = processHealth(input);
  const subsystems = input.dataQuality?.subsystems ?? [];
  const signalkConnected = input.dataQuality?.signalkConnected ?? input.alarmHealth?.components?.signalk?.status === "up";
  const overall = overallHealth(subsystems, processes, { signalkConnected });
  if (!input.dataQuality && input.alarmHealth) overall.reasons.push("The alarm engine did not return data quality.");
  const simulated = input.dataQuality?.simulated ?? input.alarmHealth?.simulated ?? null;
  const playback = child(input, "playback")?.state === "running";
  const dataLabel = simulated ? (playback ? "Simulated data from the playback log" : "Simulated data") : simulated === false ? "Live boat data" : "Data source unknown";
  return { generatedAt: input.now, simulated, playback, dataLabel, overall, subsystems, processes };
}
