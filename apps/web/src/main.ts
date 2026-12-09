import {
  defaultLayout,
  loadLayout,
  type Layout,
  type TemplateId,
} from "@sailboat/layout";
import { registerSW } from "virtual:pwa-register";
import { DEFAULT_AIS_LIMITS, type AisContact, type AisLimits } from "./ais";
import { CATALOG } from "./catalog";
import { paintHeader } from "./header";
import { HEADER_STALE_MS } from "./header-status";
import {
  addPage,
  addWidget,
  deletePage,
  movePage,
  moveWidget,
  removeWidget,
  renamePage,
  setColumns,
  setTemplate,
  setWidgetBinding,
  setWidgetHeader,
} from "./layout-edit";
import { connectSignalk, flattenSignalk, type LinkStatus } from "./signalk";
import { pagesForDevice, renderNav, renderPage, updateLive, type ScreenModel, type ScreenReading } from "./screen";

registerSW({ immediate: true });

type BoatState = {
  boat: { builder: string; model: string };
  simulated: boolean;
  signalkConnected: boolean;
  paths?: Record<string, string | undefined>;
  house?: { soc?: string; voltage?: string | null };
  staleAfterS?: number;
  ais?: AisLimits;
  units?: { speed: "kn" | "m/s"; depth: "m" | "ft" };
  depthReference?: "belowTransducer" | "belowSurface";
  alarms: { id: string; severity: string; message: string; acknowledged: boolean }[];
  anchor: ScreenModel["anchor"];
  notifications: { message: string; at: string }[];
  maxRode_m?: number | null;
};

const LOCAL_KEY = "sailboat-layout";
const HISTORY_KEY = "sailboat-layout-history";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing #app");

const live = new Map<string, ScreenReading>();
const aisTargets = new Map<string, AisContact>();
let boat: BoatState | null = null;
let link: LinkStatus = "reconnecting";
let apiOnline = false;
let anchorError = "";
let layout: Layout = defaultLayout();
let saved: Layout = layout;
let undo: Layout[] = [];
let editing = false;
let returnPageId = "now";
let activePageId = "now";
let appNight = false;
let builtKey = "";
let pendingSlot = "list";

try {
  appNight = localStorage.getItem("sailboat-theme") === "night";
} catch {
  appNight = false;
}

app.innerHTML = `
  <header>
    <div class="brand">
      <p class="eyebrow">Sailboat OS</p>
      <h1 id="boat-name">Connecting</h1>
    </div>
    <div id="status-strip" class="status-strip" aria-label="Boat status">
      <button type="button" id="header-alarms" class="chip chip-alarms" data-open-page="alarms" data-active="false" aria-label="No active alarms">
        <span class="k"><span class="long">Alarms</span><span class="short">Alm</span></span>
        <strong id="header-alarm-count">0</strong>
      </button>
      <span class="chip">
        <span class="k"><span class="long">House</span><span class="short">H</span></span>
        <strong id="header-soc" class="is-stale">--</strong>
      </span>
      <span class="chip">
        <span class="k">Pos</span>
        <strong id="header-position" class="is-stale">--</strong>
      </span>
      <span class="chip" id="header-wind">
        <span class="k" id="header-wind-speed-label">AWS</span>
        <strong id="header-wind-speed" class="is-stale">--</strong>
      </span>
    </div>
    <div class="header-actions">
      <button type="button" id="night-toggle" class="night" aria-pressed="false">Night</button>
      <button type="button" id="manage-toggle" class="icon-button" aria-label="Manage" aria-pressed="false">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
          <rect x="14" y="3" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
          <rect x="3" y="14" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
          <rect x="14" y="14" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
        </svg>
      </button>
      <p id="link-status" class="status">Looking for the boat</p>
    </div>
  </header>
  <p id="sim-banner" class="banner" hidden></p>
  <p class="safety">Watch only. This app does not steer, start the engine, or run pumps.</p>
  <div id="edit-bar" class="edit-bar" hidden></div>
  <div id="page-root"></div>
  <nav id="page-nav"></nav>
  <dialog id="catalog-dialog">
    <input id="catalog-search" placeholder="Search widgets" aria-label="Search widgets" />
    <div id="catalog-results"></div>
    <button type="button" id="catalog-close" class="action secondary">Close</button>
  </dialog>
  <dialog id="binding-dialog">
    <label>Signal K path <input id="binding-path" list="path-list" /></label>
    <datalist id="path-list"></datalist>
    <div class="dialog-actions">
      <button type="button" id="binding-save" class="action">Use path</button>
      <button type="button" id="binding-close" class="action secondary">Close</button>
    </div>
  </dialog>
`;

