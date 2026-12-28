/**
 * #config card for the wind speed alarms in services/alarm-engine. The engine decides; this only edits its
 * settings and shows what it can currently see. An empty limit means "not set", never 0.
 */
import type { FetchLike } from "./ais-alarm-config";

type Kind = "apparent" | "true";
type Rule = { enabled: boolean; warnKn: number | null; alarmKn: number | null; delayS: number; hysteresisKn: number };
export type WindSpeedAlarmConfig = Record<Kind, Rule>;
export type WindSpeedAlarmStatus = Record<Kind, {
  enabled: boolean; quality: string; windKn: number | null; ageS: number | null; severity: "warning" | "alarm" | null; held: boolean; lost?: boolean;
}> & { settingsProblem: boolean };

const KINDS: readonly Kind[] = ["apparent", "true"];
const NAMES: Record<Kind, string> = { apparent: "Apparent wind", true: "True wind" };
type NumberKey = Exclude<keyof Rule, "enabled">;
const FIELDS: readonly { key: NumberKey; label: string; min: number; max: number; optional: boolean }[] = [
  { key: "warnKn", label: "Warning at (kn)", min: 0, max: 145, optional: true },
  { key: "alarmKn", label: "Alarm at (kn)", min: 0, max: 145, optional: true },
  { key: "delayS", label: "Must last (s)", min: 0, max: 600, optional: false },
  { key: "hysteresisKn", label: "Clear margin (kn)", min: 0, max: 20, optional: false },
];
type FormValues = Record<Kind, { enabled: boolean } & Record<NumberKey, string>>;
const fieldId = (kind: Kind, key: string) => "wind-speed-" + kind + "-" + key;

/** Same limits as the alarm engine. */
export function validateWindSpeedAlarm(values: FormValues): { ok: true; config: WindSpeedAlarmConfig } | { ok: false; error: string; field: string } {
  const config = {} as WindSpeedAlarmConfig;
  for (const kind of KINDS) {
    const rule = { enabled: values[kind].enabled } as Rule;
    const fail = (key: string, text: string) => ({ ok: false as const, error: NAMES[kind] + ": " + text, field: fieldId(kind, key) });
    for (const field of FIELDS) {
      const raw = values[kind][field.key].trim();
      if (raw === "") {
        if (!field.optional) return fail(field.key, field.label + " is required.");
        (rule as Record<NumberKey, number | null>)[field.key] = null;
        continue;
      }
      const value = Number(raw);
      if (!Number.isFinite(value) || value > field.max || (field.optional ? value <= 0 : value < 0)) {
        return fail(field.key, field.label + " must be " + (field.optional ? "above 0 and at most " : "from 0 to ") + field.max + ".");
      }
      rule[field.key] = value;
    }
    if (rule.enabled && rule.warnKn === null && rule.alarmKn === null) return fail("warnKn", "set a warning or alarm wind speed before switching it on.");
    if (rule.warnKn !== null && rule.alarmKn !== null && rule.alarmKn <= rule.warnKn) return fail("alarmKn", "the alarm must be above the warning.");
    if (rule.hysteresisKn >= Math.min(rule.warnKn ?? Infinity, rule.alarmKn ?? Infinity)) return fail("hysteresisKn", "the clear margin must be smaller than the limits.");
    config[kind] = rule;
  }
  return { ok: true, config };
}

