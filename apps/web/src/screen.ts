import {
  clampSpan,
  deviceClassForWidth,
  nextGridCell,
  reflow,
  resolveBinding,
  slotPlacement,
  type Layout,
  type Page,
  type Reading,
  type Widget,
} from "@sailboat/layout";
import type { AisContact, AisLimits } from "./ais";
import { DEFAULT_AIS_LIMITS } from "./ais";
import { aisBody } from "./ais-view";
import { historySectionOpen, setHistorySectionOpen } from "./alarm-history-pref";
import { CATALOG, IMPLEMENTED, catalogEntry } from "./catalog";
import { pagesForDevice } from "./pages";
import { metersPerSecondToKnots, radiansToDegrees, wrapDegrees } from "./units";
import { paintWind, type DepthReference, type DepthUnit, type SpeedUnit, type WindModel } from "./wind";

export type ScreenReading = Reading & { history?: { value: unknown; at: number }[] };

export type ScreenModel = {
  layout: Layout;
  editing: boolean;
  activePageId: string;
  width: number;
  now: number;
  appNight: boolean;
  units: { speed: SpeedUnit; depth: DepthUnit };
  depthReference: DepthReference;
  paths: WindModel["readings"] extends infer _T ? Record<string, string | undefined> : never;
  readings: Map<string, ScreenReading>;
  alarms: { id: string; severity: string; message: string; acknowledged: boolean }[];
  notices: { message: string; at: string }[];
  ais: AisContact[];
  aisLimits: AisLimits;
  anchor: {
    set: boolean;
    latitude: number | null;
    longitude: number | null;
    rodeOut_m: number | null;
    distance_m: number | null;
    radius_m: number | null;
    dragging: boolean;
    gpsFresh: boolean;
  } | null;
};

const PATHS: Record<keyof WindModel["readings"], string> = {
  awa: "environment.wind.angleApparent",
  aws: "environment.wind.speedApparent",
  twaWater: "environment.wind.angleTrueWater",
  twaGround: "environment.wind.angleTrueGround",
  tws: "environment.wind.speedTrue",
  sog: "navigation.speedOverGround",
  stw: "navigation.speedThroughWater",
  heading: "navigation.headingTrue",
  cog: "navigation.courseOverGroundTrue",
  depth: "environment.depth.belowTransducer",
  depthSurface: "environment.depth.belowSurface",
};

export { pagesForDevice } from "./pages";

export function renderNav(nav: HTMLElement, pages: Page[], activeId: string, alarmCount: number): void {
  nav.replaceChildren();
  for (const page of pages) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.page = page.id;
    button.textContent = page.name;
    if (page.id === activeId) button.setAttribute("aria-current", "page");
    if (page.id === "alarms" && alarmCount > 0) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = String(alarmCount);
      button.append(badge);
    }
    nav.append(button);
  }
}

