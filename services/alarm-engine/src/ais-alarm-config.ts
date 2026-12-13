import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

/**
 * Deterministic AIS CPA/TCPA alarm settings. These are hard alarm limits,
 * owned by this engine and kept apart from any advisory thresholds in the UI.
 */
export const aisAlarmConfigSchema = z
  .object({
    enabled: z.boolean(),
    warnCpaNm: z.number().gt(0).max(10),
    alarmCpaNm: z.number().gt(0).max(10),
    tcpaMin: z.number().gt(0).max(120),
    minTargetSogKn: z.number().min(0).max(30).default(0.5),
    ignoreMooredOrAnchored: z.boolean().default(true),
    delayS: z.number().min(0).max(600).default(10),
    hysteresisNm: z.number().min(0).max(1).default(0.1),
  })
  .refine((config) => config.alarmCpaNm <= config.warnCpaNm, {
    message: "Alarm CPA must be at or inside the warning CPA.",
    path: ["alarmCpaNm"],
  });

export type AisAlarmConfig = z.infer<typeof aisAlarmConfigSchema>;
export type AisAlarmLimits = Omit<AisAlarmConfig, "enabled">;
export type AisAlarmPresetId = "offshore" | "coastal";

export const AIS_ALARM_PRESETS: Readonly<Record<AisAlarmPresetId, Readonly<AisAlarmLimits>>> = {
  offshore: {
    warnCpaNm: 1,
    alarmCpaNm: 0.5,
    tcpaMin: 30,
    minTargetSogKn: 0.5,
    ignoreMooredOrAnchored: true,
    delayS: 10,
    hysteresisNm: 0.1,
  },
  coastal: {
    warnCpaNm: 0.5,
    alarmCpaNm: 0.25,
    tcpaMin: 15,
    minTargetSogKn: 0.5,
    ignoreMooredOrAnchored: true,
    delayS: 10,
    hysteresisNm: 0.05,
  },
};

/** Off until the skipper arms it, like the apparent wind alarm. Offshore limits. */
export const DEFAULT_AIS_ALARM_CONFIG: AisAlarmConfig = { enabled: false, ...AIS_ALARM_PRESETS.offshore };

/** The preset these limits equal exactly, or "custom". */
export function matchAisAlarmPreset(config: AisAlarmLimits): AisAlarmPresetId | "custom" {
  for (const id of Object.keys(AIS_ALARM_PRESETS) as AisAlarmPresetId[]) {
    const preset = AIS_ALARM_PRESETS[id];
    const same = (Object.keys(preset) as (keyof AisAlarmLimits)[]).every((key) => preset[key] === config[key]);
    if (same) return id;
  }
  return "custom";
}

export function loadAisAlarmFile(file: string): AisAlarmConfig {
  try {
    const parsed = aisAlarmConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : DEFAULT_AIS_ALARM_CONFIG;
  } catch {
    return DEFAULT_AIS_ALARM_CONFIG;
  }
}

/** Write to a sibling file, then rename, so a power cut never leaves half a file. */
export function saveAisAlarmFile(file: string, config: AisAlarmConfig): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`);
  renameSync(temp, file);
}
