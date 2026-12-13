import {
  metersPerSecondToKnots,
  radiansToDegrees,
  trueWindFromApparent,
  wrapDegrees,
} from "./units";
import { aisInfoRows, aisTargetIdFromClick, aisTriangleMarkup, resolveSelection, type WindAisMarker } from "./wind-ais";

export type SpeedUnit = "kn" | "m/s";
export type DepthUnit = "m" | "ft";
export type DepthReference = "belowTransducer" | "belowSurface";

export type Stamped = { value: unknown; at: number };

export type AwaRange = {
  enabled: boolean;
  minDeg: number;
  maxDeg: number;
  delayS: number;
  hysteresisDeg: number;
};

export type WindReadings = {
  awa?: Stamped;
  aws?: Stamped;
  twaWater?: Stamped;
  twaGround?: Stamped;
  tws?: Stamped;
  sog?: Stamped;
  stw?: Stamped;
  heading?: Stamped;
  cog?: Stamped;
  depth?: Stamped;
  depthSurface?: Stamped;
};

export type WindModel = {
  now: number;
  staleAfterMs: number;
  speedUnit: SpeedUnit;
  depthUnit: DepthUnit;
  depthReference: DepthReference;
  awa: AwaRange | null;
  alarming: boolean;
  readings: WindReadings;
  ais?: WindAisMarker[];
};

export type DialState = {
  awaDeg: number | null;
  twaDeg: number | null;
  range: AwaRange | null;
  /** Apparent wind is outside the enabled range. The engine may still be waiting out its delay. */
  outside: boolean;
  /** Boat heading in degrees, 0 at north. Null draws the rose with north at the bow. */
  headingDeg?: number | null;
  ais?: WindAisMarker[];
};

type CentreMode = "auto" | "true" | "apparent";
let centreMode: CentreMode = "auto";
let scope: ParentNode | null = null;
let selectedAisId: string | null = null;
let lastModel: WindModel | null = null;

function el<T extends Element = HTMLElement>(id: string): T | null {
  const escaped = typeof CSS === "undefined" ? id : CSS.escape(id);
  return scope?.querySelector(`#${escaped}`) ?? null;
}

export function windInstrumentHtml(): string {
  return `
    <button type="button" id="awa-config-open" class="awa-gear" aria-label="Wind alarm settings">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path fill="currentColor" d="M19.4 13.5a7.7 7.7 0 0 0 .1-1.5 7.7 7.7 0 0 0-.1-1.5l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.6-1.5l-.4-2.5h-4l-.4 2.5a7.6 7.6 0 0 0-2.6 1.5l-2.4-1-2 3.4 2 1.6a7.7 7.7 0 0 0-.1 1.5 7.7 7.7 0 0 0 .1 1.5l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.6-1.5l2.4 1 2-3.4-2-1.6zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/>
      </svg>
    </button>
    <p id="wind-hint" class="hint"></p>
    <div class="hdg-row">
      <p><span>HDG</span> <strong id="wind-hdg">--</strong></p>
      <p><span>COG</span> <strong id="wind-cog">--</strong></p>
    </div>
    <div id="wind-dial">
      <div id="wind-svg"></div>
      <button type="button" id="wind-centre" class="wind-centre" aria-label="Toggle true and apparent wind speed">
        <span id="wind-centre-label">TRUE WIND</span>
        <strong id="wind-centre-value">--</strong>
        <span id="wind-centre-unit">kn</span>
      </button>
    </div>
    <p id="wind-summary" class="sr-only"></p>
    <div class="wind-foot">
      <p class="speed-read"><span>SOG</span><strong><span id="wind-sog">--</span><span id="wind-sog-unit" class="unit"> kn</span></strong></p>
      <p class="speed-read speed-read-right"><span>STW</span><strong><span id="wind-stw">--</span><span id="wind-stw-unit" class="unit"> kn</span></strong></p>
    </div>
    <section id="wind-ais" class="wind-ais" hidden>
      <header class="wind-ais-head">
        <h2 id="wind-ais-name">AIS</h2>
        <p id="wind-ais-mmsi"></p>
      </header>
      <div id="wind-ais-facts" class="wind-ais-facts"></div>
    </section>
    <dialog id="awa-config" class="awa-config">
      <form id="awa-config-form">
        <p class="eyebrow">Apparent wind alarm</p>
        <label class="check"><input id="awa-enabled" name="enabled" type="checkbox" /> Enabled</label>
        <label>Minimum |AWA|, degrees <input id="awa-min" name="minDeg" type="number" min="0" max="179" step="1" required /></label>
        <label>Maximum |AWA|, degrees <input id="awa-max" name="maxDeg" type="number" min="1" max="180" step="1" required /></label>
        <label>Delay before alarm, seconds <input id="awa-delay" name="delayS" type="number" min="0" max="600" step="1" value="10" required /></label>
        <label>Hysteresis, degrees <input id="awa-hysteresis" name="hysteresisDeg" type="number" min="0" max="40" step="1" value="3" required /></label>
        <p class="hint">The same range applies on port and starboard. This raises an alarm only. It does not steer.</p>
        <p id="awa-error" class="error" hidden></p>
        <div class="awa-actions">
          <button type="submit" class="action">Save</button>
          <button type="button" class="action secondary" data-awa-close>Close</button>
        </div>
      </form>
    </dialog>`;
}