const pageRoot = byId<HTMLElement>("page-root");
const editBar = byId<HTMLElement>("edit-bar");
const nav = byId<HTMLElement>("page-nav");

document.documentElement.dataset.theme = appNight ? "night" : "day";
byId<HTMLButtonElement>("night-toggle").setAttribute("aria-pressed", appNight ? "true" : "false");
byId<HTMLButtonElement>("night-toggle").textContent = appNight ? "Day" : "Night";
syncManageButton();

app.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const pageButton = target.closest<HTMLButtonElement>("nav button[data-page], button[data-open-page]");
  const nextPage = pageButton?.dataset.page ?? pageButton?.dataset.openPage;
  if (nextPage) {
    activePageId = nextPage;
    builtKey = "";
    paint();
    return;
  }
  const ack = target.closest<HTMLButtonElement>("button[data-ack]");
  if (ack?.dataset.ack) void acknowledge(ack.dataset.ack);
  const add = target.closest<HTMLButtonElement>("button[data-add-widget]");
  if (add?.dataset.addWidget) openCatalog(add.dataset.addWidget);
  const remove = target.closest<HTMLButtonElement>("button[data-remove-widget]");
  if (remove?.dataset.removeWidget) changeLayout(removeWidget(layout, activePageId, remove.dataset.removeWidget));
  const move = target.closest<HTMLButtonElement>("button[data-move-widget]");
  if (move?.dataset.moveWidget && move.dataset.moveSlot) {
    changeLayout(moveWidget(layout, activePageId, move.dataset.moveWidget, move.dataset.moveSlot));
  }
  const bind = target.closest<HTMLButtonElement>("button[data-bind-widget]");
  if (bind?.dataset.bindWidget) openBinding(bind.dataset.bindWidget);
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.dataset.headerWidget) return;
  changeLayout(setWidgetHeader(layout, activePageId, target.dataset.headerWidget, target.value));
});

app.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== "anchor-form") return;
  event.preventDefault();
  void setAnchor();
});

byId("manage-toggle").addEventListener("click", () => {
  if (editing) {
    leaveManage();
    return;
  }
  returnPageId = activePageId;
  editing = true;
  undo = [];
  builtKey = "";
  paint();
});
byId("night-toggle").addEventListener("click", () => {
  appNight = !appNight;
  document.documentElement.dataset.theme = appNight ? "night" : "day";
  byId<HTMLButtonElement>("night-toggle").textContent = appNight ? "Day" : "Night";
  byId<HTMLButtonElement>("night-toggle").setAttribute("aria-pressed", appNight ? "true" : "false");
  try {
    localStorage.setItem("sailboat-theme", appNight ? "night" : "day");
  } catch {
    // The theme still applies for this visit.
  }
  builtKey = "";
  paint();
});
pageRoot.addEventListener("click", (event) => {
  const target = event.target;
  if (target instanceof HTMLButtonElement && target.id === "clear-anchor") void clearAnchor();
});
byId("catalog-close").addEventListener("click", () => byId<HTMLDialogElement>("catalog-dialog").close());
byId<HTMLInputElement>("catalog-search").addEventListener("input", renderCatalog);
byId("binding-close").addEventListener("click", () => byId<HTMLDialogElement>("binding-dialog").close());
byId("binding-save").addEventListener("click", () => {
  const widgetId = byId<HTMLInputElement>("binding-path").dataset.widget ?? "";
  const path = byId<HTMLInputElement>("binding-path").value.trim();
  changeLayout(setWidgetBinding(layout, activePageId, widgetId, path, undefined));
  byId<HTMLDialogElement>("binding-dialog").close();
});

