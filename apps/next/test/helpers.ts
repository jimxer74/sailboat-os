import { readFileSync } from "node:fs";
import { parseScenario, type Scenario } from "../src/scenario.js";

export const SUPPLIED = ["settled-anchorage", "changing-anchorage", "interrupted-evidence", "fuel-autonomy", "solar-check", "passage-idea", "passage-reserves", "passage-long"] as const;

export const scenarioText = (name: string): string => readFileSync(new URL(`../scenarios/${name}.json`, import.meta.url), "utf8");

export function supplied(name: string): Scenario {
  const result = parseScenario(scenarioText(name));
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.scenario;
}
