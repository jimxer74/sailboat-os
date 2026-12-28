import {
  allowedDisplayUnits,
  defaultLayout,
  defaultRange,
  friendlyPathName,
  loadLayout,
  unitForPath,
  QUANTITY_UNITS,
  type ColumnsPerRow,
  type GenericSettings,
  type Layout,
  type QuantityUnit,
} from "@sailboat/layout";
import { registerSW } from "virtual:pwa-register";
import { DEFAULT_AIS_LIMITS, type AisContact, type AisLimits } from "./ais";
import { CATALOG } from "./catalog";
import { alarmBanner, noteAlarmTimes, type BannerAlarm } from "./alarm-banner";
import { paintLocalSound, paintSoundWarning, type LocalAlarmSound } from "./local-alarm-sound";
import { elementFromClick } from "./click-target";
import { paintConfigStatus, renderConfig } from "./config-view";
import { alarmedAisTargets, loadWindAis, saveWindAis, windAisFromInput } from "./wind-ais";
import { paintHeader } from "./header";
import { HEADER_STALE_MS } from "./header-status";
import { formatHeaderPoints, isHeaderPointId, loadHeaderPoints, moveHeaderPoint, toggleHeaderPoint, writeHeaderPoints, type HeaderPointId } from "./header-points";
import { CONFIG_PAGE, HOME_PAGE, VOYAGE_PAGE, VOYAGE_WIZARD_ML_PAGE, VOYAGE_WIZARD_PAGE, launcherItems, pageFromHash } from "./home";
import { renderVoyage } from "./voyage-view";
import "./voyage.css";
import { renderVoyageWizard } from "./voyage-wizard-view";
import { renderVoyageWizardMapLibre } from "./voyage-wizard-ml-view";
import "./voyage-wizard.css";
import "./voyage-weather-animation.css";
import { SYSTEM_HEALTH_PAGE, WATCHKEEPER_PAGE } from "./home";
import { renderSystemHealthPage } from "./system-health-view";
import { createWatchkeeperBridge, instantFromLive, mountWatchkeeper, watchkeeperViewKey } from "./watchkeeper-view";
import "./watchkeeper.css";
import { applyManageVisibility, manageButtonVisible, manageVisible } from "./manage-panel";
import { renderHome } from "./home-view";
import {
  addPage,
  addRow,
  addWidget,
  deletePage,
  deleteRow,
  movePage,
  moveRow,
  moveWidgetToRow,
  moveWidgetWithin,
  removeWidget,
  renamePage,
  setGenericConfig,
  setRowColumns,
  setWidgetHeader,
} from "./layout-edit";
import { browserAlarmPlayer, createAlarmSound } from "./alarm-sound";
import { boatBanner, connectSignalk, seedReadings, isOwnBoat, linkLabel, type LinkStatus } from "./signalk";
import {
  LOG_PAGE,
  draftBody,
  draftFromEntry,
  emptyDraft,
  renderLogbook,
  type LogDraft,
  type LogEntry,
  type LogMode,
} from "./logbook-view";
import { layoutWidthBand, pageRebuildOnResize, shouldReplacePage } from "./page-rebuild";
import { pagesForDevice, renderPage, updateLive, type ScreenModel, type ScreenReading } from "./screen";

const desktopWeather = document.documentElement.hasAttribute("data-desktop-weather");
if (!desktopWeather) registerSW({ immediate: true });

const alarmSound = createAlarmSound(browserAlarmPlayer());