export function dialMarkup(state: DialState): string {
  const parts: string[] = [];
  parts.push(`<svg class="wind-instrument" viewBox="-64 -64 368 368" role="img">`);
  parts.push(`<circle class="bezel" cx="120" cy="120" r="112"/>`);
  parts.push(`<circle class="face" cx="120" cy="120" r="100"/>`);
  parts.push(band(20, 60, 98, 86, "sector close-stbd"));
  parts.push(band(-60, -20, 98, 86, "sector close-port"));
  parts.push(band(130, 170, 98, 86, "sector downwind"));
  parts.push(band(-170, -130, 98, 86, "sector downwind"));
  if (state.range?.enabled) {
    const alarm = state.outside ? " alarm" : "";
    parts.push(band(state.range.minDeg, state.range.maxDeg, 104, 99, `awa-band${alarm}`));
    parts.push(band(-state.range.maxDeg, -state.range.minDeg, 104, 99, `awa-band${alarm}`));
  }
  for (let deg = 0; deg < 360; deg += 5) {
    const major = deg % 30 === 0;
    const mid = deg % 10 === 0;
    const inner = major ? 86 : mid ? 90 : 93;
    const [x1, y1] = pt(deg > 180 ? deg - 360 : deg, inner);
    const [x2, y2] = pt(deg > 180 ? deg - 360 : deg, 100);
    const shown = deg === 0 || deg === 180 ? deg : deg > 180 ? 360 - deg : deg;
    const cls = major ? "tick major" : mid ? "tick mid" : "tick minor";
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`);
    if (major && (deg <= 180)) {
      const [lx, ly] = pt(deg === 0 ? 0 : deg === 180 ? 180 : deg, 74);
      parts.push(`<text x="${lx}" y="${ly}" class="tick-label">${shown}</text>`);
      if (deg !== 0 && deg !== 180) {
        const [px, py] = pt(-deg, 74);
        parts.push(`<text x="${px}" y="${py}" class="tick-label">${shown}</text>`);
      }
    }
  }
  parts.push(compassRingMarkup(state.headingDeg ?? null));
  parts.push(`<path class="hull" d="M120,78 L130,114 L125,128 L115,128 L110,114 Z"/>`);
  parts.push(`<path class="hull-line" d="M120,90 L120,124"/>`);
  parts.push(needle("twa-pointer", "twa-needle", "T", state.twaDeg));
  parts.push(needle("awa-pointer", state.outside ? "awa-needle alarm" : "awa-needle", "A", state.awaDeg));
  for (const marker of state.ais ?? []) parts.push(aisTriangleMarkup(marker));
  parts.push(`</svg>`);
  return parts.join("");
}

export function paintWind(model: WindModel, root: ParentNode = scope ?? document): void {
  scope = root;
  lastModel = model;
  const ais = withSelection(model.ais ?? []);
  const fresh = (reading: Stamped | undefined) => freshNumber(reading, model.now, model.staleAfterMs);
  const awa = fresh(model.readings.awa);
  const aws = fresh(model.readings.aws);
  const stw = fresh(model.readings.stw);
  const publishedWater = fresh(model.readings.twaWater);
  const publishedGround = fresh(model.readings.twaGround);
  const publishedSpeed = fresh(model.readings.tws);

  let twa: number | null = null;
  let tws: number | null = null;
  let computed = false;
  if (publishedWater != null && publishedSpeed != null) {
    twa = publishedWater;
    tws = publishedSpeed;
  } else if (publishedGround != null && publishedSpeed != null) {
    twa = publishedGround;
    tws = publishedSpeed;
  } else if (awa != null && aws != null && stw != null) {
    const derived = trueWindFromApparent(awa, aws, stw);
    twa = derived.twaRad;
    tws = derived.twsMps;
    computed = true;
  }

  const heading = fresh(model.readings.heading);
  const cog = fresh(model.readings.cog);
  const sog = fresh(model.readings.sog);
  const awaDeg = awa == null ? null : wrapDegrees(radiansToDegrees(awa));
  const twaDeg = twa == null ? null : wrapDegrees(radiansToDegrees(twa));
  const outside = awaOutside(awaDeg, model.awa);
  const host = el("wind-svg");
  if (host) {
    host.innerHTML = dialMarkup({
      awaDeg,
      twaDeg,
      range: model.awa,
      outside: outside || model.alarming,
      headingDeg: heading == null && cog == null ? null : wrapDegrees(radiansToDegrees((heading ?? cog) as number)),
      ais,
    });
  }
  paintAisInfo(ais);

  const showTrue = centreMode === "true" || (centreMode === "auto" && tws != null);
  const centreSpeed = showTrue ? tws : aws;
  setText("wind-centre-label", showTrue ? "TRUE WIND" : "APPARENT WIND");
  setText("wind-centre-value", formatSpeed(centreSpeed, model.speedUnit));
  setText("wind-centre-unit", model.speedUnit === "kn" ? "kn" : "m/s");
  const centre = el("wind-centre-value");
  centre?.classList.toggle("is-stale", centreSpeed == null);

  setReadout("wind-hdg", heading == null ? null : formatCompass(heading), heading == null);
  setReadout("wind-cog", cog == null ? null : formatCompass(cog), cog == null);
  const speedName = model.speedUnit === "kn" ? "kn" : "m/s";
  setReadout("wind-sog", formatSpeed(sog, model.speedUnit), sog == null);
  setReadout("wind-stw", formatSpeed(stw, model.speedUnit), stw == null);
  setText("wind-sog-unit", speedName);
  setText("wind-stw-unit", speedName);

  const hint = el("wind-hint");
  if (hint) {
    hint.textContent =
      awa == null && twa == null
        ? "No wind instrument is confirmed on this boat. The dial stays blank until Signal K publishes wind."
        : computed
          ? "True wind is computed from apparent wind and speed through the water."
          : "";
  }
  const summary = el("wind-summary");
  if (summary) {
    summary.textContent = [
      `Apparent wind ${aws == null ? "missing" : `${formatSpeed(aws, model.speedUnit)} ${speedName}`} from ${awa == null ? "an unknown angle" : formatSigned(awa)}.`,
      `True wind ${tws == null ? "missing" : `${formatSpeed(tws, model.speedUnit)} ${speedName}`}${computed ? ", computed," : ""} from ${twa == null ? "an unknown angle" : formatSigned(twa)}.`,
    ].join(" ");
  }
  ensureControls(model);
}

export function awaOutside(awaDeg: number | null, range: AwaRange | null): boolean {
  if (awaDeg == null || !range?.enabled) return false;
  const abs = Math.abs(awaDeg);
  return abs < range.minDeg || abs > range.maxDeg;
}

function withSelection(markers: WindAisMarker[]): WindAisMarker[] {
  const chosen = resolveSelection(
    markers.map((marker) => marker.id),
    markers.map((marker) => marker.cpaNm),
    selectedAisId,
  );
  selectedAisId = chosen;
  return markers.map((marker) => ({ ...marker, selected: marker.id === chosen }));
}

function paintAisInfo(markers: WindAisMarker[]): void {
  const box = el<HTMLElement>("wind-ais");
  const name = el("wind-ais-name");
  const facts = el("wind-ais-facts");
  if (!box || !facts) return;
  const focus = markers.find((marker) => marker.selected) ?? null;
  box.hidden = focus == null;
  if (!focus || !name) {
    box.classList.remove("ais-alarmed");
    return;
  }
  // Red border while the data block shows a target that caused the AIS CPA alarm.
  box.classList.toggle("ais-alarmed", focus.alarmed === true);
  if (focus.alarmed === true) box.setAttribute("data-ais-alarmed", "true");
  else box.removeAttribute("data-ais-alarmed");
  name.textContent = focus.label;
  const doc = box.ownerDocument;
  const mmsi = el("wind-ais-mmsi");
  facts.replaceChildren();
  for (const [label, value] of aisInfoRows(focus)) {
    if (label === "Name") continue;
    if (label === "MMSI") {
      if (mmsi) mmsi.textContent = value === "--" ? "" : `MMSI ${value}`;
      continue;
    }
    const field = doc.createElement("div");
    field.className = "wind-ais-field";
    const term = doc.createElement("span");
    term.textContent = label;
    const data = doc.createElement("span");
    data.textContent = value;
    field.append(term, data);
    facts.append(field);
  }
}

function ensureControls(model: WindModel): void {
  const open = el<HTMLButtonElement>("awa-config-open");
  const centre = el<HTMLButtonElement>("wind-centre");
  const dialog = el<HTMLDialogElement>("awa-config");
  const form = el<HTMLFormElement>("awa-config-form");
  const svgHost = el<HTMLElement>("wind-svg");
  if (svgHost && !svgHost.dataset.aisWired) {
    svgHost.dataset.aisWired = "1";
    svgHost.addEventListener("click", (event) => {
      const id = aisTargetIdFromClick(event.target);
      if (!id || !lastModel) return;
      selectedAisId = id;
      paintWind(lastModel);
    });
  }
  if (centre && !centre.dataset.wired) {
    centre.dataset.wired = "1";
    centre.addEventListener("click", () => {
      centreMode = centreMode === "apparent" ? "true" : "apparent";
    });
  }
  if (open && dialog && !open.dataset.wired) {
    open.dataset.wired = "1";
    open.addEventListener("click", () => {
      fillAwaForm(model.awa);
      openConfigDialog(dialog);
    });
  }
  const close = scope?.querySelector<HTMLButtonElement>("[data-awa-close]");
  if (close && dialog && !close.dataset.wired) {
    close.dataset.wired = "1";
    close.addEventListener("click", () => closeDialog(dialog));
  }
  if (form && dialog && !form.dataset.wired) {
    form.dataset.wired = "1";
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveAwaForm(form, dialog);
    });
  }
  if (dialog?.open !== true) fillAwaForm(model.awa);
}

function fillAwaForm(range: AwaRange | null): void {
  const enabled = el<HTMLInputElement>("awa-enabled");
  const min = el<HTMLInputElement>("awa-min");
  const max = el<HTMLInputElement>("awa-max");
  const delay = el<HTMLInputElement>("awa-delay");
  const hysteresis = el<HTMLInputElement>("awa-hysteresis");
  if (!enabled || !min || !max || !delay || !hysteresis) return;
  const source = range ?? { enabled: false, minDeg: 30, maxDeg: 60, delayS: 10, hysteresisDeg: 3 };
  enabled.checked = source.enabled;
  min.value = String(source.minDeg);
  max.value = String(source.maxDeg);
  delay.value = String(source.delayS);
  hysteresis.value = String(source.hysteresisDeg);
}

async function saveAwaForm(form: HTMLFormElement, dialog: HTMLDialogElement): Promise<void> {
  const data = new FormData(form);
  const body = {
    enabled: form.querySelector<HTMLInputElement>("#awa-enabled")?.checked ?? false,
    minDeg: Number(data.get("minDeg")),
    maxDeg: Number(data.get("maxDeg")),
    delayS: Number(data.get("delayS")),
    hysteresisDeg: Number(data.get("hysteresisDeg")),
  };
  const error = el("awa-error");
  try {
    const response = await fetch("/api/awa", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (error) {
        error.hidden = false;
        error.textContent = payload?.error ?? "Could not save the wind alarm.";
      }
      return;
    }
    if (error) error.hidden = true;
    closeDialog(dialog);
  } catch {
    if (error) {
      error.hidden = false;
      error.textContent = "Could not reach the alarm engine.";
    }
  }
}

export function openConfigDialog(dialog: { showModal?: () => void; setAttribute: (name: string, value: string) => void }): void {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function closeDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === "function") dialog.close();
  dialog.removeAttribute("open");
}

const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** Boat-up angle of a true compass bearing. Missing heading leaves north at the bow. */
export function compassDialAngle(trueDeg: number, headingDeg: number | null): number {
  const heading = headingDeg == null || !Number.isFinite(headingDeg) ? 0 : headingDeg;
  return wrapDegrees(trueDeg - heading);
}

export function compassRingMarkup(headingDeg: number | null): string {
  const heading = headingDeg == null || !Number.isFinite(headingDeg) ? null : headingDeg;
  const parts: string[] = [];
  parts.push(`<g class="compass-ring" data-compass-heading="${heading == null ? "" : round(heading)}">`);
  parts.push(`<circle class="compass-arc" cx="120" cy="120" r="122"/>`);
  for (let deg = 0; deg < 360; deg += 10) {
    const at = compassDialAngle(deg, heading);
    const major = deg % 30 === 0;
    const [x1, y1] = pt(at, major ? 116 : 118);
    const [x2, y2] = pt(at, major ? 126 : 123);
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="compass-tick${major ? " major" : ""}"/>`);
  }
  for (let index = 0; index < COMPASS_POINTS.length; index += 1) {
    const label = COMPASS_POINTS[index] ?? "N";
    const at = compassDialAngle(index * 45, heading);
    const [x, y] = pt(at, 136);
    const kind = label === "N" ? "compass-label cardinal north" : index % 2 === 0 ? "compass-label cardinal" : "compass-label";
    parts.push(`<text x="${x}" y="${y}" class="${kind}">${label}</text>`);
  }
  for (let deg = 30; deg < 360; deg += 30) {
    if (deg % 90 === 0) continue;
    const at = compassDialAngle(deg, heading);
    const [x, y] = pt(at, 136);
    parts.push(`<text x="${x}" y="${y}" class="compass-label degree">${String(deg).padStart(3, "0")}</text>`);
  }
  parts.push(`</g>`);
  return parts.join("");
}