window.addEventListener("resize", () => {
  builtKey = "";
  paint();
});

void boot();

async function boot(): Promise<void> {
  layout = await loadStoredLayout();
  saved = structuredClone(layout);
  void refreshState();
  void seedSignalk();
  listenForState();
  connectSignalk(
    (path, value, context) => {
      if (!context || context === "vessels.self") remember(path, value);
      else rememberTarget(context, path, value);
      paint();
    },
    (status) => {
      link = status;
      paintStatus();
    },
  );
  setInterval(() => {
    if (!apiOnline) void refreshState();
    else paint();
  }, 1000);
}

function paint(): void {
  syncManageButton();
  paintStatus();
  const pages = pagesForDevice(layout);
  if (!layout.pages.some((page) => page.id === activePageId)) activePageId = pages[0]?.id ?? "now";
  renderNav(nav, pages, activePageId, boat?.alarms.filter((alarm) => !alarm.acknowledged).length ?? 0);
  const key = JSON.stringify({
    layout,
    editing,
    activePageId,
    appNight,
    width: layoutWidthBand(window.innerWidth),
    anchorSet: boat?.anchor?.set ?? false,
  });
  if (key !== builtKey) {
    builtKey = key;
    renderPage(pageRoot, model());
    const rode = document.getElementById("rode");
    if (rode instanceof HTMLInputElement && boat?.anchor?.rodeOut_m) rode.value = String(boat.anchor.rodeOut_m);
  }
  updateLive(pageRoot, model());
  paintHeaderStrip();
  paintEditBar();
}

function layoutWidthBand(width: number): number {
  if (width < 640) return 0;
  if (width < 800) return 1;
  if (width < 1200) return 2;
  return 3;
}

function paintHeaderStrip(): void {
  const paths = boat?.paths ?? {};
  paintHeader({
    now: Date.now(),
    staleAfterMs: (boat?.staleAfterS ?? HEADER_STALE_MS / 1000) * 1000,
    speedUnit: boat?.units?.speed ?? "kn",
    alarms: boat?.alarms ?? [],
    readings: live,
    paths: {
      position: paths.position,
      soc: boat?.house?.soc ?? paths.houseSoc,
      awa: paths.awa,
      aws: paths.aws,
      tws: paths.tws,
      stw: paths.stw,
    },
  });
}

function model(): ScreenModel {
  return {
    layout,
    editing,
    activePageId,
    width: window.innerWidth,
    now: Date.now(),
    appNight,
    units: { speed: boat?.units?.speed ?? "kn", depth: boat?.units?.depth ?? "m" },
    depthReference: boat?.depthReference ?? "belowTransducer",
    paths: boat?.paths ?? {},
    readings: live,
    alarms: boat?.alarms ?? [],
    notices: boat?.notifications ?? [],
    anchor: boat?.anchor ?? null,
    ais: [...aisTargets.values()],
    aisLimits: boat?.ais ?? DEFAULT_AIS_LIMITS,
  };
}

function paintStatus(): void {
  const status = byId("link-status");
  if (!apiOnline) {
    status.textContent = "Alarm service offline";
    status.className = "status bad";
  } else if (!boat?.signalkConnected || link !== "live") {
    status.textContent = "Signal K reconnecting";
    status.className = "status bad";
  } else {
    status.textContent = "Signal K live";
    status.className = "status live";
  }
  if (boat) byId("boat-name").textContent = `${boat.boat.builder} ${boat.boat.model}`;
  const banner = byId("sim-banner");
  if (boat?.simulated) {
    banner.hidden = false;
    banner.textContent = "Simulated data. This is the fake boat, not a live fix.";
  } else banner.hidden = true;
}

