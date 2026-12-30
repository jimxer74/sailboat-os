/** Display choices kept in this browser. The only things the app stores, and separate from v0.1. */
const HEADER_KEY = "sailboat-next-header";
const ENERGY_KEY = "sailboat-next-energy";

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

export const loadHeader = (): string | null => load(HEADER_KEY);
export const saveHeader = (points: readonly string[]): void => save(HEADER_KEY, points);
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
