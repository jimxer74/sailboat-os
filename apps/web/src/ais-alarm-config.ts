/**
 * #config card for the deterministic AIS CPA/TCPA alarm in services/alarm-engine.
 * This is the hard alarm. Watchkeeper advisory thresholds live elsewhere and
 * are not changed here.
 */

export type AisAlarmConfig = {
  enabled: boolean;
  warnCpaNm: number;
  alarmCpaNm: number;
  tcpaMin: number;
  minTargetSogKn: number;
  ignoreMooredOrAnchored: boolean;
  delayS: number;
  hysteresisNm: number;
};

export type AisAlarmLimits = Omit<AisAlarmConfig, "enabled">;
export type AisAlarmPresetId = "offshore" | "coastal";

/** Mirrors AIS_ALARM_PRESETS in services/alarm-engine/src/ais-alarm-config.ts. A test keeps them equal. */
export const AIS_ALARM_PRESETS: Readonly<Record<AisAlarmPresetId, Readonly<AisAlarmLimits>>> = {
  offshore: { warnCpaNm: 1, alarmCpaNm: 0.5, tcpaMin: 30, minTargetSogKn: 0.5, ignoreMooredOrAnchored: true, delayS: 10, hysteresisNm: 0.1 },
  coastal: { warnCpaNm: 0.5, alarmCpaNm: 0.25, tcpaMin: 15, minTargetSogKn: 0.5, ignoreMooredOrAnchored: true, delayS: 10, hysteresisNm: 0.05 },
};

export const DEFAULT_AIS_ALARM_CONFIG: AisAlarmConfig = { enabled: false, ...AIS_ALARM_PRESETS.offshore };

const PRESET_LABELS: Record<AisAlarmPresetId, string> = { offshore: "Offshore", coastal: "Coastal" };

type NumberKey = Exclude<keyof AisAlarmLimits, "ignoreMooredOrAnchored">;

type NumberField = { key: NumberKey; id: string; label: string; min: number; max: number; minExclusive: boolean; step: string };

export const AIS_ALARM_NUMBER_FIELDS: readonly NumberField[] = [
  { key: "warnCpaNm", id: "ais-alarm-warn", label: "Warn CPA (NM)", min: 0, max: 10, minExclusive: true, step: "0.01" },
  { key: "alarmCpaNm", id: "ais-alarm-alarm", label: "Alarm CPA (NM)", min: 0, max: 10, minExclusive: true, step: "0.01" },
  { key: "tcpaMin", id: "ais-alarm-tcpa", label: "TCPA window (min)", min: 0, max: 120, minExclusive: true, step: "1" },
  { key: "minTargetSogKn", id: "ais-alarm-min-sog", label: "Min target speed (kn)", min: 0, max: 30, minExclusive: false, step: "0.1" },
  { key: "delayS", id: "ais-alarm-delay", label: "Raise delay (s)", min: 0, max: 600, minExclusive: false, step: "1" },
  { key: "hysteresisNm", id: "ais-alarm-hysteresis", label: "Clear hysteresis (NM)", min: 0, max: 1, minExclusive: false, step: "0.01" },
];

export function matchAisAlarmPreset(config: AisAlarmLimits): AisAlarmPresetId | "custom" {
  for (const id of Object.keys(AIS_ALARM_PRESETS) as AisAlarmPresetId[]) {
    const preset = AIS_ALARM_PRESETS[id];
    if ((Object.keys(preset) as (keyof AisAlarmLimits)[]).every((key) => preset[key] === config[key])) return id;
  }
  return "custom";
}

export type AisAlarmFormValues = { enabled: boolean; ignoreMooredOrAnchored: boolean } & Record<NumberKey, string>;

export type AisAlarmValidation =
  | { ok: true; config: AisAlarmConfig }
  | { ok: false; error: string; field: string };