export function updateLive(host: HTMLElement, model: ScreenModel): void {
  for (const article of host.querySelectorAll<HTMLElement>("[data-type]")) {
    const type = article.dataset.type ?? "";
    if (type === "windDial") {
      const wind = article.querySelector(".widget-wind");
      if (wind) paintWind(windModel(model), wind);
      continue;
    }
    if (type === "anchorWatch") {
      const summary = article.querySelector("#anchor-summary");
      const distance = article.querySelector("#anchor-distance");
      const radius = article.querySelector("#anchor-radius");
      const drop = article.querySelector("#anchor-drop");
      const anchor = model.anchor;
      if (summary) {
        summary.className = "value";
        if (!anchor?.set) summary.textContent = "No watch set";
        else if (!anchor.gpsFresh) summary.textContent = "Waiting for GPS";
        else if (anchor.dragging) {
          summary.textContent = "Dragging";
          summary.classList.add("dragging");
        } else {
          summary.textContent = "Holding";
          summary.classList.add("holding");
        }
      }
      if (distance) distance.textContent = anchor?.distance_m == null ? "--" : `${Math.round(anchor.distance_m)} m`;
      if (radius) radius.textContent = anchor?.radius_m == null ? "--" : `${Math.round(anchor.radius_m)} m`;
      if (drop) {
        drop.textContent =
          anchor?.set && anchor.latitude != null && anchor.longitude != null
            ? `${anchor.latitude.toFixed(5)}°  ${anchor.longitude.toFixed(5)}°`
            : "--";
      }
      continue;
    }
    if (type === "aisTargets") {
      if (article.querySelector(".ais-sort-menu:not([hidden])")) continue;
      const tools = article.querySelector(".widget-tools");
      const widget = findWidget(model, article.dataset.widget ?? "");
      article.replaceChildren();
      if (tools) article.append(tools);
      article.append(aisCompound(model, widget));
      continue;
    }
    if (type === "alarms") {
      const tools = article.querySelector(".widget-tools");
      const widget = findWidget(model, article.dataset.widget ?? "");
      article.replaceChildren();
      if (tools) article.append(tools);
      article.append(alarmsCompound(model, widget));
      continue;
    }
    const value = article.querySelector(".widget-value");
    if (!value) continue;
    const widget = findWidget(model, article.dataset.widget ?? "");
    if (!widget) continue;
    value.replaceWith(valueBlock(widget, model));
  }
}

function findWidget(model: ScreenModel, id: string): Widget | undefined {
  for (const page of model.layout.pages) {
    for (const widgets of Object.values(page.slots)) {
      const found = widgets.find((widget) => widget.id === id);
      if (found) return found;
    }
  }
  return undefined;
}

export function renderPage(host: HTMLElement, model: ScreenModel): void {
  const pages = pagesForDevice(model.layout);
  const page = pages.find((item) => item.id === model.activePageId) ?? pages[0];
  host.replaceChildren();
  if (!page) return;
  const plan = reflow(page.template, model.width, page.columns);
  const root = document.createElement("div");
  root.className = "layout-page";
  root.dataset.template = plan.template;
  root.dataset.night = nightMode(page.night, model.appNight);
  const slots = slotOrder(page);
  for (const name of slots) {
    const slot = document.createElement("div");
    slot.className = `layout-slot slot-${name}`;
    slot.dataset.slot = name;
    const placement = slotPlacement(plan, name);
    const columns = placement?.columns ?? 1;
    if (placement) {
      slot.dataset.columns = String(placement.columns);
      slot.style.setProperty("--cols", String(placement.columns));
    }
    const widgets = page.slots[name] ?? [];
    for (const widget of widgets) {
      slot.append(renderWidget(widget, model, columns, page.template, name));
    }
    if (model.editing) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "add-widget";
      add.dataset.addWidget = name;
      add.textContent = "Add widget";
      const spans = widgets.map((widget) => clampSpan(numberSetting(widget.settings, "colSpan", 1), columns));
      const cell = nextGridCell(spans, columns);
      add.dataset.gridRow = String(cell.row);
      add.dataset.gridColumn = String(cell.column);
      add.style.gridRow = String(cell.row);
      add.style.gridColumn = `${cell.column} / span 1`;
      slot.append(add);
    }
    if (page.template === "dashboard" && name === "grid") {
      const divider = document.createElement("hr");
      divider.className = "slot-divider";
      root.append(divider);
    }
    root.append(slot);
  }
  host.append(root);
  const wind = host.querySelector(".widget-wind");
  if (wind) paintWind(windModel(model), wind);
}

