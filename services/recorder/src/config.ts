import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { houseCurrentPath, houseVoltagePath, type BoatConfig } from "@sailboat/boat-config";
import { DEFAULT_CLOCK_TOLERANCE_MS, DEFAULT_ESTIMATED_SOURCES, defaultRules, ruleFor } from "@sailboat/data-quality";

/**
 * A Signal K path, optionally with "*" for one whole segment, for example
 * "electrical.solar.*.panelPower". Units are whatever Signal K delivers (SI).
 */
const signalkPath = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_$-]+(\.([A-Za-z0-9_$-]+|\*))*$/, "Use a dotted Signal K path. '*' may stand for one segment.");

export const pathKindSchema = z.enum(["number", "position", "text", "object"]);
export type PathKind = z.infer<typeof pathKindSchema>;

export const pathRuleSchema = z
  .object({
    path: signalkPath,
    /** number: a finite number. position: {latitude, longitude}. text: string, boolean or number kept as is. object: an object with numeric fields, such as navigation.attitude. */
    kind: pathKindSchema.default("number"),
    group: z.enum(["navigation", "wind", "environment", "steering", "electrical", "attitude", "other"]).default("other"),
    /** Never store more often than this. */
    intervalS: z.number().min(1).max(3600),
    /** Store again only when the value moved at least this far, in the path's SI unit (metres for a position). 0 stores every interval. */
    deadband: z.number().min(0).default(0),
    /** Store an unchanged value at least this often, so a reader can tell "unchanged" from a silent recorder. */
    heartbeatS: z.number().min(1).max(86400),
    /** No update for this long makes the path stale. */
    staleAfterS: z.number().min(1).max(86400),
    note: z.string().max(300).optional(),
  })
  .refine((rule) => rule.heartbeatS >= rule.intervalS, {
    message: "The heartbeat must not be shorter than the interval.",
    path: ["heartbeatS"],
  });
export type PathRule = z.infer<typeof pathRuleSchema>;

export const recorderConfigSchema = z
  .object({
    enabled: z.boolean(),
    /** Samples are buffered in memory and committed together this often. */
    flushS: z.number().int().min(1).max(60).default(5),
    /** "normal": WAL with synchronous=NORMAL, never corrupt, a power cut can lose the last commits. "full": every commit is synced. */
    durability: z.enum(["normal", "full"]).default("normal"),
    retention: z.object({
      maxAgeDays: z.number().min(1).max(3650),
      maxSizeMB: z.number().min(1).max(65536),
    }),
    /** A $source equal to one of these, or starting with it and a dot, is stored as "estimated". */
    estimatedSources: z.array(z.string().min(1).max(100)).max(20).default(["derived-data"]),
    /** An observation time further than this in the future makes the value invalid. */
    clockToleranceS: z.number().min(0).max(3600).default(5),
    paths: z.array(pathRuleSchema).min(1).max(200),
  })
  .refine((config) => new Set(config.paths.map((rule) => rule.path)).size === config.paths.length, {
    message: "Each path may appear only once.",
    path: ["paths"],
  });
export type RecorderConfig = z.infer<typeof recorderConfigSchema>;

const DEG = Math.PI / 180;

/**
 * Defaults drawn from the boat file and the paths the app already reads. Paths for gear that may
 * not exist (rudder angle, autopilot state, heel, solar) are recorded as missing until data arrives.
 * Nothing here implies the hardware is fitted.
 */
