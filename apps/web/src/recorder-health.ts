/**
 * Recorder health, read only. Shows whether the time-series recorder is writing, how much disk it
 * uses and the state of each recorded path. The recorder is a separate process: if it is down the
 * card says so, and the alarms are not affected.
 */
export type RecorderPathStatus = {
  path: string;
  quality: string | null;
  lastSampleMs: number | null;
  ageS: number | null;
  gapSinceMs: number | null;
  note?: string;
};

export type RecorderStatus = {
  enabled: boolean;
  state: "starting" | "recording" | "disabled" | "error";
  now: number;
  simulated: boolean;
  signalkConnected: boolean | null;
  lastError: string | null;
  configWarning: string | null;
  database: { diskBytes: number; freeBytes: number | null; oldestSampleMs: number | null };
  retention: { maxAgeDays: number; maxSizeMB: number };
  lastWriteAt: number | null;
  lastFlushAt: number | null;
  rowsPerHour: number | null;
  rowsDropped: number;
  recovery: { integrity: string; uncleanSessions: number; offlineGap: { start: number; end: number } | null } | null;
  paths: RecorderPathStatus[];
  recentGaps: Array<{ path: string | null; start: number; end: number | null; reason: string }>;
};

type FetchLike = (input: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "--";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " kB";
  if (bytes < 1024 ** 3) return (bytes / 1024 / 1024).toFixed(1) + " MB";
  return (bytes / 1024 ** 3).toFixed(2) + " GB";
}

export function formatAge(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "--";
  if (seconds < 90) return Math.max(0, Math.round(seconds)) + " s ago";
  if (seconds < 5400) return Math.round(seconds / 60) + " min ago";
  if (seconds < 172800) return Math.round(seconds / 3600) + " h ago";
  return Math.round(seconds / 86400) + " d ago";
}

export type RecorderSummary = { headline: string; tone: "ok" | "warn" | "off"; lines: string[]; paths: string[] };

/** Plain-text summary, kept separate from the DOM so it can be tested. */
export function summarizeRecorder(status: RecorderStatus | null, problem?: string): RecorderSummary {
  if (!status) {
    return { headline: "Recorder not running", tone: "warn", lines: [problem ?? "No answer from the recorder. Alarms are not affected."], paths: [] };
  }
  const writeAge = status.lastWriteAt == null ? null : (status.now - status.lastWriteAt) / 1000;
  let headline = "Recording";
  let tone: RecorderSummary["tone"] = "ok";
  if (!status.enabled || status.state === "disabled") {
    headline = "Recorder off";
    tone = "off";
  } else if (status.state === "error") {
    headline = "Recorder cannot write";
    tone = "warn";
  } else if (status.signalkConnected === false) {
    headline = "Recording, Signal K disconnected";
    tone = "warn";
  }
  const lines: string[] = [];
  lines.push("Last write " + formatAge(writeAge) + (status.rowsPerHour != null ? ", about " + status.rowsPerHour + " rows per hour" : ""));
  lines.push("Disk " + formatBytes(status.database.diskBytes) + " used, " + formatBytes(status.database.freeBytes) + " free. Keeps " + status.retention.maxAgeDays + " days, at most " + status.retention.maxSizeMB + " MB.");
  if (status.database.oldestSampleMs != null) lines.push("Oldest sample " + new Date(status.database.oldestSampleMs).toISOString().slice(0, 16).replace("T", " ") + " UTC");
  if (status.simulated) lines.push("Simulated data from the fake boat.");
  if (status.lastError) lines.push("Error: " + status.lastError);
  if (status.configWarning) lines.push(status.configWarning);
  if (status.rowsDropped > 0) lines.push(status.rowsDropped + " rows were dropped while the disk refused writes.");
  if (status.recovery && status.recovery.uncleanSessions > 0) lines.push("The last stop was not clean. Recovery closed it and marked the downtime as a gap.");
  if (status.recovery?.integrity === "replaced-corrupt") lines.push("The database failed its check at startup. It was set aside and a new one started.");
  const counts = new Map<string, number>();
  for (const path of status.paths) counts.set(path.quality ?? "none", (counts.get(path.quality ?? "none") ?? 0) + 1);
  lines.push("Paths: " + [...counts].map(([quality, count]) => count + " " + quality).join(", "));
  const paths = status.paths.map((path) => {
    const state = path.quality ?? "no data yet";
    const since = path.gapSinceMs != null ? ", no data since " + formatAge((status.now - path.gapSinceMs) / 1000) : "";
    return path.path + ": " + state + (path.lastSampleMs != null && path.gapSinceMs == null ? ", stored " + formatAge(path.ageS) : "") + since;
  });
  return { headline, tone, lines, paths };
}

export function paintRecorderHealth(section: HTMLElement, summary: RecorderSummary): void {
  const head = section.querySelector<HTMLElement>("[data-recorder-headline]");
  if (head) {
    head.textContent = summary.headline;
    head.dataset.tone = summary.tone;
  }
  const list = section.querySelector<HTMLElement>("[data-recorder-lines]");
  if (list) {
    list.replaceChildren(...summary.lines.map((line) => {
      const item = section.ownerDocument.createElement("li");
      item.textContent = line;
      return item;
    }));
  }
  const paths = section.querySelector<HTMLElement>("[data-recorder-paths]");
  if (paths) {
    paths.replaceChildren(...summary.paths.map((line) => {
      const item = section.ownerDocument.createElement("li");
      item.textContent = line;
      return item;
    }));
  }
}

export async function loadRecorderHealth(section: HTMLElement, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<"loaded" | "down"> {
  try {
    const response = await fetchImpl("/api/recorder/status");
    if (!response.ok) {
      paintRecorderHealth(section, summarizeRecorder(null, "The recorder answered " + response.status + ". Alarms are not affected."));
      return "down";
    }
    paintRecorderHealth(section, summarizeRecorder((await response.json()) as RecorderStatus));
    return "loaded";
  } catch {
    paintRecorderHealth(section, summarizeRecorder(null));
    return "down";
  }
}

export function renderRecorderHealth(options: { fetchImpl?: FetchLike; autoload?: boolean } = {}): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel recorder-health";
  section.id = "recorder-health";
  const title = document.createElement("h2");
  title.textContent = "Recorder health";
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "Local history of selected Signal K paths. Read only. The alarms never depend on it.";
  const headline = document.createElement("p");
  headline.dataset.recorderHeadline = "";
  headline.textContent = "Checking the recorder...";
  const lines = document.createElement("ul");
  lines.className = "hint";
  lines.dataset.recorderLines = "";
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Recorded paths";
  const paths = document.createElement("ul");
  paths.className = "hint";
  paths.dataset.recorderPaths = "";
  details.append(summary, paths);
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "mini";
  refresh.id = "recorder-refresh";
  refresh.textContent = "Refresh";
  const fetchImpl = options.fetchImpl ?? (typeof fetch === "function" ? (fetch as unknown as FetchLike) : undefined);
  refresh.addEventListener("click", () => {
    if (fetchImpl) void loadRecorderHealth(section, fetchImpl);
  });
  section.append(title, note, headline, lines, details, refresh);
  if (options.autoload !== false && fetchImpl) void loadRecorderHealth(section, fetchImpl);
  return section;
}