type BoatState = {
  boat: { builder: string; model: string };
  simulated: boolean;
  signalkConnected: boolean;
  paths?: Record<string, string | undefined>;
  house?: {
    soc?: string;
    voltage?: string | null;
    current?: string | null;
    batteries?: { id: string; label: string; path: string }[];
  };
  staleAfterS?: number;
  /** The boat file's stream limit (alarms.stale.streamMaxAgeS). staleAfterS is the position limit. */
  streamStaleAfterS?: number;
  ais?: AisLimits;
  awa?: {
    enabled: boolean;
    minDeg: number;
    maxDeg: number;
    delayS: number;
    hysteresisDeg: number;
  };
  units?: { speed: "kn" | "m/s"; depth: "m" | "ft" };
  depthReference?: "belowTransducer" | "belowSurface";
  alarms: { id: string; severity: string; message: string; acknowledged: boolean; details?: Record<string, unknown> }[];
  /** Sound played by the alarm engine on the boat computer. */
  alarmSound?: LocalAlarmSound;
  windSpeedSettingsProblem?: boolean;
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
let linkOpenedAt: number | null = null;
let lastOwnDeltaAt: number | null = null;
let helloSelf: string | null = null;
let apiOnline = false;
let anchorError = "";
let layout: Layout = defaultLayout();
let saved: Layout = layout;
let undo: Layout[] = [];
let editing = false;
let returnPageId = HOME_PAGE;
let activePageId = HOME_PAGE;
let headerPoints: HeaderPointId[] = loadHeaderPoints();
const alarmSeen = new Map<string, number>();
let logEntries: LogEntry[] = [];
let logMode: LogMode = "list";
let logSelectedId: string | null = null;
let logDraft: LogDraft = emptyDraft();
let logError = "";
let logLoading = false;
let logLoaded = false;
let logBusy = false;
let logStamp = 0;
let appNight = false;
let builtKey = "";
let voyageView: HTMLElement | undefined;
let voyageWizardView: HTMLElement | undefined;
let plannerStatus: "loading" | "failed" | undefined;
let voyageWizardMlView: ReturnType<typeof renderVoyageWizardMapLibre> | undefined;
let systemHealthView: HTMLElement | undefined;
const watchkeeper = createWatchkeeperBridge();
let layoutBand = layoutWidthBand(window.innerWidth);
let deferredPaint = false;
let pendingSlot = "list";

try {
  appNight = localStorage.getItem("sailboat-theme") === "night";
} catch {
  appNight = false;
}

app.innerHTML = `
  <header>
    <button type="button" id="home-button" class="icon-button" aria-label="Home">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M4 11 12 4l8 7v9H4v-9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path>
      </svg>
    </button>
    <div id="status-strip" class="status-strip" aria-label="Boat status"></div>
    <div class="header-actions">
      <button type="button" id="configure-toggle" class="icon-button" aria-label="Configure" aria-pressed="false">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"></circle>
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>
        </svg>
      </button>
      <button type="button" id="manage-toggle" class="icon-button" aria-label="Manage" aria-pressed="false">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
          <rect x="14" y="3" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
          <rect x="3" y="14" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
          <rect x="14" y="14" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="2"></rect>
        </svg>
      </button>
    </div>
  </header>
  <div id="alarm-banner" class="alarm-banner" hidden>
    <button type="button" id="alarm-banner-open" class="alarm-banner-main" data-open-page="alarms">
      <span id="alarm-banner-severity"></span>
      <span id="alarm-banner-message"></span>
      <span id="alarm-banner-more"></span>
    </button>
    <button type="button" id="alarm-banner-ack" class="action">Acknowledge</button>
  </div>
  <p id="sound-warning" class="banner" role="status" hidden></p>
  <p id="link-banner" class="banner bad" hidden aria-live="assertive"></p>
  <div id="edit-bar" class="edit-bar" hidden></div>
  <div id="page-root"></div>
  <dialog id="catalog-dialog">
    <input id="catalog-search" placeholder="Search widgets" aria-label="Search widgets" />
    <div id="catalog-results"></div>
    <button type="button" id="catalog-close" class="action secondary">Close</button>
  </dialog>
  <dialog id="binding-dialog">
    <form id="generic-form">
      <p class="eyebrow">Generic widget</p>
      <label>Label <input id="generic-label" placeholder="From the path name" /></label>
      <label>Signal K path <input id="binding-path" autocomplete="off" placeholder="Search or type a path" /></label>
      <div id="path-choices"></div>
      <label>Unit <select id="generic-unit"></select></label>
      <label>Format
        <select id="generic-format">
          <option value="integer">Integer</option>
          <option value="decimal">Decimal</option>
          <option value="percentage">Percentage</option>
        </select>
      </label>
      <label id="generic-decimals-label">Decimals
        <select id="generic-decimals">
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
        </select>
      </label>
      <label>Style
        <select id="generic-style">
          <option value="number">Number</option>
          <option value="bar">Bar</option>
          <option value="gauge">Gauge</option>
        </select>
      </label>
      <div id="generic-range" class="edit-row">
        <label>Min <input id="generic-min" inputmode="decimal" /></label>
        <label>Max <input id="generic-max" inputmode="decimal" /></label>
      </div>
      <div class="edit-row">
        <label>Warn <input id="generic-warn" inputmode="decimal" placeholder="optional" /></label>
        <label>Alarm <input id="generic-alarm" inputmode="decimal" placeholder="optional" /></label>
        <label>Colour when
          <select id="generic-side">
            <option value="high">At or above</option>
            <option value="low">At or below</option>
          </select>
        </label>
      </div>
      <p class="hint">Colour only. This does not create an alarm.</p>
      <p id="generic-error" class="error" role="alert"></p>
      <div class="dialog-actions">
        <button type="submit" id="binding-save" class="action">Save</button>
        <button type="button" id="binding-close" class="action secondary">Close</button>
      </div>
    </form>
  </dialog>
`;

const pageRoot = byId<HTMLElement>("page-root");
const editBar = byId<HTMLElement>("edit-bar");
const statusStrip = byId<HTMLElement>("status-strip");

document.documentElement.dataset.theme = appNight ? "night" : "day";
syncManageButton();
syncConfigureButton();

app.addEventListener("click", (event) => {
  const target = elementFromClick(event.target);
  if (!target) return;
  if (target.closest("#home-button")) {
    openPage(HOME_PAGE);
    return;
  }
  if (target.closest("#configure-toggle")) {
    editing = false;
    openPage(CONFIG_PAGE);
    return;
  }
  if (target.closest("#config-done")) {
    openPage(HOME_PAGE);
    return;
  }
  if (target.closest("#config-night")) {
    toggleNight();
    return;
  }
  if (target.closest("#config-sound")) {
    if (alarmSound.enabled()) alarmSound.disable();
    else void alarmSound.enable();
    builtKey = "";
    paint();
    return;
  }
  const pointToggle = target.closest<HTMLButtonElement>("button[data-header-toggle]");
  if (pointToggle?.dataset.headerToggle && isHeaderPointId(pointToggle.dataset.headerToggle)) {
    headerPoints = toggleHeaderPoint(headerPoints, pointToggle.dataset.headerToggle);
    writeHeaderPoints(headerPoints);
    builtKey = "";
    paint();
    return;
  }
  const pointMove = target.closest<HTMLButtonElement>("button[data-header-move]");
  if (pointMove?.dataset.headerMove && isHeaderPointId(pointMove.dataset.headerMove) && (pointMove.dataset.move === "up" || pointMove.dataset.move === "down")) {
    headerPoints = moveHeaderPoint(headerPoints, pointMove.dataset.headerMove, pointMove.dataset.move === "up" ? -1 : 1);
    writeHeaderPoints(headerPoints);
    builtKey = "";
    paint();
    return;
  }
  const pageButton = target.closest<HTMLButtonElement>("button[data-page], button[data-open-page]");
  const nextPage = pageButton?.dataset.page ?? pageButton?.dataset.openPage;
  if (nextPage) {
    openPage(nextPage);
    return;
  }
  if (activePageId === LOG_PAGE && handleLogClick(target)) return;
  const ack = target.closest<HTMLButtonElement>("button[data-ack]");
  if (ack?.dataset.ack) void acknowledge(ack.dataset.ack);
  const add = target.closest<HTMLButtonElement>("button[data-add-widget]");
  if (add?.dataset.addWidget) openCatalog(add.dataset.addWidget);
  const addRowButton = target.closest<HTMLButtonElement>("button[data-add-row]");
  if (addRowButton) {
    changeLayout(addRow(layout, activePageId));
    return;
  }
  const remove = target.closest<HTMLButtonElement>("button[data-remove-widget]");
  if (remove?.dataset.removeWidget) changeLayout(removeWidget(layout, activePageId, remove.dataset.removeWidget));
  const removeRow = target.closest<HTMLButtonElement>("button[data-delete-row]");
  if (removeRow?.dataset.deleteRow) {
    const page = layout.pages.find((item) => item.id === activePageId);
    const row = page?.rows.find((item) => item.id === removeRow.dataset.deleteRow);
    if (row && row.widgets.length > 0 && !window.confirm("Delete this row and its widgets? You can add the widgets again.")) return;
    changeLayout(deleteRow(layout, activePageId, removeRow.dataset.deleteRow));
  }
  const shiftRow = target.closest<HTMLButtonElement>("button[data-move-row]");
  if (shiftRow?.dataset.moveRow && (shiftRow.dataset.move === "up" || shiftRow.dataset.move === "down")) {
    changeLayout(moveRow(layout, activePageId, shiftRow.dataset.moveRow, shiftRow.dataset.move === "up" ? -1 : 1));
  }
  const move = target.closest<HTMLButtonElement>("button[data-move-widget]");
  if (move?.dataset.moveWidget && move.dataset.move) {
    const widgetId = move.dataset.moveWidget;
    if (move.dataset.move === "left") changeLayout(moveWidgetWithin(layout, activePageId, widgetId, -1));
    if (move.dataset.move === "right") changeLayout(moveWidgetWithin(layout, activePageId, widgetId, 1));
    if (move.dataset.move === "up") changeLayout(moveWidgetToRow(layout, activePageId, widgetId, -1));
    if (move.dataset.move === "down") changeLayout(moveWidgetToRow(layout, activePageId, widgetId, 1));
  }
  const bind = target.closest<HTMLButtonElement>("button[data-bind-widget]");
  if (bind?.dataset.bindWidget) openBinding(bind.dataset.bindWidget);
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    const next = windAisFromInput(loadWindAis(), target.id, target.value, target.checked);
    if (next) {
      saveWindAis(next);
      return;
    }
  }
  if (target instanceof HTMLSelectElement && target.dataset.rowColumns) {
    const columns = Number(target.value);
    if (columns === 1 || columns === 2 || columns === 3 || columns === 4 || columns === 5 || columns === 6) {
      changeLayout(setRowColumns(layout, activePageId, target.dataset.rowColumns, columns as ColumnsPerRow));
    }
    return;
  }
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
  if (isSpecialPage(activePageId)) {
    activePageId = pagesForDevice(layout)[0]?.id ?? "now";
  }
  builtKey = "";
  paint();
});
window.addEventListener("hashchange", () => {
  if (desktopWeather) return;
  const id = pageFromHash(location.hash, layout.pages.map((page) => page.id));
  if (id === activePageId) return;
  activePageId = id;
  builtKey = "";
  if (id === LOG_PAGE) ensureLogLoaded();
  paint();
});
pageRoot.addEventListener("click", (event) => {
  const target = event.target;
  if (target instanceof HTMLButtonElement && target.id === "clear-anchor") void clearAnchor();
});
byId("catalog-close").addEventListener("click", () => byId<HTMLDialogElement>("catalog-dialog").close());
byId<HTMLInputElement>("catalog-search").addEventListener("input", renderCatalog);
byId("binding-close").addEventListener("click", () => byId<HTMLDialogElement>("binding-dialog").close());
byId<HTMLFormElement>("generic-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveGenericConfig();
});
byId<HTMLInputElement>("binding-path").addEventListener("input", renderPathChoices);
byId<HTMLSelectElement>("generic-format").addEventListener("change", syncGenericFields);
byId<HTMLSelectElement>("generic-style").addEventListener("change", syncGenericFields);

