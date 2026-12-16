/**
 * Chart pack manager dialog — installed packs, catalog gaps, inbox install.
 * Download only when the shore catalog has a URL; otherwise points at the inbox drop.
 */
import {
  fetchChartCatalogStatus, type ChartPackCatalogEntry, type ChartPackInfo,
} from "./sail-map-packs";

export type ChartInboxItem = { name: string; kind: "dir" | "zip"; id: string | null };

export type ChartInstallResult = {
  action: string;
  installed?: ChartPackInfo[];
  errors?: { name?: string; error: string }[];
  skipped?: string[];
  packs?: ChartPackInfo[];
  error?: string;
  id?: string;
};

export type ChartFetchList<T> = { online: boolean; items: T };

export async function fetchInstalledPacks(fetchImpl: typeof fetch = fetch): Promise<ChartPackInfo[]> {
  return (await fetchInstalledPacksStatus(fetchImpl)).items;
}

export async function fetchInstalledPacksStatus(
  fetchImpl: typeof fetch = fetch,
): Promise<ChartFetchList<ChartPackInfo[]>> {
  try {
    const response = await fetchImpl("/charts");
    if (!response.ok) return { online: false, items: [] };
    const json = await response.json();
    return { online: true, items: Array.isArray(json) ? json as ChartPackInfo[] : [] };
  } catch {
    return { online: false, items: [] };
  }
}

export async function fetchChartInbox(fetchImpl: typeof fetch = fetch): Promise<ChartInboxItem[]> {
  return (await fetchChartInboxStatus(fetchImpl)).items;
}

export async function fetchChartInboxStatus(
  fetchImpl: typeof fetch = fetch,
): Promise<ChartFetchList<ChartInboxItem[]>> {
  try {
    const response = await fetchImpl("/charts/inbox");
    if (!response.ok) return { online: false, items: [] };
    const json = await response.json() as { items?: ChartInboxItem[] };
    return { online: true, items: Array.isArray(json.items) ? json.items : [] };
  } catch {
    return { online: false, items: [] };
  }
}

export async function postChartInstall(
  body: { action: "inbox" | "download"; id?: string; url?: string; replace?: boolean },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  onProgress?: (text: string) => void,
): Promise<ChartInstallResult> {
  const response = await fetchImpl("/charts/install", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const ctype = response.headers.get("content-type") || "";
  if (ctype.includes("ndjson") && response.body) {
    return readInstallNdjson(response, onProgress);
  }
  let json: ChartInstallResult = { action: body.action };
  try {
    json = await response.json() as ChartInstallResult;
  } catch {
    json = { action: body.action, error: response.ok ? "Empty response" : `HTTP ${response.status}` };
  }
  if (!response.ok && !json.error) {
    json.error = `HTTP ${response.status}`;
  }
  return json;
}

async function readInstallNdjson(
  response: Response,
  onProgress?: (text: string) => void,
): Promise<ChartInstallResult> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let final: ChartInstallResult = { action: "download" };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        continue;
      }
      const type = String(event.type ?? "");
      if (type === "progress") {
        const received = Number(event.received) || 0;
        const total = Number(event.total) || 0;
        onProgress?.(formatProgress(received, total));
      } else if (type === "verified") {
        onProgress?.("Checksum verified…");
      } else if (type === "installing") {
        onProgress?.("Installing…");
      } else if (type === "start") {
        onProgress?.("Downloading…");
      } else if (type === "error") {
        final = { action: "download", error: String(event.error ?? "Download failed"), id: event.id as string | undefined };
      } else if (type === "done") {
        final = {
          action: "download",
          id: event.id as string | undefined,
          installed: event.installed as ChartPackInfo[] | undefined,
          errors: event.errors as ChartInstallResult["errors"],
          skipped: event.skipped as string[] | undefined,
          packs: event.packs as ChartPackInfo[] | undefined,
          error: event.error as string | undefined,
        };
      }
    }
  }
  return final;
}

export function formatProgress(received: number, total: number): string {
  const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);
  if (total > 0) {
    const pct = Math.min(100, Math.round((received / total) * 100));
    return `Downloading ${mb(received)} / ${mb(total)} MB (${pct}%)`;
  }
  return `Downloading ${mb(received)} MB…`;
}

export type ChartPacksPanelDeps = {
  fetchImpl?: typeof fetch;
  onInstalled?: (packs: ChartPackInfo[]) => void;
  /** Optional: bbox tip for which catalog packs matter for the current view. */
  viewMissing?: () => ChartPackCatalogEntry[];
};

/**
 * Modal listing installed / available / inbox packs with explicit install actions.
 */