/** Same limits as the alarm engine. A blank box is an error, never 0. */
export function validateAisAlarm(values: AisAlarmFormValues): AisAlarmValidation {
  const numbers = {} as Record<NumberKey, number>;
  for (const field of AIS_ALARM_NUMBER_FIELDS) {
    const raw = values[field.key].trim();
    if (raw === "") return { ok: false, error: field.label + " is required.", field: field.id };
    const value = Number(raw);
    if (!Number.isFinite(value)) return { ok: false, error: field.label + " must be a number.", field: field.id };
    const low = field.minExclusive ? value <= field.min : value < field.min;
    if (low || value > field.max) {
      const range = field.minExclusive ? "above " + field.min + " and at most " + field.max : "from " + field.min + " to " + field.max;
      return { ok: false, error: field.label + " must be " + range + ".", field: field.id };
    }
    numbers[field.key] = value;
  }
  if (numbers.alarmCpaNm > numbers.warnCpaNm) {
    return { ok: false, error: "Alarm CPA must be at or inside the warning CPA.", field: "ais-alarm-alarm" };
  }
  return {
    ok: true,
    config: {
      enabled: values.enabled,
      warnCpaNm: numbers.warnCpaNm,
      alarmCpaNm: numbers.alarmCpaNm,
      tcpaMin: numbers.tcpaMin,
      minTargetSogKn: numbers.minTargetSogKn,
      ignoreMooredOrAnchored: values.ignoreMooredOrAnchored,
      delayS: numbers.delayS,
      hysteresisNm: numbers.hysteresisNm,
    },
  };
}

export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export type AisAlarmFeed = {
  enabled: boolean;
  subscribed: boolean;
  ownShip: "valid" | "missing";
  ownMissing: string[];
  targetsTracked: number;
};

export const ENGINE_NOT_UPDATED =
  "The running alarm engine does not have the AIS alarm yet. Restart the SailboatOS service, then reload this page.";

/** Unsaved edits survive a #config rebuild (sound or night toggles) during this visit. */
let draft: AisAlarmFormValues | null = null;

export function resetAisAlarmDraft(): void {
  draft = null;
}

function toValues(config: AisAlarmConfig): AisAlarmFormValues {
  const values = { enabled: config.enabled, ignoreMooredOrAnchored: config.ignoreMooredOrAnchored } as AisAlarmFormValues;
  for (const field of AIS_ALARM_NUMBER_FIELDS) values[field.key] = String(config[field.key]);
  return values;
}

function input(section: HTMLElement, id: string): HTMLInputElement | null {
  return section.querySelector<HTMLInputElement>("#" + id);
}

export function readAisAlarmForm(section: HTMLElement): AisAlarmFormValues {
  const values = {
    enabled: input(section, "ais-alarm-enabled")?.checked ?? false,
    ignoreMooredOrAnchored: input(section, "ais-alarm-ignore-moored")?.checked ?? true,
  } as AisAlarmFormValues;
  for (const field of AIS_ALARM_NUMBER_FIELDS) values[field.key] = input(section, field.id)?.value ?? "";
  return values;
}

function fillForm(section: HTMLElement, values: AisAlarmFormValues): void {
  const enabled = input(section, "ais-alarm-enabled");
  if (enabled) enabled.checked = values.enabled;
  const moored = input(section, "ais-alarm-ignore-moored");
  if (moored) moored.checked = values.ignoreMooredOrAnchored;
  for (const field of AIS_ALARM_NUMBER_FIELDS) {
    const node = input(section, field.id);
    if (node) node.value = values[field.key];
  }
  paintPreset(section);
}

/** Which preset the boxes match right now, shown next to the preset buttons. */
export function paintPreset(section: HTMLElement): AisAlarmPresetId | "custom" | null {
  const checked = validateAisAlarm(readAisAlarmForm(section));
  const preset = checked.ok ? matchAisAlarmPreset(checked.config) : "custom";
  const label = section.querySelector<HTMLElement>("#ais-alarm-preset");
  if (label) label.textContent = preset === "custom" ? "Custom values" : "Preset: " + PRESET_LABELS[preset];
  section.querySelectorAll<HTMLButtonElement>("button[data-ais-preset]").forEach((button) => {
    button.setAttribute("aria-pressed", button.dataset.aisPreset === preset ? "true" : "false");
  });
  const armed = section.querySelector<HTMLElement>("#ais-alarm-armed-label");
  if (armed) armed.textContent = input(section, "ais-alarm-enabled")?.checked ? "Armed" : "Off";
  return preset;
}