function renderWidget(
  widget: Widget,
  model: ScreenModel,
  columns: number,
  template: Page["template"],
  slot: string,
): HTMLElement {
  const article = document.createElement("article");
  article.className = "widget";
  article.dataset.widget = widget.id;
  article.dataset.type = widget.type;
  const span = clampSpan(numberSetting(widget.settings, "colSpan", 1), columns);
  if (span > 1) article.style.gridColumn = `span ${span}`;
  article.dataset.kind = widget.kind;
  if (model.editing) {
    const tools = document.createElement("div");
    tools.className = "widget-tools";
    const header = document.createElement("input");
    header.className = "widget-header-input";
    header.dataset.headerWidget = widget.id;
    header.value = widget.header ?? widget.title ?? "";
    header.placeholder = catalogEntry(widget.type)?.title ?? "Header";
    header.setAttribute("aria-label", "Widget header");
    tools.append(header);
    if (widget.kind === "simple") tools.append(iconButton("data-bind-widget", widget.id, "Binding"));
    if (template === "dashboard") {
      const target = slot === "top" ? "grid" : "top";
      const move = iconButton("data-move-widget", widget.id, target === "top" ? "To top" : "To grid");
      move.dataset.moveSlot = target;
      tools.append(move);
    }
    tools.append(iconButton("data-remove-widget", widget.id, "Remove"));
    article.append(tools);
  }
  if (!IMPLEMENTED.has(widget.type)) {
    article.classList.add("placeholder");
    const label = document.createElement("p");
    label.className = "meta";
    label.textContent = widget.kind === "compound" ? "Compound · Coming later" : "Coming later";
    const title = document.createElement("h2");
    title.textContent = displayHeader(widget);
    const note = document.createElement("p");
    note.textContent = "This widget is in the catalog and is not built yet. It does not show estimated data.";
    article.append(label, title, note);
    return article;
  }
  article.append(widgetBody(widget, model));
  return article;
}

function displayHeader(widget: Widget): string {
  const header = widget.header?.trim();
  if (header) return header;
  const title = widget.title?.trim();
  if (title) return title;
  return catalogEntry(widget.type)?.title || widget.type;
}

function widgetBody(widget: Widget, model: ScreenModel): HTMLElement {
  if (widget.kind === "compound") return compoundBody(widget, model);
  const wrap = document.createElement("div");
  const title = document.createElement("h2");
  title.textContent = displayHeader(widget);
  wrap.append(title);
  wrap.append(valueBlock(widget, model));
  return wrap;
}

function compoundBody(widget: Widget, model: ScreenModel): HTMLElement {
  if (widget.type === "windDial") {
    const wrap = document.createElement("div");
    wrap.append(heading(widget), windBody());
    return wrap;
  }
  if (widget.type === "anchorWatch") return anchorBody(model, displayHeader(widget));
  if (widget.type === "alarms") return alarmsCompound(model, widget);
  if (widget.type === "aisTargets") return aisCompound(model, widget);
  const wrap = document.createElement("div");
  wrap.append(heading(widget));
  const note = document.createElement("p");
  note.textContent = "Coming later. This compound widget does not show estimated data.";
  wrap.append(note);
  return wrap;
}

function aisCompound(model: ScreenModel, widget: Widget | undefined): HTMLElement {
  const wrap = document.createElement("div");
  if (widget) wrap.append(heading(widget));
  const position = asLatLon(model.readings.get(model.paths.position ?? "navigation.position"));
  const cog = asNumber(model.readings.get(model.paths.cog ?? "navigation.courseOverGroundTrue"));
  const sog = asNumber(model.readings.get(model.paths.sog ?? "navigation.speedOverGround"));
  wrap.append(
    aisBody(
      model.ais,
      {
        latitude: position?.value.latitude,
        longitude: position?.value.longitude,
        cogRad: cog?.value,
        sogMps: sog?.value,
        fixAt: position?.at,
      },
      model.aisLimits ?? DEFAULT_AIS_LIMITS,
      model.now,
      deviceClassForWidth(model.width),
    ),
  );
  return wrap;
}

function asLatLon(reading: { value: unknown; at: number } | undefined): { value: { latitude: number; longitude: number }; at: number } | undefined {
  if (!reading || !reading.value || typeof reading.value !== "object") return undefined;
  const value = reading.value as { latitude?: unknown; longitude?: unknown };
  if (typeof value.latitude !== "number" || typeof value.longitude !== "number") return undefined;
  return { value: { latitude: value.latitude, longitude: value.longitude }, at: reading.at };
}