window.addEventListener("resize", () => {
  const decision = pageRebuildOnResize(layoutBand, window.innerWidth);
  if (!decision.rebuild) return;
  layoutBand = decision.band;
  builtKey = "";
  if (editingText()) {
    deferredPaint = true;
    return;
  }
  paint();
});
app.addEventListener("focusout", () => {
  queueMicrotask(flushDeferredPaint);
});

void boot();

async function boot(): Promise<void> {
  if (desktopWeather) {
    activePageId = VOYAGE_WIZARD_ML_PAGE;
    document.querySelector("#app > header")!.textContent = "Desktop weather test · No vessel or alarm connection · Never use for navigation";
    try {
      if (navigator.serviceWorker?.controller) throw Error("Cached app");
      const { desktopPlanner } = await import("./voyage-desktop-view");
      voyageWizardMlView = desktopPlanner();
      paint();
    } catch {
      pageRoot.textContent = "Weather test unavailable. Open 127.0.0.1:8080 in a fresh private window.";
    }
    return;
  }
  layout = await loadStoredLayout();
  activePageId = pageFromHash(location.hash, layout.pages.map((page) => page.id));
  saved = structuredClone(layout);
  void refreshState();
  void seedSignalk();
  listenForState();
  connectSignalk(
    (path, value, context) => {
      if (isOwnBoat(context, helloSelf)) {
        remember(path, value);
        lastOwnDeltaAt = Date.now();
      } else if (context) rememberTarget(context, path, value);
      paint();
    },
    (status) => {
      link = status;
      linkOpenedAt = status === "live" ? Date.now() : null;
      lastOwnDeltaAt = null;
      helloSelf = null;
      paintStatus();
    },
    { onHello: (self) => { helloSelf = self; } },
  );
  setInterval(() => {
    if (!apiOnline) void refreshState();
    else paint();
  }, 1000);
}