export function applyAisAlarmPreset(section: HTMLElement, id: AisAlarmPresetId): void {
  const current = readAisAlarmForm(section);
  fillForm(section, { ...toValues({ enabled: current.enabled, ...AIS_ALARM_PRESETS[id] }) });
  draft = readAisAlarmForm(section);
  setStatus(section, "Unsaved: " + PRESET_LABELS[id] + " preset. Press Save to arm these limits.", "hint");
}

function setStatus(section: HTMLElement, text: string, className: "hint" | "error" | "ok"): void {
  const node = section.querySelector<HTMLElement>("#ais-alarm-status");
  if (!node) return;
  node.textContent = text;
  node.className = className;
}

function setSaveEnabled(section: HTMLElement, on: boolean): void {
  const save = section.querySelector<HTMLButtonElement>("#ais-alarm-save");
  if (save) save.disabled = !on;
}

function isConfig(value: unknown): value is AisAlarmConfig {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.enabled === "boolean" && typeof record.ignoreMooredOrAnchored === "boolean" &&
    AIS_ALARM_NUMBER_FIELDS.every((field) => typeof record[field.key] === "number" && Number.isFinite(record[field.key]));
}

/** Plain words for the AIS feed. No targets is "no AIS data", never clear water. */
export function describeFeed(feed: AisAlarmFeed | null): string {
  if (!feed) return "AIS feed status unknown.";
  const parts: string[] = [];
  if (!feed.subscribed) parts.push("AIS targets not subscribed yet (Signal K has not named this vessel)");
  else if (feed.targetsTracked === 0) parts.push("No AIS targets received: AIS missing or no traffic in range, not clear water");
  else parts.push(feed.targetsTracked + " AIS target" + (feed.targetsTracked === 1 ? "" : "s") + " tracked");
  if (feed.ownShip !== "valid") parts.push("own " + (feed.ownMissing.join(", ") || "position") + " missing, so no CPA is computed");
  return parts.join(". ") + ".";
}