export function defaultRecorderConfig(boat: BoatConfig): RecorderConfig {
  const p = boat.signalk.paths;
  // Stale limits come from the shared data-quality rules, with this boat's alarms.stale limits.
  const shared = defaultRules(boat.alarms.stale);
  const fallbackStaleS = boat.alarms.stale.streamMaxAgeS;
  const rules: PathRule[] = [];
  const add = (rule: Omit<PathRule, "kind" | "group" | "deadband" | "staleAfterS"> & Partial<Pick<PathRule, "kind" | "group" | "deadband">>) => {
    if (rules.some((existing) => existing.path === rule.path)) return;
    const sharedRule = ruleFor(rule.path, shared);
    const staleAfterS = sharedRule ? sharedRule.staleAfterMs / 1000 : fallbackStaleS;
    rules.push({ kind: "number", group: "other", deadband: 0, ...rule, staleAfterS });
  };
  const nav = (path: string, deadband: number) =>
    add({ path, group: "navigation", intervalS: 5, deadband, heartbeatS: 60 });
  const wind = (path: string, deadband: number) =>
    add({ path, group: "wind", intervalS: 5, deadband, heartbeatS: 60 });

  add({ path: p.position, kind: "position", group: "navigation", intervalS: 5, deadband: 2, heartbeatS: 60 });
  nav(p.cog, 1 * DEG);
  nav(p.sog, 0.05);
  nav(p.heading, 1 * DEG);
  nav(p.stw, 0.05);
  nav(p.depth, 0.1);
  nav(p.depthBelowSurface, 0.1);

  wind(p.awa, 2 * DEG);
  wind(p.aws, 0.25);
  wind(p.twaWater, 2 * DEG);
  wind(p.tws, 0.25);
  wind(p.twaGround, 2 * DEG);
  add({ path: "environment.wind.directionTrue", group: "wind", intervalS: 5, deadband: 2 * DEG, heartbeatS: 60,
    note: "Signal K specification path for true wind direction. Nothing on the bench publishes it yet." });

  add({ path: "environment.outside.pressure", group: "environment", intervalS: 60, deadband: 10, heartbeatS: 600 });

  add({ path: "steering.rudderAngle", group: "steering", intervalS: 2, deadband: 0.5 * DEG, heartbeatS: 60,
    note: "EV-200 rudder reference. Not yet seen on a live bus." });
  add({ path: "steering.autopilot.state", kind: "text", group: "steering", intervalS: 1, heartbeatS: 600,
    note: "No source publishes this yet. See docs/hr38-inputs-inventory.md." });

  const houseVoltage = houseVoltagePath(boat);
  const houseCurrent = houseCurrentPath(boat);
  add({ path: p.houseSoc, group: "electrical", intervalS: 30, deadband: 0.005, heartbeatS: 300 });
  if (houseVoltage) add({ path: houseVoltage, group: "electrical", intervalS: 10, deadband: 0.02, heartbeatS: 300 });
  if (houseCurrent) add({ path: houseCurrent, group: "electrical", intervalS: 10, deadband: 0.2, heartbeatS: 300 });
  add({ path: p.starterVoltage, group: "electrical", intervalS: 30, deadband: 0.02, heartbeatS: 300 });
  if (p.autopilotCurrent) {
    add({ path: p.autopilotCurrent, group: "electrical", intervalS: 5, deadband: 0.1, heartbeatS: 60,
      note: "Planned second SmartShunt on the EV-200 feed. Not fitted." });
  }
  if (boat.equipment.mppts.some((mppt) => mppt.status === "present")) {
    add({ path: "electrical.solar.*.panelPower", group: "electrical", intervalS: 30, deadband: 5, heartbeatS: 300,
      note: "Signal K specification path. The MPPT ids are set when signalk-victron-ble is configured." });
  }

  add({ path: "navigation.attitude", kind: "object", group: "attitude", intervalS: 5, deadband: 0.5 * DEG, heartbeatS: 60,
    note: "Heel is the roll field. Whether the EV-1 publishes attitude is unverified." });

  return {
    enabled: true,
    flushS: 5,
    durability: "normal",
    retention: { maxAgeDays: 60, maxSizeMB: 1024 },
    estimatedSources: [...DEFAULT_ESTIMATED_SOURCES],
    clockToleranceS: DEFAULT_CLOCK_TOLERANCE_MS / 1000,
    paths: rules,
  };
}

export function configHash(config: RecorderConfig): string {
  return createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
}

export type LoadedConfig = { config: RecorderConfig; warning: string | null; fromFile: boolean };

/** A missing file gives the defaults. A file that fails validation also gives the defaults, with a warning. */
export function loadRecorderFile(file: string | undefined, boat: BoatConfig): LoadedConfig {
  const defaults = defaultRecorderConfig(boat);
  if (!file) return { config: defaults, warning: null, fromFile: false };
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { config: defaults, warning: null, fromFile: false };
  }
  try {
    const parsed = recorderConfigSchema.safeParse(JSON.parse(text));
    if (parsed.success) return { config: parsed.data, warning: null, fromFile: true };
    return { config: defaults, warning: "Recorder config file is invalid, defaults are in use: " + parsed.error.issues[0]?.message, fromFile: false };
  } catch {
    return { config: defaults, warning: "Recorder config file is not JSON, defaults are in use.", fromFile: false };
  }
}

/** Write to a temporary file and rename, so a crash leaves either the old or the new file. */
export function saveRecorderFile(file: string, config: RecorderConfig): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = file + ".tmp";
  writeFileSync(temp, JSON.stringify(config, null, 2) + "\n");
  renameSync(temp, file);
}