function needle(id: string, className: string, label: string, degrees: number | null): string {
  const hidden = degrees == null ? ` visibility="hidden"` : "";
  const turn = degrees == null ? 0 : round(degrees);
  return `<g id="${id}" class="${className}" transform="rotate(${turn} 120 120)"${hidden}><polygon points="120,8 107,32 133,32"/><text x="120" y="24" class="needle-tag">${label}</text></g>`;
}

function band(start: number, end: number, outer: number, inner: number, className: string): string {
  const [x1, y1] = pt(start, outer);
  const [x2, y2] = pt(end, outer);
  const [x3, y3] = pt(end, inner);
  const [x4, y4] = pt(start, inner);
  const span = ((end - start) % 360 + 360) % 360;
  const large = span > 180 ? 1 : 0;
  return `<path class="${className}" d="M ${x1} ${y1} A ${outer} ${outer} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${large} 0 ${x4} ${y4} Z"/>`;
}

function pt(deg: number, radius: number): [string, string] {
  const rad = (deg * Math.PI) / 180;
  return [round(120 + radius * Math.sin(rad)), round(120 - radius * Math.cos(rad))];
}

function round(value: number): string {
  return value.toFixed(2);
}

function freshNumber(reading: Stamped | undefined, now: number, staleAfterMs: number): number | null {
  if (!reading || typeof reading.value !== "number" || !Number.isFinite(reading.value)) return null;
  if (now - reading.at > staleAfterMs) return null;
  return reading.value;
}

function formatSpeed(metersPerSecond: number | null, unit: SpeedUnit): string {
  if (metersPerSecond == null) return "--";
  const value = unit === "kn" ? metersPerSecondToKnots(metersPerSecond) : metersPerSecond;
  return value.toFixed(1);
}

function formatCompass(radians: number): string {
  let degrees = Math.round(radiansToDegrees(radians) % 360);
  if (degrees < 0) degrees += 360;
  return `${degrees}°`;
}

function formatSigned(radians: number): string {
  const degrees = Math.round(wrapDegrees(radiansToDegrees(radians)));
  if (degrees > 0) return `+${degrees}°`;
  return `${degrees}°`;
}

function setReadout(id: string, text: string | null, stale: boolean): void {
  const node = el(id);
  if (!node) return;
  node.textContent = text ?? "--";
  node.classList.toggle("is-stale", stale || text == null || text === "--");
}

function setText(id: string, text: string): void {
  const node = el(id);
  if (node) node.textContent = text;
}
