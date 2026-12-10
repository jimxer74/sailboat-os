/** Chip values match the alarm-engine logbook. This page only records. */

export const LOG_PAGE = "log";

export const NOT_AVAILABLE = "not available";

const KINDS = [
  ["routine", "Routine"],
  ["event", "Event"],
  ["note", "Note"],
] as const;

const EVENTS = [
  ["departure", "Departure"],
  ["arrival", "Arrival"],
  ["anchored", "Anchored"],
  ["engine on", "Engine on"],
  ["engine off", "Engine off"],
  ["reef", "Reef"],
  ["other", "Other"],
] as const;

const SEA_STATES = [
  ["calm", "Calm"],
  ["slight", "Slight"],
  ["moderate", "Moderate"],
  ["rough", "Rough"],
  ["very rough", "Very rough"],
] as const;

const VISIBILITIES = [
  ["good", "Good"],
  ["moderate", "Moderate"],
  ["poor", "Poor"],
  ["fog", "Fog"],
] as const;

const SAILS = [
  ["none", "None"],
  ["full", "Full"],
  ["1 reef", "1 reef"],
  ["2 reefs", "2 reefs"],
  ["3 reefs", "3 reefs"],
] as const;

export type LogKind = (typeof KINDS)[number][0];
export type LogEvent = (typeof EVENTS)[number][0];

export type LogSkipper = {
  seaState: string | null;
  visibility: string | null;
  sails: string | null;
  remarks: string;
};

export type LogRevision = {
  at: string;
  kind: LogKind;
  event: string | null;
  skipper: LogSkipper;
};

export type LogSnapshot = {
  timeUtc: string;
  timeLocal: string;
  position: { latitude: number; longitude: number } | typeof NOT_AVAILABLE;
  cogDeg: number | typeof NOT_AVAILABLE;
  sogKn: number | typeof NOT_AVAILABLE;
  headingDeg: number | typeof NOT_AVAILABLE;
  depthM: number | typeof NOT_AVAILABLE;
  apparentWindDeg: number | typeof NOT_AVAILABLE;
  apparentWindKn: number | typeof NOT_AVAILABLE;
  trueWindDeg: number | typeof NOT_AVAILABLE;
  trueWindKn: number | typeof NOT_AVAILABLE;
  batterySocPercent: number | typeof NOT_AVAILABLE;
  batteryVoltageV: number | typeof NOT_AVAILABLE;
  batteryCurrentA?: number | typeof NOT_AVAILABLE;
  batteryCurrents?: { id: string; label: string; currentA: number | typeof NOT_AVAILABLE }[];
  engineState: string | typeof NOT_AVAILABLE;
};

export type LogEntry = {
  id: string;
  createdAt: string;
  snapshot: LogSnapshot;
  kind: LogKind;
  event: string | null;
  skipper: LogSkipper;
  original: { kind: LogKind; event: string | null; skipper: LogSkipper };
  edits: LogRevision[];
};

export type LogDraft = {
  kind: LogKind;
  event: LogEvent | null;
  seaState: string | null;
  visibility: string | null;
  sails: string | null;
  remarks: string;
};

export type LogMode = "list" | "detail" | "edit";

export type LogView = {
  mode: LogMode;
  entries: LogEntry[];
  selected: LogEntry | null;
  draft: LogDraft;
  error: string;
  loading: boolean;
  busy: boolean;
};

export function emptyDraft(): LogDraft {
  return { kind: "routine", event: null, seaState: null, visibility: null, sails: null, remarks: "" };
}

export function draftFromEntry(entry: LogEntry): LogDraft {
  return {
    kind: entry.kind,
    event: isEvent(entry.event) ? entry.event : null,
    seaState: entry.skipper.seaState,
    visibility: entry.skipper.visibility,
    sails: entry.skipper.sails,
    remarks: entry.skipper.remarks,
  };
}

export function draftBody(draft: LogDraft): Record<string, unknown> {
  return {
    kind: draft.kind,
    event: draft.kind === "event" ? draft.event : null,
    seaState: draft.seaState,
    visibility: draft.visibility,
    sails: draft.sails,
    remarks: draft.remarks,
  };
}

function isEvent(value: string | null): value is LogEvent {
  return EVENTS.some(([id]) => id === value);
}

export function renderLogbook(host: HTMLElement, view: LogView): void {
  host.replaceChildren();
  const root = document.createElement("div");
  root.className = "logbook";
  if (view.mode === "detail" && view.selected) {
    root.append(detail(view.selected));
  } else if (view.mode === "edit" && view.selected) {
    root.append(editor(view, true));
  } else {
    root.append(editor(view, false));
    root.append(list(view));
  }
  host.append(root);
}