/** What the engine sees now. Missing data is said plainly, because an armed alarm cannot work without it. */
export function windSpeedStatusText(status: WindSpeedAlarmStatus[Kind] | null): string {
  if (!status) return "Status unknown.";
  const reading = status.windKn !== null ? "Now " + status.windKn.toFixed(1) + " kn" + (status.quality === "estimated" ? " (estimated)" : "") + "."
    : status.quality === "stale" ? "Wind speed is out of date" + (status.ageS === null ? "." : " (" + Math.round(status.ageS) + " s old).")
      : status.quality === "invalid" ? "Wind speed reading is not valid." : "No wind speed received.";
  if (!status.enabled) return "Off. " + reading;
  if (status.windKn === null) return (status.held ? "Earlier " + status.severity + " kept. " : "") + reading + " This alarm cannot work until it returns." + (status.lost ? " Wind data lost alarm active." : "");
  return "On. " + reading + (status.severity ? " " + (status.severity === "alarm" ? "Alarm" : "Warning") + " active." : "") +
    (status.lost ? " Wind data lost alarm stays until the wind has lasted." : "");
}

/** Unsaved edits survive a rebuild of the page. */
let draft: FormValues | null = null;
export function resetWindSpeedDraft(): void {
  draft = null;
}

const box = (section: HTMLElement, id: string) => section.querySelector<HTMLInputElement>("#" + id)!;

function readForm(section: HTMLElement): FormValues {
  const values = {} as FormValues;
  for (const kind of KINDS) {
    values[kind] = { enabled: box(section, fieldId(kind, "enabled")).checked } as FormValues[Kind];
    for (const field of FIELDS) values[kind][field.key] = box(section, fieldId(kind, field.key)).value;
  }
  return values;
}
function fillForm(section: HTMLElement, values: FormValues): void {
  for (const kind of KINDS) {
    box(section, fieldId(kind, "enabled")).checked = values[kind].enabled;
    for (const field of FIELDS) box(section, fieldId(kind, field.key)).value = values[kind][field.key];
  }
}
function toValues(config: WindSpeedAlarmConfig): FormValues {
  const values = {} as FormValues;
  for (const kind of KINDS) {
    values[kind] = { enabled: config[kind].enabled } as FormValues[Kind];
    for (const field of FIELDS) values[kind][field.key] = config[kind][field.key] === null ? "" : String(config[kind][field.key]);
  }
  return values;
}
function isConfig(value: unknown): value is WindSpeedAlarmConfig {
  const config = value as WindSpeedAlarmConfig | null;
  return !!config && KINDS.every((kind) => typeof config[kind]?.enabled === "boolean" &&
    FIELDS.every((field) => typeof config[kind][field.key] === "number" || (field.optional && config[kind][field.key] === null)));
}
function say(section: HTMLElement, text: string, tone: "hint" | "error" | "ok"): void {
  const node = section.querySelector<HTMLElement>("#wind-speed-status")!;
  node.textContent = text;
  node.className = tone;
}

export async function loadWindSpeedStatus(section: HTMLElement, fetchImpl: FetchLike): Promise<void> {
  let status: WindSpeedAlarmStatus | null = null;
  try {
    const response = await fetchImpl("/api/wind-speed-alarm/status");
    if (response.ok) status = (await response.json()) as WindSpeedAlarmStatus;
  } catch { /* shown as unknown */ }
  for (const kind of KINDS) section.querySelector<HTMLElement>("#" + fieldId(kind, "now"))!.textContent = windSpeedStatusText(status?.[kind] ?? null);
  section.querySelector<HTMLElement>("#wind-speed-problem")!.hidden = status ? !status.settingsProblem : section.querySelector<HTMLElement>("#wind-speed-problem")!.hidden;
}

export async function loadWindSpeedAlarm(section: HTMLElement, fetchImpl: FetchLike): Promise<void> {
  const save = section.querySelector<HTMLButtonElement>("#wind-speed-save")!;
  try {
    const response = await fetchImpl("/api/wind-speed-alarm");
    const body = response.ok ? await response.json() : null;
    if (!isConfig(body)) throw new Error("bad response");
    if (!draft) fillForm(section, toValues(body));
    save.disabled = false;
    say(section, draft ? "Unsaved changes." : "", "hint");
  } catch {
    save.disabled = true;
    say(section, "Settings could not be loaded. The alarm engine is not answering, or needs a restart.", "error");
  }
  await loadWindSpeedStatus(section, fetchImpl);
}