export function openChartPacksPanel(doc: Document = document, deps: ChartPacksPanelDeps = {}): HTMLDialogElement {
  const fetchImpl = deps.fetchImpl ?? fetch;
  let existing = doc.querySelector<HTMLDialogElement>("dialog.chart-packs-panel");
  if (existing) {
    void refresh(existing);
    showDialog(existing);
    return existing;
  }

  const dialog = doc.createElement("dialog");
  dialog.className = "chart-packs-panel";
  dialog.setAttribute("aria-label", "Chart packs");
  dialog.innerHTML = [
    "<h2>Chart packs</h2>",
    '<p class="chart-packs-lead">Region context for the map only. <strong>Never use for navigation.</strong> Attribution stays with each pack. Downloads are explicit — nothing pulls on its own.</p>',
    '<p class="chart-packs-offline" hidden></p>',
    '<p class="chart-packs-status" role="status"></p>',
    '<section class="chart-packs-section" data-section="installed"><h3>Installed</h3><ul></ul></section>',
    '<section class="chart-packs-section" data-section="catalog"><h3>Available</h3><ul></ul></section>',
    '<section class="chart-packs-section" data-section="inbox"><h3>Inbox</h3><ul></ul></section>',
    '<p class="chart-packs-hint">Drop a pack folder or <code>name.zip</code> into <code>data/charts/inbox/</code>, or publish zips to <code>data/charts/artifacts/</code> and use Download. Never use for navigation.</p>',
    '<div class="dialog-actions">',
    '<button type="button" class="action" data-act="inbox">Install from inbox</button>',
    '<button type="button" class="action secondary" data-act="refresh">Refresh</button>',
    '<button type="button" class="action secondary" data-act="close">Close</button>',
    "</div>",
  ].join("");
  doc.body.append(dialog);

  const status = dialog.querySelector<HTMLElement>(".chart-packs-status")!;
  const offlineNote = dialog.querySelector<HTMLElement>(".chart-packs-offline")!;
  let abort: AbortController | undefined;
  let busy = false;
  let chartsOnline = true;
  let catalogOnline = true;

  function setStatus(text: string) {
    status.textContent = text;
  }

  dialog.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
    if (!button || button.disabled) return;
    const act = button.dataset.act;
    if (act === "close") {
      abort?.abort();
      dialog.close();
      return;
    }
    if (act === "refresh") {
      void refresh(dialog);
      return;
    }
    if (act === "inbox") {
      void runInstall({ action: "inbox" });
      return;
    }
    if (act === "download") {
      if (!catalogOnline) {
        setStatus("Catalog unreachable — use inbox drop while offline.");
        return;
      }
      const id = button.dataset.id;
      if (!id) return;
      const approx = button.dataset.mb;
      const label = approx ? `${id} (~${approx} MB)` : id;
      if (!doc.defaultView?.confirm(`Download chart pack ${label} over the current link?`)) return;
      void runInstall({ action: "download", id });
      return;
    }
    if (act === "cancel") {
      abort?.abort();
      setStatus("Cancelling…");
    }
  });

  async function runInstall(body: { action: "inbox" | "download"; id?: string }) {
    if (busy) return;
    busy = true;
    abort = new AbortController();
    setBusy(true, body.action === "download" ? "Downloading…" : "Installing from inbox…");
    try {
      const result = await postChartInstall(body, fetchImpl, abort.signal, setStatus);
      if (result.error && !(result.installed?.length)) {
        setStatus(result.error);
      } else {
        const names = (result.installed ?? []).map(p => p.name || p.id).join(", ");
        const errs = (result.errors ?? []).map(e => e.error).join("; ");
        setStatus(
          (names ? `Installed: ${names}.` : "No new packs.") +
          (errs ? ` ${errs}` : "") +
          (result.skipped?.length ? ` ${result.skipped.join(" ")}` : ""),
        );
        if (result.packs) deps.onInstalled?.(result.packs);
      }
      await refresh(dialog, false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Install failed";
      setStatus(/abort/i.test(message) ? "Download cancelled" : message);
    } finally {
      busy = false;
      setBusy(false);
      abort = undefined;
    }
  }

  function setBusy(on: boolean, message?: string) {
    for (const button of dialog.querySelectorAll<HTMLButtonElement>("button[data-act]")) {
      if (button.dataset.act === "close") continue;
      if (button.dataset.act === "cancel") {
        button.hidden = !on;
        button.disabled = false;
        continue;
      }
      button.disabled = on;
    }
    if (on && message) setStatus(message);
  }

  const actions = dialog.querySelector(".dialog-actions")!;
  const cancel = doc.createElement("button");
  cancel.type = "button";
  cancel.className = "action secondary";
  cancel.dataset.act = "cancel";
  cancel.textContent = "Cancel";
  cancel.hidden = true;
  actions.insertBefore(cancel, actions.querySelector('[data-act="close"]'));

  async function refresh(root: HTMLDialogElement, announce = true) {
    if (announce) setStatus("Loading…");
    const [installed, catalog, inbox] = await Promise.all([
      fetchInstalledPacksStatus(fetchImpl),
      fetchChartCatalogStatus(fetchImpl),
      fetchChartInboxStatus(fetchImpl),
    ]);
    chartsOnline = installed.online;
    catalogOnline = catalog.online;
    const packs = installed.items;
    const installedIds = new Set(packs.map(p => p.id));
    const missingHint = new Set((deps.viewMissing?.() ?? []).map(p => p.id));

    offlineNote.hidden = chartsOnline && catalogOnline;
    if (!chartsOnline && !catalogOnline) {
      offlineNote.textContent = "Charts service unreachable. Installed map tiles already on the boat still work if the map loaded them earlier.";
    } else if (!catalogOnline) {
      offlineNote.textContent = "Catalog unreachable — downloads unavailable. Installed packs and inbox install still work.";
    } else if (!chartsOnline) {
      offlineNote.textContent = "Could not list installed packs. Try Refresh after the boat server is up.";
    } else {
      offlineNote.textContent = "";
    }

    fillList(root, "installed", packs.length
      ? packs.map(p => ({
        title: p.name,
        meta: `${p.id} · ${p.attribution || "attribution missing"}`,
        note: "Not for navigation",
      }))
      : [{ title: "None", meta: "Map shows a plain background until a pack is installed." }]);

    if (!catalogOnline) {
      fillList(root, "catalog", [{
        title: "Catalog offline",
        meta: "Download disabled until /charts/catalog is reachable.",
      }]);
    } else {
      const available = catalog.data.packs.filter(p => !installedIds.has(p.id));
      fillList(root, "catalog", available.length
        ? available.map(p => ({
          title: p.name + (missingHint.has(p.id) ? " · covers this view" : ""),
          meta: `${p.id} · ~${p.approxMb} MB · ${p.licence}` + (p.sha256 ? " · checksum" : ""),
          action: p.downloadUrl
            ? { act: "download", id: p.id, mb: String(p.approxMb), label: "Download" }
            : undefined,
          note: !p.downloadUrl
            ? "No URL yet — use inbox drop"
            : p.downloadUrl.startsWith("/charts/artifacts/")
              ? (p.sha256
                ? "Local boat artifact (checksum required)"
                : "Local boat artifact — add sha256 after packaging")
              : (p.sha256 ? undefined : "Published URL without checksum — verify on shore before trusting"),
        }))
        : [{ title: "All catalogued packs are installed (or catalog empty)", meta: "" }]);
    }

    fillList(root, "inbox", inbox.online
      ? (inbox.items.length
        ? inbox.items.map(item => ({
          title: item.name,
          meta: `${item.kind}${item.id ? ` · id ${item.id}` : " · invalid id"}`,
        }))
        : [{ title: "Empty", meta: "data/charts/inbox/" }])
      : [{ title: "Inbox unreachable", meta: "Boat charts service offline" }]);

    const inboxBtn = root.querySelector<HTMLButtonElement>('button[data-act="inbox"]');
    if (inboxBtn && !busy) inboxBtn.disabled = !inbox.online;

    if (announce) setStatus("");
  }

  void refresh(dialog);
  showDialog(dialog);
  return dialog;
}

