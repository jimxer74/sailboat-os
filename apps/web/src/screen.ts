import {
  addSlotCells,
  clampSpan,
  columnsForWidth,
  deviceClassForWidth,
  type Layout,
  type Page,
  type Reading,
  type Row,
  type Widget,
} from "@sailboat/layout";
import type { AisContact, AisLimits } from "./ais";
import { DEFAULT_AIS_LIMITS } from "./ais";
import { aisBody } from "./ais-view";
import { historySectionOpen, setHistorySectionOpen } from "./alarm-history-pref";
import { CATALOG, IMPLEMENTED, catalogEntry } from "./catalog";
import { genericBody } from "./generic-view";
import { mapUsesFullRow } from "./map-logic";
import { mountMap, updateMap } from "./map-view";
import { pagesForDevice } from "./pages";
import { houseBatteriesBody } from "./house-batteries";
import { paintWind, windInstrumentHtml, type AwaRange, type DepthReference, type DepthUnit, type SpeedUnit, type WindModel } from "./wind";
import { buildWindAis, loadWindAis } from "./wind-ais";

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
  awa: AwaRange | null;
  house: {
    socPath?: string;
    voltagePath?: string | null;
    currentPath?: string | null;
    batteries: { id: string; label: string; path: string }[];
  };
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
      const wind = article.querySelector(".wind-stack");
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
    if (type === "generic") {
      const tools = article.querySelector(".widget-tools");
      const widget = findWidget(model, article.dataset.widget ?? "");
      article.replaceChildren();
      if (tools) article.append(tools);
      if (widget) article.append(genericBody(widget, model));
      continue;
    }
    if (type === "miniMap") {
      const host = article.querySelector<HTMLElement>(".sail-map");
      if (host) updateMap(host, model);
      else article.append(mapHost(model));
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
    if (type === "houseBatteries") {
      const tools = article.querySelector(".widget-tools");
      article.replaceChildren();
      if (tools) article.append(tools);
      article.append(houseBatteriesBody(model));
      continue;
    }
    if (type === "alarms") {
      const tools = article.querySelector(".widget-tools");
      const widget = findWidget(model, article.dataset.widget ?? "");
      article.replaceChildren();
      if (tools) article.append(tools);
      article.append(alarmsCompound(model, widget));
    }
  }
}