function asNumber(reading: { value: unknown; at: number } | undefined): { value: number; at: number } | undefined {
  if (!reading || typeof reading.value !== "number" || !Number.isFinite(reading.value)) return undefined;
  return { value: reading.value, at: reading.at };
}

function alarmsCompound(model: ScreenModel, widget: Widget | undefined): HTMLElement {
  const wrap = document.createElement("div");
  if (widget) wrap.append(heading(widget));
  wrap.append(alarmsBody(model), recentAlarms(model));
  return wrap;
}

function heading(widget: Widget): HTMLElement {
  const title = document.createElement("h2");
  title.className = "widget-header";
  title.textContent = displayHeader(widget);
  return title;
}

function valueBlock(widget: Widget, model: ScreenModel): HTMLElement {
  const block = document.createElement("div");
  block.className = "widget-value";
  const binding = widget.kind === "simple" ? widget.bindings[0] : undefined;
  const resolved = binding ? resolveBinding(binding, model.now, (path) => model.readings.get(path)) : { status: "missing" as const };
  const stale = resolved.status !== "ok";
  const text = document.createElement("p");
  text.className = stale ? "is-stale" : "";
  if (widget.type === "clock") {
    text.className = "";
    const utc = widget.settings.utc === true;
    text.textContent = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      timeZone: utc ? "UTC" : undefined,
    }).format(new Date(model.now));
    block.append(text);
    return block;
  }
  if (widget.type === "stopwatch" || widget.type === "countdown") {
    text.textContent = timerText(widget, model.now);
    text.className = text.textContent === "--" ? "is-stale" : "";
    block.append(text);
    return block;
  }
  if (resolved.status !== "ok") {
    text.textContent = "--";
    block.append(text);
    return block;
  }
  text.textContent = formatResolved(widget, resolved.value, model);
  block.append(text);
  if (widget.type === "socBattery" || widget.type === "linearBar" || widget.type === "tankLevel") {
    const bar = document.createElement("div");
    bar.className = "bar";
    const fill = document.createElement("div");
    const ratio = ratioOf(resolved.value);
    fill.style.width = ratio == null ? "0" : `${Math.round(ratio * 100)}%`;
    bar.append(fill);
    block.append(bar);
  }
  return block;
}

function windBody(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "widget-wind";
  wrap.innerHTML = `
    <p id="wind-hint" class="hint"></p>
    <div class="hdg-row">
      <p><span>HDG</span> <strong id="wind-hdg">--</strong></p>
      <p><span>COG</span> <strong id="wind-cog">--</strong></p>
    </div>
    <div id="wind-dial"></div>
    <p id="wind-summary" class="sr-only"></p>
    <ul class="legend">
      <li><i class="swatch apparent"></i> <span>Apparent</span></li>
      <li><i class="swatch true"></i> <span id="legend-true">True</span></li>
    </ul>
    <div class="wind-readouts">
      <article><h2>AWS</h2><p><strong id="wind-aws">--</strong> <span id="wind-aws-unit">kn</span></p></article>
      <article><h2>TWS</h2><p><strong id="wind-tws">--</strong> <span id="wind-tws-unit">kn</span></p></article>
      <article><h2>SOG</h2><p><strong id="wind-sog">--</strong> <span id="wind-sog-unit">kn</span></p></article>
      <article><h2>STW</h2><p><strong id="wind-stw">--</strong> <span id="wind-stw-unit">kn</span></p></article>
      <article class="wide"><h2>Depth</h2><p><strong id="wind-depth">--</strong> <span id="wind-depth-unit">m</span> <span id="wind-depth-ref">below transducer</span></p></article>
    </div>`;
  return wrap;
}