function paintEditBar(): void {
  editBar.hidden = !editing;
  if (!editing) {
    editBar.replaceChildren();
    return;
  }
  if (editBar.childElementCount > 0 && document.activeElement && editBar.contains(document.activeElement)) return;
  const page = layout.pages.find((item) => item.id === activePageId);
  editBar.replaceChildren();
  const title = document.createElement("p");
  title.className = "eyebrow";
  title.textContent = "Manage";
  const row = document.createElement("div");
  row.className = "edit-row";
  row.append(
    labeled("Page", pageSelect(page?.id ?? "")),
    button("Add page", () => {
      const name = window.prompt("Page name", "Page");
      if (!name) return;
      const next = addPage(layout, name);
      const created = next.pages[next.pages.length - 1];
      changeLayout(next);
      if (created) activePageId = created.id;
    }),
    button("Rename", () => {
      const name = window.prompt("Page name", page?.name ?? "");
      if (!name) return;
      changeLayout(renamePage(layout, activePageId, name));
    }),
    button("Up", () => changeLayout(movePage(layout, activePageId, -1))),
    button("Down", () => changeLayout(movePage(layout, activePageId, 1))),
    button("Delete", () => {
      if (!window.confirm("Delete this page?")) return;
      changeLayout(deletePage(layout, activePageId));
    }),
  );
  const row2 = document.createElement("div");
  row2.className = "edit-row";
  const template = document.createElement("select");
  template.ariaLabel = "Template";
  for (const name of ["dashboard", "grid"] as const) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name === "dashboard" ? "Dashboard" : "Grid";
    if (page?.template === name) option.selected = true;
    template.append(option);
  }
  template.addEventListener("change", () => changeLayout(setTemplate(layout, activePageId, template.value as TemplateId)));
  const columns = document.createElement("select");
  columns.ariaLabel = "Columns per row";
  for (const count of [1, 2, 3, 4, 5, 6] as const) {
    const option = document.createElement("option");
    option.value = String(count);
    option.textContent = String(count);
    if (page?.columns === count) option.selected = true;
    columns.append(option);
  }
  columns.addEventListener("change", () =>
    changeLayout(setColumns(layout, activePageId, Number(columns.value) as 1 | 2 | 3 | 4 | 5 | 6)),
  );
  const columnsLabel = document.createElement("label");
  columnsLabel.append(document.createTextNode("Columns per row "), columns);
  const columnsHint = document.createElement("span");
  columnsHint.className = "hint";
  columnsHint.textContent = "Phone uses at most 2. Tablet uses at most 3. 1 is one full-width widget per row.";
  row2.append(template, columnsLabel, columnsHint);
  const row3 = document.createElement("div");
  row3.className = "edit-row";
  row3.append(
    button("Done", leaveManage),
    button("Undo", () => {
      const previous = undo.pop();
      if (!previous) return;
      layout = previous;
      builtKey = "";
      paint();
    }),
    button("Save", () => void persist(layout)),
    button("Roll back", () => void rollback()),
    button("Export", exportLayout),
    button("Import", importLayout),
  );
  editBar.append(title, row, row2, row3);
}

function changeLayout(next: Layout): void {
  undo.push(structuredClone(layout));
  layout = next;
  builtKey = "";
  paint();
}

function openCatalog(slot: string): void {
  pendingSlot = slot;
  byId<HTMLInputElement>("catalog-search").value = "";
  renderCatalog();
  byId<HTMLDialogElement>("catalog-dialog").showModal();
}

function renderCatalog(): void {
  const query = byId<HTMLInputElement>("catalog-search").value.trim().toLowerCase();
  const results = byId("catalog-results");
  results.replaceChildren();
  for (const entry of CATALOG) {
    if (query && !`${entry.title} ${entry.type} ${entry.group}`.toLowerCase().includes(query)) continue;
    const row = document.createElement("button");
    row.type = "button";
    row.className = "catalog-item";
    row.disabled = !entry.implemented;
    const name = document.createElement("strong");
    name.textContent = entry.title;
    const meta = document.createElement("span");
    const marks: string[] = [entry.compound ? "Compound" : entry.group];
    if (!entry.implemented) marks.push("Coming later");
    meta.textContent = marks.join(" · ");
    row.append(name, meta);
    if (entry.implemented) {
      row.addEventListener("click", () => {
        changeLayout(addWidget(layout, activePageId, pendingSlot, entry.type, entry.title));
        byId<HTMLDialogElement>("catalog-dialog").close();
      });
    }
    results.append(row);
  }
}

