import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { BoatConfig } from "@sailboat/boat-config";
import { houseBatteryCurrents, houseCurrentPath, houseVoltagePath } from "@sailboat/boat-config";
import { z } from "zod";
import type { Reading } from "./engine.js";
import { asNumber, asPosition, asRatio, roundTo } from "./values.js";

/**
 * The logbook records what Signal K already published and what the skipper typed.
 * It never writes back to Signal K and it is not an alarm input.
 */

export const NOT_AVAILABLE = "not available";

export const ENTRY_KINDS = ["routine", "event", "note"] as const;
export const EVENT_TYPES = ["departure", "arrival", "anchored", "engine on", "engine off", "reef", "other"] as const;
export const SEA_STATES = ["calm", "slight", "moderate", "rough", "very rough"] as const;
export const VISIBILITIES = ["good", "moderate", "poor", "fog"] as const;
export const SAIL_PLANS = ["none", "full", "1 reef", "2 reefs", "3 reefs"] as const;

export type EntryKind = (typeof ENTRY_KINDS)[number];
export type EventType = (typeof EVENT_TYPES)[number];
export type SeaState = (typeof SEA_STATES)[number];
export type Visibility = (typeof VISIBILITIES)[number];
export type SailPlan = (typeof SAIL_PLANS)[number];
export type Available<T> = T | typeof NOT_AVAILABLE;

export type LogSnapshot = {
  timeUtc: string;
  timeLocal: string;
  position: Available<{ latitude: number; longitude: number }>;
  cogDeg: Available<number>;
  sogKn: Available<number>;
  headingDeg: Available<number>;
  depthM: Available<number>;
  apparentWindDeg: Available<number>;
  apparentWindKn: Available<number>;
  trueWindDeg: Available<number>;
  trueWindKn: Available<number>;
  batterySocPercent: Available<number>;
  batteryVoltageV: Available<number>;
  /** Whole-bank current in amperes. Positive is charging. Never copied onto a battery. */
  batteryCurrentA: Available<number>;
  batteryCurrents: BatteryCurrentReading[];
  engineState: Available<string>;
};

export type BatteryCurrentReading = {
  id: string;
  label: string;
  currentA: Available<number>;
};

export type SkipperFields = {
  seaState: SeaState | null;
  visibility: Visibility | null;
  sails: SailPlan | null;
  remarks: string;
};

export type EntryInput = {
  kind: EntryKind;
  event: EventType | null;
  skipper: SkipperFields;
};

export type LogRevision = {
  at: string;
  kind: EntryKind;
  event: EventType | null;
  skipper: SkipperFields;
};

export type LogEntry = {
  id: string;
  createdAt: string;
  snapshot: LogSnapshot;
  kind: EntryKind;
  event: EventType | null;
  skipper: SkipperFields;
  original: { kind: EntryKind; event: EventType | null; skipper: SkipperFields };
  edits: LogRevision[];
};

const METERS_PER_SECOND_TO_KNOTS = 3600 / 1852;
const ENGINE_STATE_PATHS = ["propulsion.main.state", "propulsion.0.state"] as const;

const entryInputSchema = z
  .object({
    kind: z.enum(ENTRY_KINDS),
    event: z.enum(EVENT_TYPES).nullable().optional(),
    seaState: z.enum(SEA_STATES).nullable().optional(),
    visibility: z.enum(VISIBILITIES).nullable().optional(),
    sails: z.enum(SAIL_PLANS).nullable().optional(),
    remarks: z.string().max(2000).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "event" && (value.event == null || value.event === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "An event entry needs an event type.",
        path: ["event"],
      });
    }
    if (value.kind !== "event" && value.event) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Only an event entry has an event type.",
        path: ["event"],
      });
    }
  });

export function parseEntryInput(body: unknown): { ok: true; input: EntryInput } | { ok: false; error: string } {
  const parsed = entryInputSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid log entry." };
  }
  const value = parsed.data;
  return {
    ok: true,
    input: {
      kind: value.kind,
      event: value.kind === "event" ? (value.event ?? null) : null,
      skipper: {
        seaState: value.seaState ?? null,
        visibility: value.visibility ?? null,
        sails: value.sails ?? null,
        remarks: (value.remarks ?? "").trim(),
      },
    },
  };
}