function anchorBody(model: ScreenModel, label: string): HTMLElement {
  const anchor = model.anchor;
  const wrap = document.createElement("div");
  wrap.className = "panel";
  const title = document.createElement("h2");
  title.textContent = label;
  const summary = document.createElement("p");
  summary.id = "anchor-summary";
  summary.className = "value";
  if (!anchor?.set) summary.textContent = "No watch set";
  else if (!anchor.gpsFresh) summary.textContent = "Waiting for GPS";
  else if (anchor.dragging) {
    summary.textContent = "Dragging";
    summary.classList.add("dragging");
  } else {
    summary.textContent = "Holding";
    summary.classList.add("holding");
  }
  const list = document.createElement("dl");
  list.innerHTML = `<dt>Distance</dt><dd id="anchor-distance"></dd><dt>Radius</dt><dd id="anchor-radius"></dd><dt>Drop</dt><dd id="anchor-drop"></dd>`;
  const distance = list.querySelector("#anchor-distance");
  const radius = list.querySelector("#anchor-radius");
  const drop = list.querySelector("#anchor-drop");
  if (distance) distance.textContent = anchor?.distance_m == null ? "--" : `${Math.round(anchor.distance_m)} m`;
  if (radius) radius.textContent = anchor?.radius_m == null ? "--" : `${Math.round(anchor.radius_m)} m`;
  if (drop) {
    drop.textContent =
      anchor?.set && anchor.latitude != null && anchor.longitude != null
        ? `${anchor.latitude.toFixed(5)}°  ${anchor.longitude.toFixed(5)}°`
        : "--";
  }
  const form = document.createElement("form");
  form.id = "anchor-form";
  form.innerHTML = `<label>Rode out, meters <input id="rode" name="rode" inputmode="decimal" min="1" step="0.5" value="30" required /></label><button class="action" id="set-anchor" type="submit">Set anchor watch</button>`;
  const clear = document.createElement("button");
  clear.className = "action secondary";
  clear.id = "clear-anchor";
  clear.type = "button";
  clear.textContent = "Clear watch";
  const error = document.createElement("p");
  error.id = "anchor-error";
  error.className = "error";
  error.setAttribute("role", "alert");
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "The circle is the horizontal reach of the rode at the current depth, plus swing room. Setting a watch records the drop. It does not deploy the anchor.";
  wrap.append(title, summary, list, form, clear, error, hint);
  return wrap;
}

function recentAlarms(model: ScreenModel): HTMLElement {
  const device = deviceClassForWidth(model.width);
  const open = historySectionOpen(device);
  const wrap = document.createElement("div");
  wrap.className = "recent-alarms";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "history-toggle";
  button.setAttribute("aria-expanded", open ? "true" : "false");
  button.setAttribute("aria-controls", "recent-alarms");
  const chevron = document.createElement("span");
  chevron.className = "chevron";
  chevron.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = "Recent";
  const count = document.createElement("span");
  count.className = "history-count";
  count.textContent = String(model.notices.length);
  button.append(chevron, label, count);
  const list = document.createElement("ul");
  list.id = "recent-alarms";
  list.className = "recent";
  list.hidden = !open;
  if (model.notices.length === 0) {
    const item = document.createElement("li");
    item.textContent = "Nothing sent yet.";
    list.append(item);
  }
  for (const notice of model.notices) {
    const item = document.createElement("li");
    const when = document.createElement("time");
    when.textContent = notice.at;
    item.append(when, document.createTextNode(notice.message));
    list.append(item);
  }
  button.addEventListener("click", () => {
    const next = button.getAttribute("aria-expanded") !== "true";
    setHistorySectionOpen(device, next);
    button.setAttribute("aria-expanded", next ? "true" : "false");
    list.hidden = !next;
  });
  wrap.append(button, list);
  return wrap;
}

function alarmsBody(model: ScreenModel): HTMLElement {
  const wrap = document.createElement("div");
  const title = document.createElement("h2");
  title.textContent = "Active";
  const list = document.createElement("div");
  if (model.alarms.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No active alarms.";
    list.append(empty);
  }
  for (const alarm of model.alarms) {
    const card = document.createElement("article");
    card.className = `alarm ${alarm.severity}${alarm.acknowledged ? " acked" : ""}`;
    const meta = document.createElement("p");
    meta.className = "meta";
    meta.textContent = `${alarm.severity}${alarm.acknowledged ? " · acknowledged" : ""}`;
    const message = document.createElement("p");
    message.textContent = alarm.message;
    card.append(meta, message);
    if (!alarm.acknowledged) {
      const button = document.createElement("button");
      button.className = "action secondary";
      button.type = "button";
      button.dataset.ack = alarm.id;
      button.textContent = "Acknowledge";
      card.append(button);
    }
    list.append(card);
  }
  wrap.append(title, list);
  return wrap;
}