function paint(): void {
  if (desktopWeather) {
    if (voyageWizardMlView && pageRoot.firstElementChild !== voyageWizardMlView) {
      pageRoot.replaceChildren(voyageWizardMlView);
      voyageWizardMlView.remount();
    }
    return;
  }
  syncManageButton();
  syncConfigureButton();
  paintStatus();
  paintAlarmBanner();
  paintSoundWarning(byId<HTMLElement>("sound-warning"), boat?.alarmSound,
    boat?.windSpeedSettingsProblem ? "Wind speed alarms are off: their saved settings could not be read. Enter them again in Configure." : null);
  alarmSound.sync(boat?.alarms ?? []);
  paintHeaderStrip();
  if (!isSpecialPage(activePageId) && !layout.pages.some((page) => page.id === activePageId)) {
    activePageId = HOME_PAGE;
  }
  applyManageVisibility(editBar, manageVisible(editing, activePageId));
  if (activePageId === HOME_PAGE) {
    paintHome();
    return;
  }
  if (activePageId === CONFIG_PAGE) {
    paintConfig();
    return;
  }
  if (activePageId === VOYAGE_PAGE) {
    voyageView ??= renderVoyage();
    if (pageRoot.firstElementChild !== voyageView) pageRoot.replaceChildren(voyageView);
    builtKey = VOYAGE_PAGE;
    return;
  }
  if (activePageId === VOYAGE_WIZARD_PAGE) {
    voyageWizardView ??= renderVoyageWizard();
    if (pageRoot.firstElementChild !== voyageWizardView) pageRoot.replaceChildren(voyageWizardView);
    builtKey = VOYAGE_WIZARD_PAGE;
    return;
  }
  if (activePageId === VOYAGE_WIZARD_ML_PAGE) {
    if (!voyageWizardMlView) {
      if (!plannerStatus) {
        plannerStatus = "loading";
        void import("./voyage-desktop-view").then(m => m.servicePlanner()).then(view => {
          voyageWizardMlView = view;
          paint();
        }, () => { plannerStatus = "failed"; paint(); });
      }
      if (builtKey !== VOYAGE_WIZARD_ML_PAGE || plannerStatus === "failed") {
        builtKey = VOYAGE_WIZARD_ML_PAGE;
        pageRoot.textContent = plannerStatus === "failed" ? "Planner unavailable. Reload the page." : "Loading voyage planner…";
      }
      return;
    }
    if (pageRoot.firstElementChild !== voyageWizardMlView) pageRoot.replaceChildren(voyageWizardMlView);
    voyageWizardMlView.remount();
    builtKey = VOYAGE_WIZARD_ML_PAGE;
    return;
  }
  if (activePageId === LOG_PAGE) {
    paintLog();
    return;
  }
  if (activePageId === WATCHKEEPER_PAGE) {
    paintWatchkeeper();
    return;
  }
  if (activePageId === SYSTEM_HEALTH_PAGE) {
    systemHealthView ??= renderSystemHealthPage();
    if (pageRoot.firstElementChild !== systemHealthView) pageRoot.replaceChildren(systemHealthView);
    builtKey = SYSTEM_HEALTH_PAGE;
    return;
  }
  const key = JSON.stringify({
    layout,
    editing,
    activePageId,
    appNight,
    width: layoutWidthBand(window.innerWidth),
    anchorSet: boat?.anchor?.set ?? false,
  });
  if (shouldReplacePage(key !== builtKey, editingText())) {
    deferredPaint = false;
    builtKey = key;
    renderPage(pageRoot, model());
    const rode = document.getElementById("rode");
    if (rode instanceof HTMLInputElement && boat?.anchor?.rodeOut_m) rode.value = String(boat.anchor.rodeOut_m);
  } else if (key !== builtKey) {
    deferredPaint = true;
  }
  updateLive(pageRoot, model());
  if (manageVisible(editing, activePageId)) paintEditBar();
}

function editingText(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement) return inEditSurface(active);
  if (!(active instanceof HTMLInputElement)) return false;
  const type = active.type;
  if (type === "button" || type === "submit" || type === "checkbox" || type === "radio" || type === "file" || type === "range") return false;
  return inEditSurface(active);
}

function inEditSurface(node: Node): boolean {
  return pageRoot.contains(node) || editBar.contains(node) || Boolean(node.parentElement?.closest("dialog"));
}

function flushDeferredPaint(): void {
  if (!deferredPaint || editingText()) return;
  deferredPaint = false;
  builtKey = "";
  paint();
}

function paintHeaderStrip(): void {
  const paths = boat?.paths ?? {};
  paintHeader(
    statusStrip,
    formatHeaderPoints(headerPoints, {
      now: Date.now(),
      staleAfterMs: (boat?.streamStaleAfterS ?? HEADER_STALE_MS / 1000) * 1000,
      units: { speed: boat?.units?.speed ?? "kn", depth: boat?.units?.depth ?? "m" },
      paths: {
        sog: paths.sog,
        depth: paths.depth,
        aws: paths.aws,
        awa: paths.awa,
        heading: paths.heading,
        houseSoc: boat?.house?.soc ?? paths.houseSoc,
        houseCurrent: boat?.house?.current,
        houseVoltage: boat?.house?.voltage,
        starterVoltage: paths.starterVoltage,
      },
      readings: live,
    }),
  );
}