/** Europe/Helsinki wall time with a numeric offset, for example `2026-12-10 14:00:00 +02:00`. */
export function formatHelsinki(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const offset = normalizeOffset(get("timeZoneName"));
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")} ${offset}`;
}

function normalizeOffset(name: string): string {
  const match = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(name);
  if (!match) return NOT_AVAILABLE;
  const hours = match[2].padStart(2, "0");
  const minutes = (match[3] ?? "00").padStart(2, "0");
  return `${match[1]}${hours}:${minutes}`;
}

/**
 * Copies the current Signal K values. A path that is missing or not a usable
 * number is stored as "not available". True wind is not calculated from
 * apparent wind, engine state is not inferred from RPM, and a battery
 * current is not derived from the house shunt.
 */
export function captureSnapshot(config: BoatConfig, readings: Partial<Record<string, Reading>>, at: Date): LogSnapshot {
  const paths = config.signalk.paths;
  const position = asPosition(readings[paths.position]?.value);
  const trueAngle = firstPresentNumber(readings, [paths.twaGround, paths.twaWater]);
  return {
    timeUtc: at.toISOString(),
    timeLocal: formatHelsinki(at),
    position: position ? { latitude: roundTo(position.latitude, 6), longitude: roundTo(position.longitude, 6) } : NOT_AVAILABLE,
    cogDeg: courseDeg(readings[paths.cog]?.value),
    sogKn: knots(readings[paths.sog]?.value),
    headingDeg: courseDeg(readings[paths.heading]?.value),
    depthM: meters(readings[paths.depth]?.value, 1),
    apparentWindDeg: signedDeg(readings[paths.awa]?.value),
    apparentWindKn: knots(readings[paths.aws]?.value),
    trueWindDeg: trueAngle.present ? (trueAngle.value == null ? NOT_AVAILABLE : signedDeg(trueAngle.value)) : NOT_AVAILABLE,
    trueWindKn: pathNumber(readings, paths.tws).present
      ? knots(readings[paths.tws]?.value)
      : NOT_AVAILABLE,
    batterySocPercent: socPercent(readings[paths.houseSoc]?.value),
    batteryVoltageV: volts(readings[houseVoltagePath(config) ?? ""]?.value),
    batteryCurrentA: amps(readings[houseCurrentPath(config) ?? ""]?.value),
    batteryCurrents: houseBatteryCurrents(config).map((battery) => ({
      id: battery.id,
      label: battery.label,
      currentA: amps(readings[battery.path]?.value),
    })),
    engineState: engineState(readings),
  };
}

function firstPresentNumber(
  readings: Partial<Record<string, Reading>>,
  paths: string[],
): { present: boolean; value: number | null } {
  for (const path of paths) {
    const found = pathNumber(readings, path);
    if (found.present) return found;
  }
  return { present: false, value: null };
}

function pathNumber(readings: Partial<Record<string, Reading>>, path: string): { present: boolean; value: number | null } {
  if (!path || !(path in readings) || readings[path] == null) return { present: false, value: null };
  return { present: true, value: asNumber(readings[path]?.value) };
}

function courseDeg(value: unknown): Available<number> {
  const radians = asNumber(value);
  if (radians == null) return NOT_AVAILABLE;
  const degrees = ((radians * 180) / Math.PI) % 360;
  return roundTo((degrees + 360) % 360, 1);
}