function openBinding(widgetId: string): void {
  const input = byId<HTMLInputElement>("binding-path");
  input.dataset.widget = widgetId;
  const page = layout.pages.find((item) => item.id === activePageId);
  const widget = page ? Object.values(page.slots).flat().find((item) => item.id === widgetId) : undefined;
  if (!widget || widget.kind !== "simple") return;
  input.value = widget.bindings[0]?.paths[0] ?? "";
  const list = byId("path-list");
  list.replaceChildren();
  for (const path of [...live.keys()].sort()) {
    const option = document.createElement("option");
    option.value = path;
    list.append(option);
  }
  byId<HTMLDialogElement>("binding-dialog").showModal();
}

async function persist(next: Layout): Promise<void> {
  saved = structuredClone(next);
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
    const history = readHistory();
    history.unshift({ id: String(Date.now()), savedAt: new Date().toISOString(), layout: next });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 20)));
  } catch {
    // The server copy can still succeed.
  }
  try {
    const response = await fetch("/api/layout", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ layout: next }),
    });
    if (!response.ok) anchorError = "Could not save the layout on the boat.";
  } catch {
    anchorError = "Saved on this phone. The boat server was unreachable.";
  }
}

async function rollback(): Promise<void> {
  try {
    const response = await fetch("/api/layout");
    if (response.ok) {
      const body = (await response.json()) as { history?: { id: string; savedAt: string }[] };
      const latest = body.history?.[0];
      if (latest) {
        const restored = await fetch("/api/layout/rollback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: latest.id }),
        });
        if (restored.ok) {
          const payload = (await restored.json()) as { layout?: unknown };
          const loaded = loadLayout(payload.layout);
          layout = loaded.layout;
          builtKey = "";
          paint();
          return;
        }
      }
    }
  } catch {
    // Fall through to the phone history.
  }
  const history = readHistory();
  const previous = history[1] ?? history[0];
  if (!previous) return;
  const loaded = loadLayout(previous.layout);
  layout = loaded.layout;
  builtKey = "";
  paint();
}

function exportLayout(): void {
  const blob = new Blob([JSON.stringify(layout, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "sailboat-layout.json";
  link.click();
  URL.revokeObjectURL(url);
}

function importLayout(): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      const loaded = loadLayout(JSON.parse(text));
      if (loaded.fallback) {
        window.alert(loaded.error || "That layout file is not valid. The current pages were kept.");
        return;
      }
      changeLayout(loaded.layout);
    }).catch(() => window.alert("That file is not JSON. The current pages were kept."));
  });
  input.click();
}

async function loadStoredLayout(): Promise<Layout> {
  try {
    const response = await fetch("/api/layout");
    if (response.ok) {
      const body = (await response.json()) as { layout?: unknown };
      if (body.layout) {
        const loaded = loadLayout(body.layout);
        if (!loaded.fallback) return loaded.layout;
      }
    }
  } catch {
    // The phone cache is next.
  }
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      const loaded = loadLayout(JSON.parse(raw));
      if (!loaded.fallback) return loaded.layout;
    }
  } catch {
    // The built-in pages are next.
  }
  return defaultLayout();
}

function readHistory(): { id: string; savedAt: string; layout: unknown }[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]") as { id: string; savedAt: string; layout: unknown }[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function syncManageButton(): void {
  byId<HTMLButtonElement>("manage-toggle").setAttribute("aria-pressed", editing ? "true" : "false");
}

function leaveManage(): void {
  editing = false;
  if (layout.pages.some((page) => page.id === returnPageId)) activePageId = returnPageId;
  builtKey = "";
  paint();
}

function rememberTarget(context: string, path: string, value: unknown): void {
  const mmsi = context.match(/^vessels\.urn:mrn:imo:mmsi:(\d+)$/)?.[1];
  if (!mmsi) return;
  const current = aisTargets.get(context) ?? { id: context, mmsi, updatedAt: Date.now() };
  current.updatedAt = Date.now();
  if (mmsi) current.mmsi = mmsi;
  if (path === "name" && typeof value === "string") current.name = value;
  if (path === "mmsi" && (typeof value === "string" || typeof value === "number")) current.mmsi = String(value);
  if (path === "navigation.position" && value && typeof value === "object") {
    const position = value as { latitude?: unknown; longitude?: unknown };
    if (typeof position.latitude === "number") current.latitude = position.latitude;
    if (typeof position.longitude === "number") current.longitude = position.longitude;
  }
  if (path === "navigation.courseOverGroundTrue" && typeof value === "number") current.cogRad = value;
  if (path === "navigation.speedOverGround" && typeof value === "number") current.sogMps = value;
  aisTargets.set(context, current);
}

