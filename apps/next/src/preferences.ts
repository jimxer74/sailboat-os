import type { Layouts } from "./layout.js";

/** Display choices, simulated goals and one drawn route kept in this browser. The only things the app stores, and separate from v0.1. */
const HEADER_KEY = "sailboat-next-header";
const ENERGY_KEY = "sailboat-next-energy";
const LAYOUT_KEY = "sailboat-next-layout";
const GOALS_KEY = "sailboat-next-goals";
const ROUTE_KEY = "sailboat-next-route";
export const WEATHER_KEY = "sailboat-next-weather";
export function validityHours(value:string|null) {
  return value && /^[1-6]$/.test(value) ? Number(value) : 6;
}
export const loadValidity = () => validityHours(load(WEATHER_KEY));
export const saveValidity = (hours:number) => keep(WEATHER_KEY,String(validityHours(String(hours))));

/** How the energy panel is shown. It changes no reading, calculation or warning. */
export type EnergyDisplay = { mode: "trend" | "now"; unit: "kWh" | "%" };

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The choice still applies until the page is closed.
  }
}

/** False when the browser would not keep it. Null removes everything. */
function keep(key: string, text: string | null): boolean {
  try {
    if (text === null) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}
export const loadGoals = (): string | null => load(GOALS_KEY);
export const saveGoals = (text: string | null): boolean => keep(GOALS_KEY, text);
export const loadRoute = (): string | null => load(ROUTE_KEY);
export const saveRoute = (text: string | null): boolean => keep(ROUTE_KEY, text);
export const loadHeader = (): string | null => load(HEADER_KEY);
export const saveHeader = (points: readonly string[]): void => save(HEADER_KEY, points);
export const loadLayouts = (): string | null => load(LAYOUT_KEY);
export const saveLayouts = (layouts: Layouts): void => save(LAYOUT_KEY, layouts);
export const loadEnergy = (): string | null => load(ENERGY_KEY);
export const saveEnergy = (display: EnergyDisplay): void => save(ENERGY_KEY, display);

/** Missing or damaged storage gives the default, one choice at a time. */
export function parseEnergy(raw: string | null): EnergyDisplay {
  let saved: Partial<Record<keyof EnergyDisplay, unknown>> | null = null;
  try {
    saved = JSON.parse(raw ?? "");
  } catch {
    // Fall through to the default.
  }
  return { mode: saved?.mode === "now" ? "now" : "trend", unit: saved?.unit === "%" ? "%" : "kWh" };
}