function editor(view: LogView, editing: boolean): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "panel";
  const title = document.createElement("h2");
  title.textContent = editing ? "Edit entry" : "Logbook";
  panel.append(title);
  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = editing
    ? "Saving keeps the measured snapshot and the original notes, and records this edit."
    : "Log now stores this moment. It does not change anything on the boat.";
  panel.append(note);
  panel.append(chips("Type", "log-kind", KINDS, view.draft.kind));
  if (view.draft.kind === "event") panel.append(chips("Event", "log-event", EVENTS, view.draft.event));
  panel.append(chips("Sea", "log-sea", SEA_STATES, view.draft.seaState));
  panel.append(chips("Visibility", "log-visibility", VISIBILITIES, view.draft.visibility));
  panel.append(chips("Sails", "log-sails", SAILS, view.draft.sails));
  const label = document.createElement("label");
  label.textContent = "Remarks";
  const remarks = document.createElement("textarea");
  remarks.id = "log-remarks";
  remarks.maxLength = 2000;
  remarks.rows = 3;
  remarks.placeholder = "Optional";
  remarks.value = view.draft.remarks;
  label.append(remarks);
  panel.append(label);
  if (view.error) {
    const error = document.createElement("p");
    error.className = "error";
    error.setAttribute("role", "alert");
    error.textContent = view.error;
    panel.append(error);
  }
  const save = document.createElement("button");
  save.type = "button";
  save.className = "action";
  save.dataset.logSave = editing ? "edit" : "create";
  save.disabled = view.busy || (view.draft.kind === "event" && !view.draft.event);
  save.textContent = view.busy ? "Saving…" : editing ? "Save edit" : "Log now";
  panel.append(save);
  if (editing) panel.append(textButton("Cancel", "log-back"));
  return panel;
}

function list(view: LogView): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "panel";
  const heading = document.createElement("h2");
  heading.textContent = "Entries";
  panel.append(heading);
  if (view.loading && view.entries.length === 0) {
    const waiting = document.createElement("p");
    waiting.className = "hint";
    waiting.textContent = "Loading entries…";
    panel.append(waiting);
  } else if (view.entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No entries yet.";
    panel.append(empty);
  } else {
    const items = document.createElement("div");
    items.className = "log-list";
    for (const entry of view.entries) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "log-row";
      button.dataset.logOpen = entry.id;
      const strong = document.createElement("strong");
      strong.textContent = entryTitle(entry);
      const span = document.createElement("span");
      span.textContent = entrySummary(entry);
      button.append(strong, span);
      items.append(button);
    }
    panel.append(items);
  }
  const csv = document.createElement("a");
  csv.className = "action secondary";
  csv.href = "/api/logbook.csv";
  csv.textContent = "Export CSV";
  panel.append(csv);
  return panel;
}

function detail(entry: LogEntry): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "panel";
  const title = document.createElement("h2");
  title.textContent = entryTitle(entry);
  panel.append(title);
  const when = document.createElement("p");
  when.className = "hint";
  when.textContent = entry.snapshot.timeLocal;
  panel.append(when);
  const facts = document.createElement("dl");
  for (const [label, value] of snapshotRows(entry.snapshot)) {
    const term = document.createElement("dt");
    term.textContent = label;
    const data = document.createElement("dd");
    data.textContent = value;
    facts.append(term, data);
  }
  panel.append(facts);
  panel.append(skipperBlock("Skipper", entry.skipper, entry.kind, entry.event));
  if (entry.edits.length > 0) {
    const audit = document.createElement("h2");
    audit.textContent = "Earlier values";
    panel.append(audit);
    const items = document.createElement("ul");
    items.className = "log-audit";
    items.append(auditItem(entry.createdAt, entry.original.kind, entry.original.event, entry.original.skipper, "Original"));
    for (const edit of entry.edits) {
      items.append(auditItem(edit.at, edit.kind, edit.event, edit.skipper, "Edit"));
    }
    panel.append(items);
  }
  panel.append(textButton("Edit", "log-edit"));
  panel.append(textButton("Back", "log-back"));
  return panel;
}

function auditItem(at: string, kind: string, event: string | null, skipper: LogSkipper, label: string): HTMLElement {
  const item = document.createElement("li");
  const time = document.createElement("time");
  time.dateTime = at;
  time.textContent = `${label} ${at}`;
  const text = document.createElement("div");
  text.textContent = revisionText(kind, event, skipper);
  item.append(time, text);
  return item;
}