function findWidget(model: ScreenModel, id: string): Widget | undefined {
  for (const page of model.layout.pages) {
    for (const row of page.rows) {
      const found = row.widgets.find((widget) => widget.id === id);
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
  const root = document.createElement("div");
  root.className = "layout-page";
  root.dataset.night = nightMode(page.night, model.appNight);
  page.rows.forEach((row, index) => {
    const block = document.createElement("section");
    block.className = "layout-row";
    block.dataset.row = row.id;
    if (model.editing) block.append(rowControls(row, index, page.rows.length));
    const columns = columnsForWidth(row.columns, model.width);
    const slot = document.createElement("div");
    slot.className = "layout-slot";
    slot.dataset.columns = String(columns);
    slot.style.setProperty("--cols", String(columns));
    row.widgets.forEach((widget, widgetIndex) => {
      slot.append(
        renderWidget(widget, model, columns, {
          left: widgetIndex > 0,
          right: widgetIndex < row.widgets.length - 1,
          up: index > 0,
          down: index < page.rows.length - 1,
        }),
      );
    });
    if (model.editing) {
      const spans = row.widgets.map((widget) => clampSpan(numberSetting(widget.settings, "colSpan", 1), columns));
      for (const cell of addSlotCells(spans, columns)) {
        const add = document.createElement("button");
        add.type = "button";
        add.className = "add-widget";
        add.dataset.addWidget = row.id;
        add.textContent = "Add widget";
        add.dataset.gridRow = String(cell.row);
        add.dataset.gridColumn = String(cell.column);
        add.style.gridRow = String(cell.row);
        add.style.gridColumn = `${cell.column} / span 1`;
        slot.append(add);
      }
    }
    block.append(slot);
    root.append(block);
  });
  if (model.editing) {
    const addRow = document.createElement("button");
    addRow.type = "button";
    addRow.className = "add-row";
    addRow.dataset.addRow = "true";
    addRow.textContent = "Add row";
    root.append(addRow);
  }
  host.append(root);
  const wind = host.querySelector(".wind-stack");
  if (wind) paintWind(windModel(model), wind);
}

function rowControls(row: Row, index: number, count: number): HTMLElement {
  const strip = document.createElement("div");
  strip.className = "row-controls";
  const columns = document.createElement("select");
  columns.dataset.rowColumns = row.id;
  columns.setAttribute("aria-label", "Columns");
  for (const countOption of [1, 2, 3, 4, 5, 6] as const) {
    const option = document.createElement("option");
    option.value = String(countOption);
    option.textContent = String(countOption);
    if (row.columns === countOption) option.selected = true;
    columns.append(option);
  }
  strip.append(columns);
  strip.append(rowButton("Up", row.id, "up", index === 0));
  strip.append(rowButton("Down", row.id, "down", index === count - 1));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "mini";
  remove.dataset.deleteRow = row.id;
  remove.textContent = "Delete";
  strip.append(remove);
  return strip;
}

function rowButton(label: string, rowId: string, direction: "up" | "down", disabled: boolean): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini";
  button.dataset.moveRow = rowId;
  button.dataset.move = direction;
  button.textContent = label;
  button.disabled = disabled;
  return button;
}

function renderWidget(
  widget: Widget,
  model: ScreenModel,
  columns: number,
  moves: { left: boolean; right: boolean; up: boolean; down: boolean },
): HTMLElement {
  const article = document.createElement("article");
  article.className = widget.type === "windDial" ? "widget wind-widget" : "widget";
  article.dataset.widget = widget.id;
  article.dataset.type = widget.type;
  const span = clampSpan(numberSetting(widget.settings, "colSpan", 1), columns);
  if (widget.type === "miniMap" && mapUsesFullRow(model.width)) article.style.gridColumn = "1 / -1";
  else if (span > 1) article.style.gridColumn = `span ${span}`;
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
    if (widget.kind === "simple") tools.append(iconButton("data-bind-widget", widget.id, "Settings"));
    if (moves.left) tools.append(moveButton(widget.id, "left", "Left"));
    if (moves.right) tools.append(moveButton(widget.id, "right", "Right"));
    if (moves.up) tools.append(moveButton(widget.id, "up", "Up"));
    if (moves.down) tools.append(moveButton(widget.id, "down", "Down"));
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
  return genericBody(widget, model);
}

function compoundBody(widget: Widget, model: ScreenModel): HTMLElement {
  if (widget.type === "windDial") {
    const stack = document.createElement("div");
    stack.className = "wind-stack";
    const card = document.createElement("div");
    card.className = "wind-card";
    const body = windBody();
    const ais = body.querySelector("#wind-ais");
    ais?.remove();
    card.append(heading(widget), body);
    stack.append(card);
    if (ais) stack.append(ais);
    return stack;
  }
  if (widget.type === "anchorWatch") return anchorBody(model, displayHeader(widget));
  if (widget.type === "alarms") return alarmsCompound(model, widget);
  if (widget.type === "aisTargets") return aisCompound(model, widget);
  if (widget.type === "miniMap") return mapHost(model, displayHeader(widget));
  if (widget.type === "houseBatteries") return houseBatteriesBody(model, displayHeader(widget));
  const wrap = document.createElement("div");
  wrap.append(heading(widget));
  const note = document.createElement("p");
  note.textContent = "Coming later. This compound widget does not show estimated data.";
  wrap.append(note);
  return wrap;
}

function mapHost(model: ScreenModel, label = "Chart"): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "map-frame";
  const title = document.createElement("h2");
  title.className = "widget-header";
  title.textContent = label;
  const host = document.createElement("div");
  host.className = "sail-map";
  wrap.append(title, host);
  mountMap(host, model);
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

function windBody(): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "widget-wind";
  wrap.innerHTML = windInstrumentHtml();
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
    awa: model.awa,
    alarming: model.alarms.some((alarm) => alarm.id === "awa-range"),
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
    ais: windAisMarkers(model, pick("heading"), pick("cog"), pick("sog")),
  };
}

function windAisMarkers(
  model: ScreenModel,
  heading: { value: unknown; at: number } | undefined,
  cog: { value: unknown; at: number } | undefined,
  sog: { value: unknown; at: number } | undefined,
): WindModel["ais"] {
  const position = asLatLon(model.readings.get(model.paths.position ?? "navigation.position"));
  const headingRad = freshRad(heading, model.now) ?? freshRad(cog, model.now);
  const cogRad = freshRad(cog, model.now);
  const sogMps = freshRad(sog, model.now);
  return buildWindAis({
    contacts: model.ais,
    own: {
      latitude: position?.value.latitude,
      longitude: position?.value.longitude,
      cogRad: cogRad ?? undefined,
      sogMps: sogMps ?? undefined,
      fixAt: position?.at,
    },
    limits: model.aisLimits ?? DEFAULT_AIS_LIMITS,
    now: model.now,
    headingRad,
    settings: loadWindAis(),
    selectedId: null,
  }).markers;
}

function freshRad(reading: { value: unknown; at: number } | undefined, now: number): number | null {
  if (!reading || now - reading.at > 15_000 || typeof reading.value !== "number") return null;
  return reading.value;
}

function nightMode(mode: Page["night"], appNight: boolean): string {
  if (mode === "follow") return appNight ? "red" : "off";
  return mode;
}

function moveButton(id: string, direction: "left" | "right" | "up" | "down", label: string): HTMLButtonElement {
  const button = iconButton("data-move-widget", id, label);
  button.dataset.move = direction;
  return button;
}

function numberSetting(settings: object, key: string, fallback: number): number {
  const value = (settings as Record<string, unknown>)[key];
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
