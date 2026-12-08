import { readFileSync } from "node:fs";
import { ZodError } from "zod";
import { boatConfigSchema, type BoatConfig } from "./schema.js";

export class BoatConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BoatConfigError";
  }
}

export function formatConfigError(error: ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");
}

export function parseBoatConfig(data: unknown): BoatConfig {
  const result = boatConfigSchema.safeParse(data);
  if (!result.success) {
    throw new BoatConfigError(formatConfigError(result.error));
  }
  return result.data;
}

export function loadBoatConfig(path: string): BoatConfig {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BoatConfigError(`Could not read boat config at ${path}: ${message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BoatConfigError(`Boat config at ${path} is not valid JSON: ${message}`);
  }
  try {
    return parseBoatConfig(parsed);
  } catch (error) {
    if (error instanceof BoatConfigError) {
      throw new BoatConfigError(`Boat config at ${path} is invalid.\n${error.message}`);
    }
    throw error;
  }
}