function skipperBlock(title: string, skipper: LogSkipper, kind: string, event: string | null): HTMLElement {
  const block = document.createElement("div");
  const heading = document.createElement("h2");
  heading.textContent = title;
  block.append(heading);
  const text = document.createElement("p");
  text.textContent = revisionText(kind, event, skipper);
  block.append(text);
  return block;
}

function revisionText(kind: string, event: string | null, skipper: LogSkipper): string {
  const parts = [
    labelOf(KINDS, kind),
    event ? labelOf(EVENTS, event) : "",
    skipper.seaState ? `Sea ${labelOf(SEA_STATES, skipper.seaState)}` : "",
    skipper.visibility ? `Visibility ${labelOf(VISIBILITIES, skipper.visibility)}` : "",
    skipper.sails ? `Sails ${labelOf(SAILS, skipper.sails)}` : "",
    skipper.remarks,
  ];
  return parts.filter((part) => part.length > 0).join(" · ");
}

function snapshotRows(snapshot: LogSnapshot): Array<[string, string]> {
  const position =
    snapshot.position === NOT_AVAILABLE
      ? NOT_AVAILABLE
      : `${snapshot.position.latitude.toFixed(6)}, ${snapshot.position.longitude.toFixed(6)}`;
  return [
    ["UTC", snapshot.timeUtc],
    ["Helsinki", snapshot.timeLocal],
    ["Position", position],
    ["COG", withUnit(snapshot.cogDeg, "°")],
    ["SOG", withUnit(snapshot.sogKn, " kn")],
    ["Heading", withUnit(snapshot.headingDeg, "°")],
    ["Depth", withUnit(snapshot.depthM, " m")],
    ["Apparent wind", wind(snapshot.apparentWindDeg, snapshot.apparentWindKn)],
    ["True wind", wind(snapshot.trueWindDeg, snapshot.trueWindKn)],
    ["House battery", withUnit(snapshot.batterySocPercent, "%")],
    ["House voltage", withUnit(snapshot.batteryVoltageV, " V")],
    ["House current", currentWords(snapshot.batteryCurrentA)],
    ...batteryRows(snapshot),
    ["Engine", snapshot.engineState],
  ];
}

function batteryRows(snapshot: LogSnapshot): Array<[string, string]> {
  const currents = snapshot.batteryCurrents;
  if (!currents || currents.length === 0) return [["Per-battery current", NOT_AVAILABLE]];
  return currents.map((battery) => [battery.label, currentWords(battery.currentA)]);
}

function currentWords(value: number | typeof NOT_AVAILABLE | undefined): string {
  if (value == null || value === NOT_AVAILABLE) return NOT_AVAILABLE;
  if (value > 0) return `+${value} A charging`;
  if (value < 0) return `${value} A discharging`;
  return "0 A";
}

function wind(angle: number | typeof NOT_AVAILABLE, speed: number | typeof NOT_AVAILABLE): string {
  if (angle === NOT_AVAILABLE && speed === NOT_AVAILABLE) return NOT_AVAILABLE;
  return `${withUnit(angle, "°")} at ${withUnit(speed, " kn")}`;
}

function withUnit(value: number | typeof NOT_AVAILABLE, unit: string): string {
  if (value === NOT_AVAILABLE) return NOT_AVAILABLE;
  return `${value}${unit}`;
}

function entryTitle(entry: LogEntry): string {
  const kind = labelOf(KINDS, entry.kind);
  const event = entry.event ? ` · ${labelOf(EVENTS, entry.event)}` : "";
  return `${kind}${event}`;
}

function entrySummary(entry: LogEntry): string {
  const position =
    entry.snapshot.position === NOT_AVAILABLE
      ? "Position not available"
      : `${entry.snapshot.position.latitude.toFixed(5)}, ${entry.snapshot.position.longitude.toFixed(5)}`;
  return `${entry.snapshot.timeLocal} · ${position}`;
}

function chips(legend: string, attribute: string, options: readonly (readonly [string, string])[], selected: string | null): HTMLElement {
  const group = document.createElement("div");
  const name = document.createElement("p");
  name.className = "eyebrow";
  name.textContent = legend;
  group.append(name);
  const row = document.createElement("div");
  row.className = "choices";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", legend);
  for (const [value, label] of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset[dataKey(attribute)] = value;
    button.textContent = label;
    button.setAttribute("aria-pressed", value === selected ? "true" : "false");
    row.append(button);
  }
  group.append(row);
  return group;
}

function dataKey(attribute: string): string {
  return attribute.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function textButton(label: string, attribute: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "action secondary";
  button.dataset[dataKey(attribute)] = "true";
  button.textContent = label;
  return button;
}

function labelOf(options: readonly (readonly [string, string])[], value: string): string {
  return options.find(([id]) => id === value)?.[1] ?? value;
}
