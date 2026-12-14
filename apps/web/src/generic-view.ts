import {
  friendlyPathName,
  presentGeneric,
  resolveBinding,
  type GenericSettings,
  type GenericView,
  type QuantityUnit,
  type Widget,
} from "@sailboat/layout";
import { STREAM_STALE_MS } from "@sailboat/data-quality";
import { describeCurrent, formatPosition, readNumber } from "./header-status";
import { formatDataAge } from "./signalk";
import type { ScreenModel } from "./screen";

export function genericBody(widget: Widget, model: ScreenModel): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "generic";
  const title = document.createElement("h2");
  title.className = "widget-header";
  title.textContent = genericLabel(widget);
  wrap.append(title);
  if (widget.kind !== "simple") return wrap;
  const binding = widget.bindings[0];
  const resolved = binding ? resolveBinding(binding, model.now, (path) => model.readings.get(path)) : { status: "missing" as const };
  const held = resolved.status === "ok" || resolved.status === "stale" ? resolved.value : undefined;
  const heldAt = resolved.status === "stale" ? resolved.at : model.now;
  const position = positionText(held);
  if (position && resolved.status === "ok") {
    wrap.append(readout(position, "normal", false));
    return wrap;
  }
  if (position && resolved.status === "stale") {
    wrap.classList.add("is-stale");
    wrap.append(readout(`${position} · ${formatDataAge(model.now - heldAt)}`, "normal", true));
    return wrap;
  }
  if (resolved.status === "stale" && typeof resolved.value === "number" && Number.isFinite(resolved.value)) {
    const view = viewOf(widget.settings, binding?.unit);
    const presented = presentGeneric(resolved.value, view);
    const text = `${presented.text} · ${formatDataAge(model.now - resolved.at)}`;
    wrap.classList.add("is-stale");
    if (widget.settings.style === "number") {
      wrap.append(readout(text, "normal", true));
      appendHouseCurrent(wrap, widget, model);
      return wrap;
    }
    wrap.append(figure(widget.settings.style, presented.fraction ?? 0, "normal", text));
    appendHouseCurrent(wrap, widget, model);
    return wrap;
  }
  if (resolved.status !== "ok" || typeof resolved.value !== "number" || !Number.isFinite(resolved.value)) {
    wrap.classList.add("is-stale");
    wrap.append(readout("--", "normal", true));
    if (widget.settings.style !== "number") wrap.append(figure(widget.settings.style, 0, "normal", "--"));
    appendHouseCurrent(wrap, widget, model);
    return wrap;
  }
  const view = viewOf(widget.settings, binding?.unit);
  const presented = presentGeneric(resolved.value, view);
  if (widget.settings.style === "number") {
    wrap.append(readout(presented.text, presented.tone, false));
    appendHouseCurrent(wrap, widget, model);
    return wrap;
  }
  wrap.append(figure(widget.settings.style, presented.fraction ?? 0, presented.tone, presented.text));
  appendHouseCurrent(wrap, widget, model);
  return wrap;
}

function appendHouseCurrent(wrap: HTMLElement, widget: Widget, model: ScreenModel): void {
  if (widget.kind !== "simple") return;
  const path = widget.bindings[0]?.paths[0];
  if (!path || (path !== model.house.socPath && path !== model.house.voltagePath)) return;
  const line = document.createElement("p");
  line.className = "current-note";
  const reading = model.house.currentPath ? model.readings.get(model.house.currentPath) : undefined;
  const held = readNumber(reading, model.now, Number.POSITIVE_INFINITY);
  const fresh = readNumber(reading, model.now, STREAM_STALE_MS);
  const described = describeCurrent(held);
  if (described.direction === "missing") {
    line.textContent = "Current not available";
    line.classList.add("is-stale");
  } else if (fresh == null && reading) {
    line.textContent = `${described.words} · ${formatDataAge(model.now - reading.at)}`;
    line.classList.add("is-stale");
  } else {
    line.textContent = described.words;
    line.dataset.direction = described.direction;
  }
  wrap.append(line);
}

function genericLabel(widget: Widget): string {
  const header = widget.header?.trim();
  if (header) return header;
  const title = widget.title?.trim();
  if (title) return title;
  if (widget.kind === "simple") {
    const path = widget.bindings[0]?.paths[0];
    if (path) return friendlyPathName(path);
  }
  return "Value";
}

function viewOf(settings: GenericSettings, displayUnit: QuantityUnit | undefined): GenericView {
  return {
    format: settings.format,
    decimals: settings.decimals,
    style: settings.style,
    min: settings.min,
    max: settings.max,
    warn: settings.warn,
    alarm: settings.alarm,
    thresholdSide: settings.thresholdSide,
    sourceUnit: settings.sourceUnit,
    displayUnit,
  };
}

function positionText(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const position = value as { latitude?: unknown; longitude?: unknown };
  if (typeof position.latitude !== "number" || typeof position.longitude !== "number") return null;
  if (!Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) return null;
  return formatPosition(position.latitude, position.longitude);
}

function readout(text: string, tone: string, stale: boolean): HTMLElement {
  const paragraph = document.createElement("p");
  paragraph.className = `value large${stale ? " is-stale" : ""}${tone === "normal" ? "" : ` ${tone}`}`;
  paragraph.textContent = text;
  return paragraph;
}

function figure(style: "bar" | "gauge", fraction: number, tone: string, text: string): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = `generic-${style}`;
  if (style === "bar") {
    const value = document.createElement("p");
    value.className = `value${tone === "normal" ? "" : ` ${tone}`}`;
    value.textContent = text;
    const bar = document.createElement("div");
    bar.className = "bar";
    const fill = document.createElement("div");
    fill.style.width = `${Math.round(fraction * 100)}%`;
    if (tone !== "normal") fill.className = tone;
    bar.append(fill);
    wrap.append(value, bar);
    return wrap;
  }
  const clamped = Math.min(1, Math.max(0, fraction));
  const length = Math.PI * 46;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 120 74");
  svg.setAttribute("class", "gauge");
  svg.setAttribute("role", "img");
  const track = document.createElementNS("http://www.w3.org/2000/svg", "path");
  track.setAttribute("class", "gauge-track");
  track.setAttribute("d", "M 14 62 A 46 46 0 0 1 106 62");
  const arc = document.createElementNS("http://www.w3.org/2000/svg", "path");
  arc.setAttribute("class", `gauge-value${tone === "normal" ? "" : ` ${tone}`}`);
  arc.setAttribute("d", "M 14 62 A 46 46 0 0 1 106 62");
  arc.setAttribute("stroke-dasharray", `${(clamped * length).toFixed(2)} ${length.toFixed(2)}`);
  const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
  label.setAttribute("class", `gauge-readout${tone === "normal" ? "" : ` ${tone}`}`);
  label.setAttribute("x", "60");
  label.setAttribute("y", "56");
  label.setAttribute("text-anchor", "middle");
  label.textContent = text;
  svg.append(track, arc, label);
  wrap.append(svg);
  return wrap;
}
