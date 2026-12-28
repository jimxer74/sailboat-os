import { renderAisAlarmSection } from "./ais-alarm-config";
import { HEADER_POINT_IDS, headerPointLabel, type HeaderPointId } from "./header-points";
import { renderLocalSound } from "./local-alarm-sound";
import { renderRecorderHealth } from "./recorder-health";
import { loadWindAis, type WindAisSettings } from "./wind-ais";
import { renderWindSpeedAlarmSection } from "./wind-speed-alarm";

export type ConfigModel = {
  points: readonly HeaderPointId[];
  soundOn: boolean;
  night: boolean;
  boatName: string;
  linkText: string;
  linkClass: string;
  simulated: boolean;
};

export function renderConfig(model: ConfigModel, ais: WindAisSettings = loadWindAis()): HTMLElement {
  const root = document.createElement("div");
  root.className = "config";
  root.append(headerSection(model.points));
  root.append(soundSection(model.soundOn));
  root.append(displaySection(model.night));
  root.append(renderWindSpeedAlarmSection());
  root.append(aisSection(ais));
  root.append(renderAisAlarmSection());
  root.append(systemHealthLink());
  root.append(renderRecorderHealth());
  root.append(statusSection(model));
  const done = document.createElement("button");
  done.type = "button";
  done.id = "config-done";
  done.className = "action";
  done.textContent = "Done";
  root.append(done);
  return root;
}

export function paintConfigStatus(linkText: string, linkClass: string): void {
  const node = document.getElementById("config-link");
  if (!node) return;
  node.textContent = linkText;
  node.className = linkClass;
}

function systemHealthLink(): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel";
  section.append(heading("System health"));
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "Which instruments and processes are reporting, and how fresh their data is. Read only.";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "mini";
  open.dataset.openPage = "system-health";
  open.textContent = "Open System health";
  section.append(note, open);
  return section;
}

function headerSection(selected: readonly HeaderPointId[]): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel";
  section.append(heading("Header"));
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "Numbers only. Shown left to right.";
  section.append(note);
  const list = document.createElement("div");
  list.className = "config-points";
  const ordered = [...selected, ...HEADER_POINT_IDS.filter((id) => !selected.includes(id))];
  ordered.forEach((id) => {
    const on = selected.includes(id);
    const row = document.createElement("div");
    row.className = "config-point";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.dataset.headerToggle = id;
    toggle.setAttribute("aria-pressed", on ? "true" : "false");
    toggle.textContent = headerPointLabel(id);
    const up = moveButton(id, "up", "Up");
    const down = moveButton(id, "down", "Down");
    up.disabled = !on || selected[0] === id;
    down.disabled = !on || selected[selected.length - 1] === id;
    row.append(toggle, up, down);
    list.append(row);
  });
  section.append(list);
  return section;
}

function soundSection(on: boolean): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel";
  section.append(heading("Sound"));
  const button = document.createElement("button");
  button.type = "button";
  button.id = "config-sound";
  button.className = "action secondary";
  button.setAttribute("aria-pressed", on ? "true" : "false");
  button.textContent = on ? "Browser sound on" : "Browser sound off";
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "This device, one beep per alarm. Starts from this tap and lasts for this visit.";
  section.append(renderLocalSound(document), button, note);
  return section;
}

function displaySection(night: boolean): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel";
  section.append(heading("Display"));
  const button = document.createElement("button");
  button.type = "button";
  button.id = "config-night";
  button.className = "action secondary";
  button.setAttribute("aria-pressed", night ? "true" : "false");
  button.textContent = night ? "Night on" : "Night off";
  section.append(button);
  return section;
}

function aisSection(settings: WindAisSettings): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel";
  section.append(heading("AIS on the wind dial"));
  const toggle = document.createElement("label");
  toggle.className = "check";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "wind-ais-enabled";
  box.checked = settings.enabled;
  toggle.append(box, document.createTextNode("Show AIS targets"));
  const cpa = limitField("wind-ais-cpa", "Max CPA (nm)", settings.maxCpaNm);
  const tcpa = limitField("wind-ais-tcpa", "Max TCPA (hours)", settings.maxTcpaH);
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "Optional. Leave a box blank to ignore that limit. Leave both blank to show the 1–5 targets with the smallest CPA.";
  section.append(toggle, cpa, tcpa, note);
  return section;
}

function limitField(id: string, label: string, value: number | null): HTMLLabelElement {
  const field = document.createElement("label");
  field.textContent = label;
  const input = document.createElement("input");
  input.id = id;
  input.type = "number";
  input.min = "0";
  input.step = "0.1";
  input.placeholder = "blank";
  if (value != null) input.value = String(value);
  field.append(input);
  return field;
}

function statusSection(model: ConfigModel): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel";
  section.append(heading("Boat"));
  const name = document.createElement("p");
  name.textContent = model.boatName || "Boat";
  const link = document.createElement("p");
  link.id = "config-link";
  link.className = model.linkClass;
  link.textContent = model.linkText;
  section.append(name, link);
  if (model.simulated) {
    const sim = document.createElement("p");
    sim.className = "hint";
    sim.textContent = "Simulated data. This is the fake boat, not a live fix.";
    section.append(sim);
  }
  return section;
}

function heading(text: string): HTMLElement {
  const node = document.createElement("h2");
  node.textContent = text;
  return node;
}

function moveButton(id: HeaderPointId, direction: "up" | "down", label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini";
  button.dataset.headerMove = id;
  button.dataset.move = direction;
  button.textContent = label;
  button.setAttribute("aria-label", `${label} ${headerPointLabel(id)}`);
  return button;
}
