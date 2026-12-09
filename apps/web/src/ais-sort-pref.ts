import type { DeviceClass } from "@sailboat/layout";
import type { AisSortKey } from "./ais";

/** View preference only. This is not written into the layout file. */
const PREFIX = "sailboat-ais-sort";

export type AisSortPref = { key: AisSortKey; descending: boolean };

export function aisSortKey(device: DeviceClass): string {
  return `${PREFIX}:${device}`;
}

export function readAisSort(
  device: DeviceClass,
  read: (key: string) => string | null = readStorage,
): AisSortPref {
  const raw = read(aisSortKey(device));
  if (!raw) return { key: "tcpa", descending: false };
  const [key, direction] = raw.split(":");
  if (key !== "tcpa" && key !== "cpa" && key !== "range" && key !== "name" && key !== "sog") {
    return { key: "tcpa", descending: false };
  }
  return { key, descending: direction === "desc" };
}

export function writeAisSort(
  device: DeviceClass,
  pref: AisSortPref,
  write: (key: string, value: string) => void = writeStorage,
): void {
  write(aisSortKey(device), `${pref.key}:${pref.descending ? "desc" : "asc"}`);
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The list still uses the choice until the next reload.
  }
}