function signedDeg(value: unknown): Available<number> {
  const radians = asNumber(value);
  if (radians == null) return NOT_AVAILABLE;
  const degrees = ((((radians * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
  return roundTo(degrees === -180 ? 180 : degrees, 1);
}

function knots(value: unknown): Available<number> {
  const metersPerSecond = asNumber(value);
  if (metersPerSecond == null) return NOT_AVAILABLE;
  return roundTo(metersPerSecond * METERS_PER_SECOND_TO_KNOTS, 2);
}

function meters(value: unknown, digits: number): Available<number> {
  const metersValue = asNumber(value);
  if (metersValue == null) return NOT_AVAILABLE;
  return roundTo(metersValue, digits);
}

function volts(value: unknown): Available<number> {
  const voltage = asNumber(value);
  if (voltage == null) return NOT_AVAILABLE;
  return roundTo(voltage, 2);
}

function amps(value: unknown): Available<number> {
  const current = asNumber(value);
  if (current == null) return NOT_AVAILABLE;
  return roundTo(current, 2);
}

function socPercent(value: unknown): Available<number> {
  const ratio = asRatio(value);
  if (ratio == null) return NOT_AVAILABLE;
  return roundTo(ratio * 100, 1);
}

function engineState(readings: Partial<Record<string, Reading>>): Available<string> {
  for (const path of ENGINE_STATE_PATHS) {
    if (!(path in readings) || readings[path] == null) continue;
    const value = readings[path]?.value;
    if (typeof value !== "string") return NOT_AVAILABLE;
    const text = value.trim();
    if (text.length === 0 || text.length > 80) return NOT_AVAILABLE;
    return text;
  }
  return NOT_AVAILABLE;
}

type CreateRecord = {
  v: 1;
  op: "create";
  id: string;
  createdAt: string;
  kind: EntryKind;
  event: EventType | null;
  skipper: SkipperFields;
  snapshot: LogSnapshot;
};

type EditRecord = {
  v: 1;
  op: "edit";
  id: string;
  at: string;
  kind: EntryKind;
  event: EventType | null;
  skipper: SkipperFields;
};

export function createLogbook(filePath: string, options?: { now?: () => Date; id?: () => string }) {
  const now = options?.now ?? (() => new Date());
  const id = options?.id ?? (() => randomUUID());

  return {
    list(): LogEntry[] {
      return fold(readRecords(filePath)).sort(newestFirst);
    },
    get(entryId: string): LogEntry | null {
      return fold(readRecords(filePath)).find((entry) => entry.id === entryId) ?? null;
    },
    create(input: EntryInput, snapshot: LogSnapshot): LogEntry {
      const record: CreateRecord = {
        v: 1,
        op: "create",
        id: id(),
        createdAt: snapshot.timeUtc,
        kind: input.kind,
        event: input.event,
        skipper: input.skipper,
        snapshot,
      };
      appendRecord(filePath, record);
      const stored = this.get(record.id);
      if (!stored) throw new Error("The log entry was written but could not be read back.");
      return stored;
    },
    edit(entryId: string, input: EntryInput): LogEntry | null {
      if (!this.get(entryId)) return null;
      const record: EditRecord = {
        v: 1,
        op: "edit",
        id: entryId,
        at: now().toISOString(),
        kind: input.kind,
        event: input.event,
        skipper: input.skipper,
      };
      appendRecord(filePath, record);
      return this.get(entryId);
    },
    csv(batteries: { id: string }[] = []): string {
      const entries = fold(readRecords(filePath)).sort(oldestFirst);
      const ids = columnIds(batteries, entries);
      const lines = [csvHeader(ids), ...entries.map((entry) => csvRow(entry, ids))];
      return `\uFEFF${lines.join("\r\n")}\r\n`;
    },
  };
}

export type LogbookStore = ReturnType<typeof createLogbook>;

function newestFirst(a: LogEntry, b: LogEntry): number {
  if (a.createdAt === b.createdAt) return a.id < b.id ? 1 : -1;
  return a.createdAt < b.createdAt ? 1 : -1;
}

function oldestFirst(a: LogEntry, b: LogEntry): number {
  return -newestFirst(a, b);
}

function appendRecord(filePath: string, record: CreateRecord | EditRecord): void {
  mkdirSync(dirname(filePath), { recursive: true });
  appendFileSync(filePath, `${JSON.stringify(record)}\n`, "utf8");
}

function readRecords(filePath: string): Array<CreateRecord | EditRecord> {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return [];
  }
  const records: Array<CreateRecord | EditRecord> = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Partial<CreateRecord | EditRecord>;
      if (parsed.v !== 1 || (parsed.op !== "create" && parsed.op !== "edit")) continue;
      records.push(parsed as CreateRecord | EditRecord);
    } catch {
      // A torn last line must not drop the earlier entries.
    }
  }
  return records;
}

function fold(records: Array<CreateRecord | EditRecord>): LogEntry[] {
  const byId = new Map<string, LogEntry>();
  for (const record of records) {
    if (record.op === "create") {
      if (byId.has(record.id)) continue;
      const skipper = { ...record.skipper };
      const position = record.snapshot.position;
      byId.set(record.id, {
        id: record.id,
        createdAt: record.createdAt,
        snapshot: normalizeSnapshot({
          ...record.snapshot,
          position: position === NOT_AVAILABLE ? NOT_AVAILABLE : { ...position },
        }),
        kind: record.kind,
        event: record.event,
        skipper,
        original: { kind: record.kind, event: record.event, skipper: { ...skipper } },
        edits: [],
      });
      continue;
    }
    const current = byId.get(record.id);
    if (!current) continue;
    current.edits.push({
      at: record.at,
      kind: record.kind,
      event: record.event,
      skipper: record.skipper,
    });
    current.kind = record.kind;
    current.event = record.event;
    current.skipper = record.skipper;
  }
  return [...byId.values()];
}

const CSV_BASE = [
  "id",
  "createdAtUtc",
  "timeLocal",
  "kind",
  "event",
  "seaState",
  "visibility",
  "sails",
  "remarks",
  "lastEditedAt",
  "originalKind",
  "originalEvent",
  "originalSeaState",
  "originalVisibility",
  "originalSails",
  "originalRemarks",
  "latitude",
  "longitude",
  "cogDeg",
  "sogKn",
  "headingDeg",
  "depthM",
  "apparentWindDeg",
  "apparentWindKn",
  "trueWindDeg",
  "trueWindKn",
  "batterySocPercent",
  "batteryVoltageV",
  "engineState",
  "houseCurrentA",
];

function csvHeader(ids: string[]): string {
  return [...CSV_BASE, ...ids.map((id) => `${id}CurrentA`)].join(",");
}

function columnIds(configured: { id: string }[], entries: LogEntry[]): string[] {
  const ids = configured.map((battery) => battery.id);
  for (const entry of entries) {
    for (const battery of entry.snapshot.batteryCurrents) {
      if (!ids.includes(battery.id)) ids.push(battery.id);
    }
  }
  return ids;
}

function normalizeSnapshot(snapshot: LogSnapshot): LogSnapshot {
  const raw = snapshot as LogSnapshot & { batteryCurrentA?: unknown; batteryCurrents?: unknown };
  const currents = Array.isArray(raw.batteryCurrents) ? raw.batteryCurrents.map(normalizeBattery).filter((item) => item != null) : [];
  return {
    ...snapshot,
    batteryCurrentA: availableAmps(raw.batteryCurrentA),
    batteryCurrents: currents,
  };
}

function normalizeBattery(value: unknown): BatteryCurrentReading | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { id?: unknown; label?: unknown; currentA?: unknown };
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  return {
    id: record.id,
    label: typeof record.label === "string" && record.label.length > 0 ? record.label : record.id,
    currentA: availableAmps(record.currentA),
  };
}