function remember(path: string, value: unknown): void {
  const now = Date.now();
  const previous = live.get(path);
  const prior = previous?.history ?? [];
  const history = previous ? [{ value: previous.value, at: previous.at }, ...prior].slice(0, 180) : [];
  live.set(path, { value, at: now, history });
}

async function refreshState(): Promise<void> {
  try {
    const response = await fetch("/api/state");
    if (!response.ok) throw new Error(String(response.status));
    boat = (await response.json()) as BoatState;
    apiOnline = true;
  } catch {
    apiOnline = false;
  }
  paint();
}

async function acknowledge(id: string): Promise<void> {
  await fetch(`/api/alarms/${encodeURIComponent(id)}/acknowledge`, { method: "POST" });
  await refreshState();
}

async function setAnchor(): Promise<void> {
  const position = asPosition(live.get(boat?.paths?.position ?? "navigation.position")?.value);
  const rode = document.getElementById("rode");
  const rodeOut = rode instanceof HTMLInputElement ? Number(rode.value) : Number.NaN;
  const error = document.getElementById("anchor-error");
  if (!position) {
    if (error) error.textContent = "No GPS fix to mark as the drop.";
    return;
  }
  if (!Number.isFinite(rodeOut) || rodeOut <= 0) {
    if (error) error.textContent = "Enter how much rode is out, in meters.";
    return;
  }
  const response = await fetch("/api/anchor", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ latitude: position.latitude, longitude: position.longitude, rodeOut_m: rodeOut }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (error) error.textContent = body?.error ?? "Could not set the anchor watch.";
    return;
  }
  if (error) error.textContent = "";
  await refreshState();
}

async function clearAnchor(): Promise<void> {
  await fetch("/api/anchor", { method: "DELETE" });
  await refreshState();
}

function applyTree(tree: unknown): void {
  for (const [path, value] of Object.entries(flattenSignalk(tree))) remember(path, value);
  paint();
}

async function seedSignalk(): Promise<void> {
  try {
    const response = await fetch("/signalk/v1/api/vessels/self");
    if (!response.ok) return;
    applyTree(await response.json());
  } catch {
    // The stream fills values once Signal K is up.
  }
}

function listenForState(): void {
  const source = new EventSource("/api/events");
  source.addEventListener("state", (event) => {
    if (!(event instanceof MessageEvent)) return;
    try {
      boat = JSON.parse(event.data) as BoatState;
      apiOnline = true;
      paint();
    } catch {
      apiOnline = false;
      paintStatus();
    }
  });
  source.onerror = () => {
    apiOnline = false;
    paintStatus();
  };
}

function pageSelect(selected: string): HTMLSelectElement {
  const select = document.createElement("select");
  select.ariaLabel = "Page";
  for (const page of [...layout.pages].sort((a, b) => a.order - b.order)) {
    const option = document.createElement("option");
    option.value = page.id;
    option.textContent = page.name;
    option.selected = page.id === selected;
    select.append(option);
  }
  select.addEventListener("change", () => {
    activePageId = select.value;
    builtKey = "";
    paint();
  });
  return select;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "mini";
  node.textContent = label;
  node.addEventListener("click", onClick);
  return node;
}

function labeled(text: string, control: HTMLElement): HTMLLabelElement {
  const label = document.createElement("label");
  label.append(document.createTextNode(text), control);
  return label;
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

function asPosition(value: unknown): { latitude: number; longitude: number } | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { latitude?: unknown; longitude?: unknown };
  if (typeof record.latitude !== "number" || typeof record.longitude !== "number") return null;
  return { latitude: record.latitude, longitude: record.longitude };
}