export async function loadAisAlarm(section: HTMLElement, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<"loaded" | "missing" | "error"> {
  try {
    const response = await fetchImpl("/api/ais-alarm");
    if (response.status === 404) {
      setSaveEnabled(section, false);
      setStatus(section, ENGINE_NOT_UPDATED, "error");
      return "missing";
    }
    const body = await response.json();
    if (!response.ok || !isConfig(body)) throw new Error("bad response");
    if (!draft) fillForm(section, toValues(body));
    setSaveEnabled(section, true);
    setStatus(section, draft ? "Unsaved changes." : body.enabled ? "Armed on the alarm engine." : "Off on the alarm engine.", "hint");
  } catch {
    setSaveEnabled(section, false);
    setStatus(section, "Alarm engine unreachable. Settings were not loaded.", "error");
    return "error";
  }
  try {
    const feed = await fetchImpl("/api/ais-alarm/status");
    const node = section.querySelector<HTMLElement>("#ais-alarm-feed");
    if (node) node.textContent = describeFeed(feed.ok ? (await feed.json()) as AisAlarmFeed : null);
  } catch {
    // The feed line is informational. The settings already loaded.
  }
  return "loaded";
}

export async function saveAisAlarm(section: HTMLElement, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<AisAlarmConfig | null> {
  const checked = validateAisAlarm(readAisAlarmForm(section));
  if (!checked.ok) {
    setStatus(section, checked.error, "error");
    input(section, checked.field)?.focus();
    return null;
  }
  setSaveEnabled(section, false);
  setStatus(section, "Saving…", "hint");
  try {
    const response = await fetchImpl("/api/ais-alarm", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(checked.config),
    });
    if (response.status === 404) {
      setStatus(section, ENGINE_NOT_UPDATED, "error");
      return null;
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      setStatus(section, typeof body?.error === "string" ? body.error : "The alarm engine refused these settings.", "error");
      setSaveEnabled(section, true);
      return null;
    }
    draft = null;
    setSaveEnabled(section, true);
    setStatus(section, checked.config.enabled ? "Saved. AIS CPA alarm armed." : "Saved. AIS CPA alarm off.", "ok");
    return checked.config;
  } catch {
    setSaveEnabled(section, true);
    setStatus(section, "Alarm engine unreachable. Nothing was saved.", "error");
    return null;
  }
}

function numberField(field: NumberField): HTMLLabelElement {
  const label = document.createElement("label");
  label.textContent = field.label;
  const box = document.createElement("input");
  box.id = field.id;
  box.type = "number";
  box.inputMode = "decimal";
  box.min = String(field.min);
  box.max = String(field.max);
  box.step = field.step;
  box.required = true;
  label.append(box);
  return label;
}

function checkField(id: string, text: string): HTMLLabelElement {
  const label = document.createElement("label");
  label.className = "check";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = id;
  const span = document.createElement("span");
  span.textContent = text;
  if (id === "ais-alarm-enabled") span.id = "ais-alarm-armed-label";
  label.append(box, span);
  return label;
}

export function renderAisAlarmSection(options: { fetchImpl?: FetchLike; autoload?: boolean } = {}): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel ais-alarm";
  section.id = "ais-alarm-config";
  const title = document.createElement("h2");
  title.textContent = "AIS CPA / TCPA alert";
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "Hard alarm on the boat computer. Sounds here and sends ntfy when an AIS target will pass inside the CPA within the TCPA window. AIS only: radar and a visual lookout still matter.";
  const form = document.createElement("form");
  form.id = "ais-alarm-form";
  form.noValidate = true;
  form.append(checkField("ais-alarm-enabled", "Off"));
  const presets = document.createElement("div");
  presets.className = "ais-alarm-presets";
  for (const id of Object.keys(AIS_ALARM_PRESETS) as AisAlarmPresetId[]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mini";
    button.dataset.aisPreset = id;
    button.textContent = PRESET_LABELS[id];
    button.setAttribute("aria-pressed", "false");
    presets.append(button);
  }
  const presetLabel = document.createElement("span");
  presetLabel.id = "ais-alarm-preset";
  presetLabel.className = "hint";
  presets.append(presetLabel);
  form.append(presets);
  const grid = document.createElement("div");
  grid.className = "ais-alarm-grid";
  for (const field of AIS_ALARM_NUMBER_FIELDS) grid.append(numberField(field));
  form.append(grid, checkField("ais-alarm-ignore-moored", "Ignore moored, anchored and aground targets"));
  const feed = document.createElement("p");
  feed.id = "ais-alarm-feed";
  feed.className = "hint";
  const status = document.createElement("p");
  status.id = "ais-alarm-status";
  status.className = "hint";
  status.setAttribute("role", "status");
  status.textContent = "Loading from the alarm engine…";
  const save = document.createElement("button");
  save.type = "submit";
  save.id = "ais-alarm-save";
  save.className = "action";
  save.textContent = "Save AIS alarm";
  save.disabled = true;
  form.append(feed, status, save);
  section.append(title, note, form);

  fillForm(section, draft ?? toValues(DEFAULT_AIS_ALARM_CONFIG));
  const fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
  form.addEventListener("input", () => {
    draft = readAisAlarmForm(section);
    paintPreset(section);
  });
  form.addEventListener("change", () => {
    draft = readAisAlarmForm(section);
    paintPreset(section);
  });
  form.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const button = target?.closest?.("button[data-ais-preset]") as HTMLButtonElement | null;
    const id = button?.dataset.aisPreset;
    if (id === "offshore" || id === "coastal") applyAisAlarmPreset(section, id);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveAisAlarm(section, fetchImpl);
  });
  if (options.autoload !== false) void loadAisAlarm(section, fetchImpl);
  return section;
}
