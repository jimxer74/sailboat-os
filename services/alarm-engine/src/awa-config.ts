import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

export const awaConfigSchema = z
  .object({
    enabled: z.boolean(),
    minDeg: z.number().min(0).max(179),
    maxDeg: z.number().min(1).max(180),
    delayS: z.number().min(0).max(600).default(10),
    hysteresisDeg: z.number().min(0).max(40).default(3),
  })
  .refine((config) => config.maxDeg > config.minDeg, {
    message: "Maximum apparent wind angle must be greater than the minimum.",
    path: ["maxDeg"],
  })
  .refine((config) => config.hysteresisDeg * 2 < config.maxDeg - config.minDeg, {
    message: "Hysteresis must be smaller than half the range so the alarm can clear.",
    path: ["hysteresisDeg"],
  });

export type AwaConfig = z.infer<typeof awaConfigSchema>;

export const DEFAULT_AWA_CONFIG: AwaConfig = {
  enabled: false,
  minDeg: 30,
  maxDeg: 60,
  delayS: 10,
  hysteresisDeg: 3,
};

export function loadAwaFile(file: string): AwaConfig {
  try {
    const parsed = awaConfigSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : DEFAULT_AWA_CONFIG;
  } catch {
    return DEFAULT_AWA_CONFIG;
  }
}

export function saveAwaFile(file: string, config: AwaConfig): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
}