export async function saveWindSpeedAlarm(section: HTMLElement, fetchImpl: FetchLike): Promise<void> {
  const checked = validateWindSpeedAlarm(readForm(section));
  if (!checked.ok) {
    say(section, checked.error, "error");
    box(section, checked.field).focus();
    return;
  }
  const save = section.querySelector<HTMLButtonElement>("#wind-speed-save")!;
  save.disabled = true;
  try {
    const response = await fetchImpl("/api/wind-speed-alarm", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(checked.config) });
    if (response.ok) {
      draft = null;
      say(section, "Saved. " + KINDS.map((kind) => NAMES[kind] + (checked.config[kind].enabled ? " alarm on" : " alarm off")).join(", ") + ".", "ok");
    } else {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      say(section, "Not saved. " + (typeof body?.error === "string" ? body.error : "The alarm engine refused these settings."), "error");
    }
  } catch {
    say(section, "Not saved. The alarm engine is not answering.", "error");
  }
  save.disabled = false;
  await loadWindSpeedStatus(section, fetchImpl);
}

export function renderWindSpeedAlarmSection(options: { fetchImpl?: FetchLike; autoload?: boolean } = {}): HTMLElement {
  const fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
  const section = document.createElement("section");
  section.className = "panel wind-speed-alarm";
  section.id = "wind-speed-config";
  section.innerHTML = '<h2>Wind speed alarms</h2>' +
    '<p class="hint">Uses the wind your instruments measure now, not the forecast. You choose the limits; none are suggested for your boat. Leave a box empty to skip that level.</p>' +
    '<p id="wind-speed-problem" class="error" role="alert" hidden>The saved wind speed settings could not be read, so these alarms are off. Enter them again and save.</p>' +
    '<form id="wind-speed-form" novalidate>' + KINDS.map((kind) =>
      '<fieldset><legend>' + NAMES[kind] + '</legend>' +
      '<label class="check"><input type="checkbox" id="' + fieldId(kind, "enabled") + '"><span>' + NAMES[kind] + ' alarm on</span></label>' +
      '<div class="ais-alarm-grid">' + FIELDS.map((field) => '<label>' + field.label + '<input type="number" inputmode="decimal" step="any" min="' + field.min + '" max="' + field.max +
        '" id="' + fieldId(kind, field.key) + '"></label>').join("") + '</div><p class="hint" id="' + fieldId(kind, "now") + '"></p></fieldset>').join("") +
    '<p class="hint">The wind must stay at or above a limit for the whole time to raise it, and below the limit minus the clear margin for the same time to clear it. Use 0 seconds to react to every reading. ' +
    'If an alarm is on and its wind data is lost for about 20 seconds, that raises its own alarm. ' +
    'Saving a changed limit restarts that alarm, so an active one ends and must last the full time again. ' +
    'True wind is worked out from other instruments, so check that it arrives before relying on it.</p>' +
    '<p id="wind-speed-status" class="hint" role="status">Loading from the alarm engine…</p>' +
    '<button type="submit" id="wind-speed-save" class="action" disabled>Save wind speed alarms</button></form>';
  if (draft) fillForm(section, draft);
  const form = section.querySelector("form")!;
  for (const type of ["input", "change"]) form.addEventListener(type, () => {
    draft = readForm(section);
    say(section, "Unsaved changes.", "hint");
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveWindSpeedAlarm(section, fetchImpl);
  });
  if (options.autoload !== false) {
    void loadWindSpeedAlarm(section, fetchImpl);
    let shown = false;
    const timer = setInterval(() => {
      if (section.isConnected) shown = true;
      else if (shown) return clearInterval(timer);
      if (section.isConnected) void loadWindSpeedStatus(section, fetchImpl);
    }, 2000);
    (timer as { unref?: () => void }).unref?.();
  }
  return section;
}
