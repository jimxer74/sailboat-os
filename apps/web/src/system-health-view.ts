/**
 * System health page. Read only: it shows what the boat's data and processes are doing and never
 * changes anything. Data comes from GET /api/system-health, which the web server assembles from the
 * alarm engine, the recorder and the supervisor.
 */
import type { PathHealth, ProcessHealth, SubsystemHealth, SystemHealth } from "@sailboat/data-quality";
import { formatAge } from "./recorder-health";

type FetchLike = (input: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const SUBSYSTEM_WORDS: Record<SubsystemHealth["state"], string> = {
  ok: "OK",
  degraded: "Degraded",
  down: "Down",
  "not-fitted": "Not fitted",
  unknown: "Unknown",
};

const PROCESS_WORDS: Record<ProcessHealth["state"], string> = {
  up: "Up",
  degraded: "Degraded",
  down: "Down",
  off: "Off",
  unknown: "Unknown",
};

const OVERALL_WORDS = { ok: "OK", degraded: "Degraded", down: "Down" } as const;

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Wall-clock time in the device's own time zone, 24-hour. */
function clockTime(ms: number): string {
  return Number.isFinite(ms) ? new Date(ms).toLocaleTimeString("en-GB", { hour12: false }) : "unknown time";
}

function ageText(ms: number | null | undefined): string {
  return ms == null ? "no update yet" : formatAge(ms / 1000);
}

/** One line under a subsystem: when it was last updated and by which source. */
export function subsystemMeta(subsystem: SubsystemHealth): string {
  if (subsystem.state === "not-fitted") return subsystem.equipment;
  const parts = [subsystem.lastUpdateAgeMs == null ? "No update yet" : "Updated " + ageText(subsystem.lastUpdateAgeMs)];
  if (subsystem.source) parts.push("source " + subsystem.source);
  return parts.join(" · ");
}

function pill(doc: Document, kind: string, state: string, words: string): HTMLElement {
  const node = el(doc, "span", "sh-pill sh-" + kind + "-" + state, words);
  node.dataset.state = state;
  return node;
}

function subsystemRow(doc: Document, subsystem: SubsystemHealth): HTMLElement {
  const row = el(doc, "li", "sh-row sh-subsystem");
  row.dataset.subsystem = subsystem.id;
  row.dataset.state = subsystem.state;
  const head = el(doc, "div", "sh-row-head");
  head.append(el(doc, "strong", "sh-name", subsystem.label), pill(doc, "sub", subsystem.state, SUBSYSTEM_WORDS[subsystem.state]));
  row.append(head, el(doc, "p", "sh-reason", subsystem.reason), el(doc, "p", "sh-meta", subsystemMeta(subsystem)));
  if (subsystem.state !== "not-fitted") row.append(el(doc, "p", "sh-meta sh-equipment", subsystem.equipment));
  return row;
}

function processRow(doc: Document, process: ProcessHealth): HTMLElement {
  const row = el(doc, "li", "sh-row sh-process");
  row.dataset.process = process.id;
  row.dataset.state = process.state;
  const head = el(doc, "div", "sh-row-head");
  head.append(el(doc, "strong", "sh-name", process.label), pill(doc, "proc", process.state, PROCESS_WORDS[process.state]));
  const meta: string[] = [];
  if (process.id === "supervisor" && process.startedAt) meta.push("since " + clockTime(Date.parse(process.startedAt)));
  if (process.pid != null) meta.push("pid " + process.pid);
  if (process.restarts != null) meta.push(process.restarts + " restart" + (process.restarts === 1 ? "" : "s"));
  row.append(head, el(doc, "p", "sh-reason", process.detail));
  if (meta.length) row.append(el(doc, "p", "sh-meta", meta.join(" · ")));
  return row;
}

function pathLine(doc: Document, path: PathHealth): HTMLElement {
  const item = el(doc, "li", "sh-path");
  item.dataset.quality = path.quality;
  const role = path.role === "not-fitted" ? "not fitted" : path.role;
  const bits = [path.quality, role, path.ageMs == null ? null : ageText(path.ageMs), path.source ? "source " + path.source : null, path.note ?? null].filter(Boolean);
  item.append(el(doc, "code", "sh-path-name", path.path), el(doc, "span", "sh-path-info", " " + bits.join(" · ")));
  return item;
}

/** Build the page body for one report. A null report shows why the page has nothing. */
export function renderSystemHealth(doc: Document, report: SystemHealth | null, problem?: string): HTMLElement {
  const root = el(doc, "div", "sh-body");
  if (!report) {
    const box = el(doc, "section", "panel sh-top");
    box.dataset.overall = "unknown";
    box.append(el(doc, "p", "sh-headline", "System health is not available"), el(doc, "p", "hint", problem ?? "The web server did not answer. The alarms run on their own."));
    root.append(box);
    return root;
  }
  const top = el(doc, "section", "panel sh-top");
  top.dataset.overall = report.overall.state;
  const line = el(doc, "div", "sh-row-head");
  line.append(el(doc, "strong", "sh-headline", report.overall.headline), pill(doc, "overall", report.overall.state, OVERALL_WORDS[report.overall.state]));
  top.append(line);
  const label = el(doc, "p", report.simulated ? "sh-data sh-simulated" : "sh-data", report.simulated ? "SIMULATED · " + report.dataLabel : report.dataLabel);
  top.append(label);
  if (report.overall.reasons.length) {
    const list = el(doc, "ul", "sh-reasons hint");
    for (const reason of report.overall.reasons.slice(0, 8)) list.append(el(doc, "li", undefined, reason));
    if (report.overall.reasons.length > 8) list.append(el(doc, "li", undefined, "and " + (report.overall.reasons.length - 8) + " more"));
    top.append(list);
  }
  root.append(top);

  const subs = el(doc, "section", "panel");
  subs.append(el(doc, "h2", undefined, "Subsystems"));
  if (report.subsystems.length === 0) subs.append(el(doc, "p", "hint", "No data-quality report from the alarm engine."));
  const subList = el(doc, "ul", "sh-list");
  for (const subsystem of report.subsystems) subList.append(subsystemRow(doc, subsystem));
  subs.append(subList);
  root.append(subs);

  const procs = el(doc, "section", "panel");
  procs.append(el(doc, "h2", undefined, "Processes"));
  const procList = el(doc, "ul", "sh-list");
  for (const process of report.processes) procList.append(processRow(doc, process));
  procs.append(procList);
  root.append(procs);

  const drawer = el(doc, "details", "panel sh-drawer");
  drawer.append(el(doc, "summary", undefined, "Per-path details"));
  for (const subsystem of report.subsystems) {
    if (subsystem.paths.length === 0) continue;
    drawer.append(el(doc, "h3", undefined, subsystem.label));
    const list = el(doc, "ul", "sh-paths");
    for (const path of subsystem.paths) list.append(pathLine(doc, path));
    drawer.append(list);
  }
  root.append(drawer);
  root.append(el(doc, "p", "hint", "Read only. Checked " + clockTime(report.generatedAt) + ". Values are SI inside the system and converted only for display."));
  return root;
}

export async function loadSystemHealth(page: HTMLElement, fetchImpl: FetchLike): Promise<"loaded" | "down"> {
  const doc = page.ownerDocument;
  const body = page.querySelector<HTMLElement>("[data-system-health-body]");
  if (!body) return "down";
  try {
    const response = await fetchImpl("/api/system-health");
    if (!response.ok) {
      body.replaceChildren(renderSystemHealth(doc, null, "The web server answered " + response.status + ". The alarms run on their own."));
      return "down";
    }
    body.replaceChildren(renderSystemHealth(doc, (await response.json()) as SystemHealth));
    return "loaded";
  } catch {
    body.replaceChildren(renderSystemHealth(doc, null));
    return "down";
  }
}

/** The page shell. It refreshes every intervalMs while it is on screen. */
export function renderSystemHealthPage(options: { fetchImpl?: FetchLike; intervalMs?: number; autoload?: boolean } = {}): HTMLElement {
  const page = document.createElement("div");
  page.className = "system-health";
  page.id = "system-health";
  const title = el(document, "h1", "sh-title", "System health");
  const body = el(document, "div");
  body.dataset.systemHealthBody = "";
  body.append(el(document, "p", "hint", "Checking..."));
  const refresh = el(document, "button", "mini", "Refresh");
  refresh.type = "button";
  refresh.id = "system-health-refresh";
  const fetchImpl = options.fetchImpl ?? (typeof fetch === "function" ? (fetch as unknown as FetchLike) : undefined);
  refresh.addEventListener("click", () => {
    if (fetchImpl) void loadSystemHealth(page, fetchImpl);
  });
  page.append(title, body, refresh);
  if (options.autoload !== false && fetchImpl) {
    void loadSystemHealth(page, fetchImpl);
    const timer = setInterval(() => {
      if (!page.isConnected) return;
      void loadSystemHealth(page, fetchImpl);
    }, options.intervalMs ?? 5000);
    (timer as { unref?: () => void }).unref?.();
  }
  return page;
}