function availableAmps(value: unknown): Available<number> {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return NOT_AVAILABLE;
}

function csvRow(entry: LogEntry, ids: string[]): string {
  const last = entry.edits[entry.edits.length - 1];
  const position = entry.snapshot.position;
  const cells = [
    entry.id,
    entry.createdAt,
    entry.snapshot.timeLocal,
    entry.kind,
    entry.event ?? "",
    entry.skipper.seaState ?? "",
    entry.skipper.visibility ?? "",
    entry.skipper.sails ?? "",
    entry.skipper.remarks,
    last?.at ?? NOT_AVAILABLE,
    entry.original.kind,
    entry.original.event ?? "",
    entry.original.skipper.seaState ?? "",
    entry.original.skipper.visibility ?? "",
    entry.original.skipper.sails ?? "",
    entry.original.skipper.remarks,
    position === NOT_AVAILABLE ? NOT_AVAILABLE : position.latitude,
    position === NOT_AVAILABLE ? NOT_AVAILABLE : position.longitude,
    entry.snapshot.cogDeg,
    entry.snapshot.sogKn,
    entry.snapshot.headingDeg,
    entry.snapshot.depthM,
    entry.snapshot.apparentWindDeg,
    entry.snapshot.apparentWindKn,
    entry.snapshot.trueWindDeg,
    entry.snapshot.trueWindKn,
    entry.snapshot.batterySocPercent,
    entry.snapshot.batteryVoltageV,
    entry.snapshot.engineState,
    entry.snapshot.batteryCurrentA,
    ...ids.map((id) => entry.snapshot.batteryCurrents.find((battery) => battery.id === id)?.currentA ?? NOT_AVAILABLE),
  ];
  return cells.map(csvCell).join(",");
}

function csvCell(value: string | number): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}
