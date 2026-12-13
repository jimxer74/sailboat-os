import type { Passage } from "./voyage";

// Bump the edition when either the itinerary or the synthetic weather changes.
export const edition = "Ionian demo 1";
const key = "sailboat-voyage:" + edition;
export const maxScenarios = 6;
export const choices = {
  departure: [360, 420, 480, 540, 600, 660, 720, 780, 840, 900],
  speedKn: [4, 5, 6],
  windLimitKn: [16, 20, 25],
  waveLimitM: [0.8, 1, 1.5, 2],
};
export const defaults: Passage = { departure: 360, speedKn: 5, windLimitKn: 20, waveLimitM: 1.5 };
const fields = Object.keys(choices) as (keyof Passage)[];
export const samePlan = (a: Passage, b: Passage) => fields.every(field => a[field] === b[field]);
export type ScenarioStorage = Pick<Storage, "getItem" | "setItem">;

export function readScenarios(storage: ScenarioStorage): Passage[] {
  const raw: unknown = JSON.parse(storage.getItem(key) ?? "[]");
  if (!Array.isArray(raw) || raw.length > maxScenarios) throw new Error("Invalid scenario list");
  const plans: Passage[] = [];
  for (const item of raw) {
    if (!item || !fields.every(field => choices[field].includes(item[field]))) throw new Error("Invalid scenario");
    const { departure, speedKn, windLimitKn, waveLimitM } = item;
    if (!plans.some(p => samePlan(p, item))) plans.push({ departure, speedKn, windLimitKn, waveLimitM });
  }
  return plans;
}

export function writeScenarios(storage: ScenarioStorage, plans: Passage[]) {
  storage.setItem(key, JSON.stringify(plans));
}