function paintHome(): void {
  const items = launcherItems(pagesForDevice(layout));
  items.splice(items.findIndex(item => item.id === VOYAGE_PAGE), 0,
    { id: VOYAGE_WIZARD_ML_PAGE, name: "Voyage planner (MapLibre)", icon: "voyage" },
    { id: VOYAGE_WIZARD_PAGE, name: "SVG planner (deprecated)", icon: "voyage" },
  );
  const key = JSON.stringify(items);
  if (!shouldReplacePage(key !== builtKey, editingText())) {
    if (key !== builtKey) deferredPaint = true;
    return;
  }
  deferredPaint = false;
  builtKey = key;
  pageRoot.replaceChildren(renderHome(items));
}

function paintConfig(): void {
  const label = linkLabel({
    apiOnline,
    signalkConnected: boat?.signalkConnected ?? false,
    link,
    now: Date.now(),
    linkOpenedAt,
    lastOwnDeltaAt,
  });
  const key = JSON.stringify({ points: headerPoints, sound: alarmSound.enabled(), night: appNight, simulated: boat?.simulated ?? false, boatName: boat ? `${boat.boat.builder} ${boat.boat.model}` : "" });
  if (key !== builtKey && !shouldReplacePage(true, editingText())) {
    deferredPaint = true;
    return;
  }
  if (key !== builtKey) {
    deferredPaint = false;
    builtKey = key;
    pageRoot.replaceChildren(
      renderConfig({
        points: headerPoints,
        soundOn: alarmSound.enabled(),
        night: appNight,
        boatName: boat ? `${boat.boat.builder} ${boat.boat.model}` : "",
        linkText: label.text,
        linkClass: label.className,
        simulated: boat?.simulated ?? false,
      }),
    );
    paintLocalSound(pageRoot, boat?.alarmSound);
    return;
  }
  paintLocalSound(pageRoot, boat?.alarmSound);
  paintConfigStatus(label.text, label.className);
}

function paintAlarmBanner(): void {
  const alarms = (boat?.alarms ?? []) as BannerAlarm[];
  noteAlarmTimes(alarms, alarmSeen, Date.now());
  const banner = alarmBanner(alarms, alarmSeen);
  const host = byId<HTMLElement>("alarm-banner");
  if (banner.hidden) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  host.dataset.severity = banner.alarm.severity;
  byId("alarm-banner-severity").textContent = banner.alarm.severity === "warning" ? "Warning" : "Alarm";
  byId("alarm-banner-message").textContent = banner.alarm.message;
  byId("alarm-banner-more").textContent = banner.extra > 0 ? `${banner.extra} more` : "";
  const ack = byId<HTMLButtonElement>("alarm-banner-ack");
  ack.dataset.ack = banner.alarm.id;
  ack.disabled = banner.alarm.acknowledged;
  ack.textContent = banner.alarm.acknowledged ? "Acknowledged" : "Acknowledge";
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
    alarmedAis: alarmedAisTargets(boat?.alarms ?? [], aisAlarmThreats),
    notices: boat?.notifications ?? [],
    anchor: boat?.anchor ?? null,
    ais: [...aisTargets.values()],
    aisLimits: boat?.ais ?? DEFAULT_AIS_LIMITS,
    awa: boat?.awa ?? null,
    house: {
      socPath: boat?.house?.soc ?? boat?.paths?.houseSoc,
      voltagePath: boat?.house?.voltage,
      currentPath: boat?.house?.current,
      batteries: boat?.house?.batteries ?? [],
    },
  };
}

function paintStatus(): void {
  const linkBanner = byId("link-banner");
  const bannerText = boatBanner({
    apiOnline,
    link,
    now: Date.now(),
    lastOwnDeltaAt,
    linkOpenedAt,
  });
  linkBanner.hidden = bannerText == null;
  linkBanner.textContent = bannerText ?? "";
  if (activePageId === CONFIG_PAGE) {
    const label = linkLabel({
      apiOnline,
      signalkConnected: boat?.signalkConnected ?? false,
      link,
      now: Date.now(),
      linkOpenedAt,
      lastOwnDeltaAt,
    });
    paintConfigStatus(label.text, label.className);
  }
}

