import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

/** The shared quality rules refuse wind above 75 m/s (145.8 kn), so a higher limit could never raise. */
export const WIND_LIMIT_MAX_KN = 145;

const limit = z.number().gt(0).max(WIND_LIMIT_MAX_KN).nullable();

/** Limits belong to the skipper. There is no default limit, and a rule without one cannot be switched on. */
export const windSpeedRuleSchema = z
  .object({
    enabled: z.boolean(),
    warnKn: limit,
    alarmKn: limit,
    /** Every reading must stay at or above the limit for this long to raise, and below the clear level to clear. */
    delayS: z.number().min(0).max(600).default(10),
    /** A raised level clears only below its limit minus this. */
    hysteresisKn: z.number().min(0).max(20).default(2),
  })
  .refine((rule) => !rule.enabled || rule.warnKn != null || rule.alarmKn != null, {
    message: "Set a warning or alarm wind speed before switching this on.",
    path: ["enabled"],
  })
  .refine((rule) => rule.warnKn == null || rule.alarmKn == null || rule.alarmKn > rule.warnKn, {
    message: "Alarm wind speed must be above the warning wind speed.",
    path: ["alarmKn"],
  })
  .refine((rule) => rule.hysteresisKn < Math.min(rule.warnKn ?? Infinity, rule.alarmKn ?? Infinity), {
    message: "The clear margin must be smaller than the wind speed limits.",
    path: ["hysteresisKn"],
  });

export const windSpeedConfigSchema = z.object({ apparent: windSpeedRuleSchema, true: windSpeedRuleSchema });

export type WindSpeedRule = z.infer<typeof windSpeedRuleSchema>;
export type WindSpeedConfig = z.infer<typeof windSpeedConfigSchema>;

const OFF: WindSpeedRule = { enabled: false, warnKn: null, alarmKn: null, delayS: 10, hysteresisKn: 2 };
export const DEFAULT_WIND_SPEED_CONFIG: WindSpeedConfig = { apparent: OFF, true: OFF };

/** `problem` is true when a saved file exists but cannot be used. The alarms are then off, and the app says so. */
export function loadWindSpeedFile(file: string): { config: WindSpeedConfig; problem: boolean } {
  if (!existsSync(file)) return { config: DEFAULT_WIND_SPEED_CONFIG, problem: false };
  try {
    const parsed = windSpeedConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (parsed.success) return { config: parsed.data, problem: false };
  } catch { /* reported below */ }
  console.error(`Wind speed alarm settings in ${file} could not be read. Wind speed alarms are off.`);
  return { config: DEFAULT_WIND_SPEED_CONFIG, problem: true };
}

/** Write to a sibling file, then rename, so a power cut never leaves half a file. */
export function saveWindSpeedFile(file: string, config: WindSpeedConfig): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`);
  renameSync(temp, file);
}
