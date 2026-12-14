import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

/**
 * Upper bound for the autopilot current limits, in amperes.
 *
 * The HR38's Raymarine ACU-200 course computer is rated at a maximum continuous drive
 * current of 15 A at supply voltage (Raymarine ACU-200 page). A limit above that could
 * never be reached by a healthy pilot, so the schema refuses one.
 */
export const AUTOPILOT_CURRENT_CEILING_A = 15;

/**
 * Deterministic autopilot overload alarm settings. These are hard alarm limits owned by this
 * engine. They are separate from any advisory helm-load thresholds, and nothing
 * here depends on the UI, the cloud or a language model.
 *
 * The alarm watches a short mean of the autopilot's supply current. A level raises only when
 * the mean has stayed at or above its limit for the stated time.
 */
export const autopilotOverloadConfigSchema = z
  .object({
    enabled: z.boolean(),
    /** Warning limit in amperes, as a mean over meanWindowS. */
    warnA: z.number().gt(0).max(AUTOPILOT_CURRENT_CEILING_A),
    /** Alarm limit in amperes, as a mean over meanWindowS. */
    alarmA: z.number().gt(0).max(AUTOPILOT_CURRENT_CEILING_A),
    /** The warning limit must hold this long before it raises. */
    warnForS: z.number().min(0).max(3600).default(300),
    /** The alarm limit must hold this long before it raises. */
    alarmForS: z.number().min(0).max(3600).default(60),
    /** Window of the mean. Brief motor-start peaks are averaged away. */
    meanWindowS: z.number().min(5).max(300).default(30),
    /** A raised level stays until the mean is below this share of its limit... */
    clearRatio: z.number().min(0.5).max(1).default(0.9),
    /** ...for this long. */
    clearAfterS: z.number().min(0).max(3600).default(60),
    /** A reading older than this is stale: it raises nothing and never clears an alarm. */
    staleAfterS: z.number().min(1).max(300).default(15),
    /** Use the size of the current. The sign a shunt reports for a load is unverified on the HR38. */
    useMagnitude: z.boolean().default(true),
  })
  .refine((config) => config.alarmA > config.warnA, {
    message: "Alarm current must be above the warning current.",
    path: ["alarmA"],
  });

export type AutopilotOverloadConfig = z.infer<typeof autopilotOverloadConfigSchema>;

/**
 * STARTING POINTS for the HR38. The drive is reported by the owner as a Raymarine Type 1
 * linear drive and is not confirmed on the boat.
 *
 * Raymarine's Type 1 linear drive specification (install guide, M81130) gives a typical
 * average power consumption of 18 to 36 W, which is 1.5 to 3 A at 12 V. The ACU-200 adds
 * 300 mA in standby and a clutch output of up to 2 A. The sum of the highest published
 * figures is about 5.3 A. Raymarine does not publish a peak or stall current for the drive.
 *
 *  - warning: 6 A, just above that 5.3 A sum, held for 5 min.
 *  - alarm: 10 A, about twice the sum and well under the ACU-200's 15 A continuous limit,
 *    held for 60 s.
 *
 * Replace these with measured values once the shunt is fitted and the drive is confirmed.
 * Off until the skipper arms it, like the other configurable alarms.
 */
export const DEFAULT_AUTOPILOT_OVERLOAD_CONFIG: AutopilotOverloadConfig = {
  enabled: false,
  warnA: 6,
  alarmA: 10,
  warnForS: 300,
  alarmForS: 60,
  meanWindowS: 30,
  clearRatio: 0.9,
  clearAfterS: 60,
  staleAfterS: 15,
  useMagnitude: true,
};

export function loadAutopilotOverloadFile(file: string): AutopilotOverloadConfig {
  try {
    const parsed = autopilotOverloadConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : DEFAULT_AUTOPILOT_OVERLOAD_CONFIG;
  } catch {
    return DEFAULT_AUTOPILOT_OVERLOAD_CONFIG;
  }
}

/** Write to a sibling file, then rename, so a power cut never leaves half a file. */
export function saveAutopilotOverloadFile(file: string, config: AutopilotOverloadConfig): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = file + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(config, null, 2) + "\n");
  renameSync(temp, file);
}