function formatResolved(widget: Widget, value: unknown, model: ScreenModel): string {
  const decimals = numberSetting(widget.settings, "decimals", widget.type === "number" ? 1 : 0);
  const unit = widget.kind === "simple" ? widget.bindings[0]?.unit : undefined;
  if (widget.type === "switchState" || widget.type === "statusLight") {
    if (typeof value === "boolean") return value ? "On" : "Off";
    if (value === 1 || value === "on" || value === "true") return "On";
    if (value === 0 || value === "off" || value === "false") return "Off";
    return String(value);
  }
  if (value && typeof value === "object" && "latitude" in value && "longitude" in value) {
    const position = value as { latitude: number; longitude: number };
    return `${position.latitude.toFixed(5)}°   ${position.longitude.toFixed(5)}°`;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  if (widget.type === "socBattery" || unit === "percent") {
    const ratio = value > 1 ? value / 100 : value;
    return `${Math.round(ratio * 100)}%`;
  }
  if (unit === "kn") return metersPerSecondToKnots(value).toFixed(decimals);
  if (unit === "deg") {
    const degrees = wrapDegrees(radiansToDegrees(value));
    return `${degrees.toFixed(0)}°`;
  }
  if (widget.type === "compass") {
    let degrees = Math.round(radiansToDegrees(value) % 360);
    if (degrees < 0) degrees += 360;
    return `${degrees}°`;
  }
  const suffix = typeof widget.settings.suffix === "string" ? ` ${widget.settings.suffix}` : "";
  return `${value.toFixed(decimals)}${suffix}`;
}

function timerText(widget: Widget, now: number): string {
  if (widget.type === "countdown") {
    const target = widget.settings.target;
    if (typeof target !== "string") return "--";
    const end = Date.parse(target);
    if (Number.isNaN(end)) return "--";
    return formatDuration(end - now);
  }
  const started = widget.settings.started;
  if (typeof started !== "number") return "--";
  return formatDuration(now - started);
}

function formatDuration(ms: number): string {
  const sign = ms < 0 ? "-" : "";
  const total = Math.abs(Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const clock = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return hours > 0 ? `${sign}${hours}:${clock}` : `${sign}${clock}`;
}

function ratioOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const ratio = value > 1 ? value / 100 : value;
  return Math.min(1, Math.max(0, ratio));
}

function windModel(model: ScreenModel): WindModel {
  const pick = (key: keyof WindModel["readings"]) => {
    const path = model.paths[key] ?? PATHS[key];
    return path ? model.readings.get(path) : undefined;
  };
  return {
    now: model.now,
    staleAfterMs: 15_000,
    speedUnit: model.units.speed,
    depthUnit: model.units.depth,
    depthReference: model.depthReference,
    readings: {
      awa: pick("awa"),
      aws: pick("aws"),
      twaWater: pick("twaWater"),
      twaGround: pick("twaGround"),
      tws: pick("tws"),
      sog: pick("sog"),
      stw: pick("stw"),
      heading: pick("heading"),
      cog: pick("cog"),
      depth: pick("depth"),
      depthSurface: pick("depthSurface"),
    },
  };
}

function nightMode(mode: Page["night"], appNight: boolean): string {
  if (mode === "follow") return appNight ? "red" : "off";
  return mode;
}

function slotOrder(page: Page): string[] {
  if (page.template === "dashboard") return ["top", "grid"];
  return ["cells"];
}

function numberSetting(settings: Record<string, unknown>, key: string, fallback: number): number {
  const value = settings[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function iconButton(attr: string, id: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini";
  button.setAttribute(attr, id);
  button.textContent = label;
  return button;
}

export { CATALOG };