function paintEditBar(): void {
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
  row2.append(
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
  editBar.append(title, row, row2);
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
  let group = "";
  for (const entry of CATALOG) {
    if (query && !`${entry.title} ${entry.type} ${entry.group}`.toLowerCase().includes(query)) continue;
    if (entry.group !== group) {
      group = entry.group;
      const heading = document.createElement("p");
      heading.className = "eyebrow";
      heading.textContent = group;
      results.append(heading);
    }
    const row = document.createElement("button");
    row.type = "button";
    row.className = "catalog-item";
    row.disabled = !entry.implemented;
    const name = document.createElement("strong");
    name.textContent = entry.title;
    const meta = document.createElement("span");
    const marks: string[] = [entry.preset ? "Preset" : entry.group];
    if (!entry.implemented) marks.push("Coming later");
    meta.textContent = marks.join(" · ");
    row.append(name, meta);
    if (entry.implemented) {
      row.addEventListener("click", () => {
        changeLayout(addWidget(layout, activePageId, pendingSlot, entry.type, entry.title, entry.preset));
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
  const widget = page?.rows.flatMap((row) => row.widgets).find((item) => item.id === widgetId);
  if (!widget || widget.kind !== "simple") return;
  input.value = widget.bindings[0]?.paths[0] ?? "";
  byId<HTMLInputElement>("generic-label").value = widget.header ?? widget.title ?? "";
  byId<HTMLSelectElement>("generic-format").value = widget.settings.format;
  byId<HTMLSelectElement>("generic-decimals").value = String(widget.settings.decimals);
  byId<HTMLSelectElement>("generic-style").value = widget.settings.style;
  byId<HTMLInputElement>("generic-min").value = widget.settings.min == null ? "" : String(widget.settings.min);
  byId<HTMLInputElement>("generic-max").value = widget.settings.max == null ? "" : String(widget.settings.max);
  byId<HTMLInputElement>("generic-warn").value = widget.settings.warn == null ? "" : String(widget.settings.warn);
  byId<HTMLInputElement>("generic-alarm").value = widget.settings.alarm == null ? "" : String(widget.settings.alarm);
  byId<HTMLSelectElement>("generic-side").value = widget.settings.thresholdSide;
  byId("generic-error").textContent = "";
  fillUnitSelect(widget.bindings[0]?.unit);
  syncGenericFields();
  renderPathChoices();
  byId<HTMLDialogElement>("binding-dialog").showModal();
}

function renderPathChoices(): void {
  const query = byId<HTMLInputElement>("binding-path").value.trim().toLowerCase();
  const list = byId("path-choices");
  list.replaceChildren();
  const paths = [...live.keys()].filter((path) => !path.startsWith("notifications.")).sort();
  const shown = paths.filter((path) => !query || path.toLowerCase().includes(query)).slice(0, 12);
  if (shown.length === 0) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = paths.length === 0 ? "No paths yet. You can type one." : "No matching path. The text above is still saved.";
    list.append(empty);
    return;
  }
  for (const path of shown) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "catalog-item";
    const name = document.createElement("strong");
    name.textContent = friendlyPathName(path);
    const meta = document.createElement("span");
    meta.textContent = path;
    button.append(name, meta);
    button.addEventListener("click", () => {
      byId<HTMLInputElement>("binding-path").value = path;
      if (!byId<HTMLInputElement>("generic-label").value.trim()) {
        byId<HTMLInputElement>("generic-label").placeholder = friendlyPathName(path);
      }
      fillUnitSelect(byId<HTMLSelectElement>("generic-unit").value);
      renderPathChoices();
    });
    list.append(button);
  }
}

function fillUnitSelect(selected: string | undefined): void {
  const path = byId<HTMLInputElement>("binding-path").value.trim();
  const source = unitForPath(path);
  const units = allowedDisplayUnits(source);
  const select = byId<HTMLSelectElement>("generic-unit");
  select.replaceChildren();
  const blank = document.createElement("option");
  blank.value = "";
  blank.textContent = source ? `As published (${source})` : "As published";
  select.append(blank);
  for (const unit of units) {
    const option = document.createElement("option");
    option.value = unit;
    option.textContent = unit;
    select.append(option);
  }
  if (selected && [...select.options].some((option) => option.value === selected)) select.value = selected;
}

function syncGenericFields(): void {
  const format = byId<HTMLSelectElement>("generic-format").value;
  const style = byId<HTMLSelectElement>("generic-style").value;
  byId("generic-decimals-label").hidden = format !== "decimal";
  byId("generic-range").hidden = style === "number";
  if (style !== "number") {
    const min = byId<HTMLInputElement>("generic-min");
    const max = byId<HTMLInputElement>("generic-max");
    if (!min.value || !max.value) {
      const path = byId<HTMLInputElement>("binding-path").value.trim();
      const source = unitForPath(path);
      const unit = byId<HTMLSelectElement>("generic-unit").value;
      const range = defaultRange(format === "integer" || format === "percentage" ? format : "decimal", isUnit(unit) ? unit : undefined, source);
      if (!min.value) min.value = String(range.min);
      if (!max.value) max.value = String(range.max);
    }
  }
}

function saveGenericConfig(): void {
  const widgetId = byId<HTMLInputElement>("binding-path").dataset.widget ?? "";
  const path = byId<HTMLInputElement>("binding-path").value.trim();
  const format = byId<HTMLSelectElement>("generic-format").value;
  const style = byId<HTMLSelectElement>("generic-style").value;
  const decimals = Number(byId<HTMLSelectElement>("generic-decimals").value);
  const min = numberOrUndefined(byId<HTMLInputElement>("generic-min").value);
  const max = numberOrUndefined(byId<HTMLInputElement>("generic-max").value);
  const error = byId("generic-error");
  if ((style === "bar" || style === "gauge") && (min == null || max == null || !(min < max))) {
    error.textContent = "Min must be less than max.";
    return;
  }
  if (min != null && max != null && !(min < max)) {
    error.textContent = "Min must be less than max.";
    return;
  }
  const source = path ? unitForPath(path) : undefined;
  const unitValue = byId<HTMLSelectElement>("generic-unit").value;
  const settings: GenericSettings = {
    format: format === "integer" || format === "percentage" ? format : "decimal",
    decimals: decimals === 2 || decimals === 3 ? decimals : 1,
    style: style === "bar" || style === "gauge" ? style : "number",
    thresholdSide: byId<HTMLSelectElement>("generic-side").value === "low" ? "low" : "high",
    ...(min != null ? { min } : {}),
    ...(max != null ? { max } : {}),
    ...optionalNumber("warn", byId<HTMLInputElement>("generic-warn").value),
    ...optionalNumber("alarm", byId<HTMLInputElement>("generic-alarm").value),
    ...(source ? { sourceUnit: source } : {}),
  };
  changeLayout(
    setGenericConfig(layout, activePageId, widgetId, {
      header: byId<HTMLInputElement>("generic-label").value,
      path,
      unit: isUnit(unitValue) ? unitValue : undefined,
      settings,
    }),
  );
  byId<HTMLDialogElement>("binding-dialog").close();
}

function optionalNumber(key: "warn" | "alarm", raw: string): Partial<GenericSettings> {
  const value = numberOrUndefined(raw);
  return value == null ? {} : { [key]: value };
}

function numberOrUndefined(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function isUnit(value: string): value is QuantityUnit {
  return (QUANTITY_UNITS as readonly string[]).includes(value);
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
  const button = byId<HTMLButtonElement>("manage-toggle");
  button.hidden = !manageButtonVisible(activePageId);
  button.setAttribute("aria-pressed", editing ? "true" : "false");
}

function syncConfigureButton(): void {
  byId<HTMLButtonElement>("configure-toggle").setAttribute("aria-pressed", activePageId === CONFIG_PAGE ? "true" : "false");
}

function isSpecialPage(id: string): boolean {
  return id === HOME_PAGE || id === CONFIG_PAGE || id === LOG_PAGE || id === VOYAGE_PAGE || id === VOYAGE_WIZARD_PAGE || id === VOYAGE_WIZARD_ML_PAGE || id === WATCHKEEPER_PAGE || id === SYSTEM_HEALTH_PAGE;
}

function openPage(id: string): void {
  if (isSpecialPage(id)) editing = false;
  activePageId = id;
  const hash = id === HOME_PAGE ? "" : `#${id}`;
  if (location.hash !== hash) history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
  builtKey = "";
  if (id === LOG_PAGE) ensureLogLoaded();
  paint();
}

function toggleNight(): void {
  appNight = !appNight;
  document.documentElement.dataset.theme = appNight ? "night" : "day";
  try {
    localStorage.setItem("sailboat-theme", appNight ? "night" : "day");
  } catch {
    // The theme still applies for this visit.
  }
  builtKey = "";
  paint();
}

function leaveManage(): void {
  editing = false;
  if (isSpecialPage(returnPageId) || layout.pages.some((page) => page.id === returnPageId)) activePageId = returnPageId;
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

/**
 * Current ais-cpa threats with their level, from /api/ais-alarm/status. The
 * alarm details name only the worst target, so this lists every target at
 * alarm level. Refreshed whenever the engine publishes state.
 */
let aisAlarmThreats: { targetId?: unknown; mmsi?: unknown; level?: unknown }[] = [];
let aisThreatFetch: Promise<void> | null = null;

function refreshAisAlarmThreats(): Promise<void> {
  const active = (boat?.alarms ?? []).some((alarm) => alarm.id === "ais-cpa" && (alarm.severity === "alarm" || alarm.severity === "warning"));
  if (!active) {
    aisAlarmThreats = [];
    return Promise.resolve();
  }
  aisThreatFetch ??= (async () => {
    try {
      const response = await fetch("/api/ais-alarm/status");
      if (!response.ok) return;
      const body = (await response.json()) as { threats?: unknown };
      aisAlarmThreats = Array.isArray(body.threats) ? (body.threats as typeof aisAlarmThreats) : [];
    } catch {
      // Keep the last list. The alarm details still name the worst target.
    } finally {
      aisThreatFetch = null;
    }
  })();
  return aisThreatFetch;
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
  await refreshAisAlarmThreats();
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
  seedReadings(tree, live, Date.now(), (boat?.streamStaleAfterS ?? HEADER_STALE_MS / 1000) * 1000);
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
      void refreshAisAlarmThreats().then(() => paint());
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

function paintLog(): void {
  const key = JSON.stringify({
    mode: logMode,
    id: logSelectedId,
    kind: logDraft.kind,
    event: logDraft.event,
    sea: logDraft.seaState,
    visibility: logDraft.visibility,
    sails: logDraft.sails,
    error: logError,
    busy: logBusy,
    loading: logLoading,
    loaded: logLoaded,
    stamp: logStamp,
  });
  if (!shouldReplacePage(key !== builtKey, editingText())) {
    if (key !== builtKey) deferredPaint = true;
    return;
  }
  deferredPaint = false;
  builtKey = key;
  renderLogbook(pageRoot, {
    mode: logMode,
    entries: logEntries,
    selected: logEntries.find((entry) => entry.id === logSelectedId) ?? null,
    draft: logDraft,
    error: logError,
    loading: logLoading,
    busy: logBusy,
  });
}

function rememberRemarks(): void {
  const node = document.getElementById("log-remarks");
  if (node instanceof HTMLTextAreaElement) logDraft = { ...logDraft, remarks: node.value };
}

function ensureLogLoaded(): void {
  if (logLoaded || logLoading) return;
  void loadLog();
}

async function loadLog(): Promise<void> {
  rememberRemarks();
  logLoading = true;
  builtKey = "";
  paint();
  try {
    const response = await fetch("/api/logbook");
    if (!response.ok) throw new Error("The logbook did not answer.");
    const body = (await response.json()) as { entries?: LogEntry[] };
    logEntries = Array.isArray(body.entries) ? body.entries : [];
    logError = "";
    logLoaded = true;
  } catch {
    logError = "The logbook is not reachable. Entries stay on the boat when it is.";
    logLoaded = false;
  } finally {
    logLoading = false;
    rememberRemarks();
    logStamp += 1;
    builtKey = "";
    if (activePageId === LOG_PAGE) paint();
  }
}

function handleLogClick(target: Element): boolean {
  const kind = target.closest<HTMLButtonElement>("button[data-log-kind]");
  if (kind?.dataset.logKind === "routine" || kind?.dataset.logKind === "event" || kind?.dataset.logKind === "note") {
    rememberRemarks();
    logDraft = {
      ...logDraft,
      kind: kind.dataset.logKind,
      event: kind.dataset.logKind === "event" ? logDraft.event : null,
    };
    logError = "";
    builtKey = "";
    paint();
    return true;
  }
  const eventChip = target.closest<HTMLButtonElement>("button[data-log-event]");
  if (eventChip?.dataset.logEvent && isLogEvent(eventChip.dataset.logEvent)) {
    rememberRemarks();
    logDraft = {
      ...logDraft,
      event: logDraft.event === eventChip.dataset.logEvent ? null : eventChip.dataset.logEvent,
    };
    builtKey = "";
    paint();
    return true;
  }
  const sea = target.closest<HTMLButtonElement>("button[data-log-sea]");
  if (sea?.dataset.logSea) {
    rememberRemarks();
    logDraft = { ...logDraft, seaState: toggleChip(logDraft.seaState, sea.dataset.logSea) };
    builtKey = "";
    paint();
    return true;
  }
  const visibility = target.closest<HTMLButtonElement>("button[data-log-visibility]");
  if (visibility?.dataset.logVisibility) {
    rememberRemarks();
    logDraft = { ...logDraft, visibility: toggleChip(logDraft.visibility, visibility.dataset.logVisibility) };
    builtKey = "";
    paint();
    return true;
  }
  const sails = target.closest<HTMLButtonElement>("button[data-log-sails]");
  if (sails?.dataset.logSails) {
    rememberRemarks();
    logDraft = { ...logDraft, sails: toggleChip(logDraft.sails, sails.dataset.logSails) };
    builtKey = "";
    paint();
    return true;
  }
  if (target.closest("button[data-log-save='create']")) {
    void createLogEntry();
    return true;
  }
  if (target.closest("button[data-log-save='edit']")) {
    void saveLogEdit();
    return true;
  }
  const open = target.closest<HTMLButtonElement>("button[data-log-open]");
  if (open?.dataset.logOpen) {
    logSelectedId = open.dataset.logOpen;
    logMode = "detail";
    logError = "";
    builtKey = "";
    paint();
    return true;
  }
  if (target.closest("button[data-log-edit]")) {
    const entry = logEntries.find((item) => item.id === logSelectedId);
    if (!entry) return true;
    logDraft = draftFromEntry(entry);
    logMode = "edit";
    logError = "";
    builtKey = "";
    paint();
    return true;
  }
  if (target.closest("button[data-log-back]")) {
    logMode = logMode === "edit" ? "detail" : "list";
    logError = "";
    builtKey = "";
    paint();
    return true;
  }
  return false;
}

function toggleChip(current: string | null, next: string): string | null {
  return current === next ? null : next;
}

function isLogEvent(value: string): value is LogDraft["event"] & string {
  return ["departure", "arrival", "anchored", "engine on", "engine off", "reef", "other"].includes(value);
}

async function createLogEntry(): Promise<void> {
  rememberRemarks();
  logBusy = true;
  logError = "";
  builtKey = "";
  paint();
  try {
    const response = await fetch("/api/logbook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(draftBody(logDraft)),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      logError = body?.error ?? "The entry was not saved.";
      return;
    }
    logDraft = emptyDraft();
    logMode = "list";
    const remarks = document.getElementById("log-remarks");
    if (remarks instanceof HTMLTextAreaElement) remarks.value = "";
    await loadLog();
  } catch {
    logError = "The entry was not saved. The boat server did not answer.";
  } finally {
    logBusy = false;
    builtKey = "";
    if (activePageId === LOG_PAGE) paint();
  }
}

async function saveLogEdit(): Promise<void> {
  if (!logSelectedId) return;
  rememberRemarks();
  logBusy = true;
  logError = "";
  builtKey = "";
  paint();
  try {
    const response = await fetch(`/api/logbook/${encodeURIComponent(logSelectedId)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(draftBody(logDraft)),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      logError = body?.error ?? "The edit was not saved.";
      return;
    }
    logMode = "detail";
    await loadLog();
  } catch {
    logError = "The edit was not saved. The boat server did not answer.";
  } finally {
    logBusy = false;
    builtKey = "";
    if (activePageId === LOG_PAGE) paint();
  }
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

// Intelligent Watchkeeper: read-only observer panel. Samples live readings every 2 s; never acts on the boat.
function sampleWatchkeeper(): void {
  // Display only: lets the status line stay cautious while the red alarm banner is up.
  watchkeeper.setActiveAlarms((boat?.alarms ?? []).length);
  watchkeeper.sample(
    instantFromLive({
      nowMs: Date.now(),
      live,
      paths: boat?.paths ?? {},
      contacts: [...aisTargets.values()],
      limits: boat?.ais ?? DEFAULT_AIS_LIMITS,
    }),
    boat?.simulated === false ? "observed" : "simulated",
    // Barometer only feeds the Watchkeeper trend strip; it is drawn only when a reading exists.
    { pressure: live.get("environment.outside.pressure") },
  );
  if (activePageId === WATCHKEEPER_PAGE) paintWatchkeeper();
}

function paintWatchkeeper(): void {
  if (!watchkeeper.snapshot().observation) sampleWatchkeeper();
  const snapshot = watchkeeper.snapshot();
  const key = `${WATCHKEEPER_PAGE}:${watchkeeperViewKey(snapshot, Date.now())}`;
  if (key === builtKey && pageRoot.firstElementChild?.classList.contains("watchkeeper")) return;
  builtKey = key;
  mountWatchkeeper(pageRoot, () => watchkeeper.snapshot(), Date.now());
}

if (!desktopWeather) setInterval(sampleWatchkeeper, 2000);