function showDialog(dialog: HTMLDialogElement) {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else {
    dialog.open = true;
    dialog.setAttribute("open", "");
  }
}

type ListRow = {
  title: string;
  meta: string;
  note?: string;
  action?: { act: string; id: string; mb?: string; label: string };
};

function fillList(root: HTMLElement, section: string, rows: ListRow[]) {
  const ul = root.querySelector(`[data-section="${section}"] ul`);
  if (!ul) return;
  ul.replaceChildren();
  for (const row of rows) {
    const li = root.ownerDocument!.createElement("li");
    const title = root.ownerDocument!.createElement("div");
    title.className = "chart-packs-title";
    title.textContent = row.title;
    li.append(title);
    if (row.meta) {
      const meta = root.ownerDocument!.createElement("div");
      meta.className = "chart-packs-meta";
      meta.textContent = row.meta;
      li.append(meta);
    }
    if (row.note) {
      const note = root.ownerDocument!.createElement("div");
      note.className = "chart-packs-note";
      note.textContent = row.note;
      li.append(note);
    }
    if (row.action) {
      const button = root.ownerDocument!.createElement("button");
      button.type = "button";
      button.className = "action";
      button.dataset.act = row.action.act;
      button.dataset.id = row.action.id;
      if (row.action.mb) button.dataset.mb = row.action.mb;
      button.textContent = row.action.label;
      li.append(button);
    }
    ul.append(li);
  }
}
