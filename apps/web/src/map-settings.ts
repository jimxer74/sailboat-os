import type { DeviceClass } from "@sailboat/layout";
import { clampPrefs, DEFAULT_MAP_PREFS, type MapPrefs } from "./map-logic";

const PREFIX = "sailboat-map";

export function mapSettingsKey(device: DeviceClass): string {
  return `${PREFIX}:${device}`;
}

export function readMapSettings(
  device: DeviceClass,
  read: (key: string) => string | null = readStorage,
): MapPrefs {
  const raw = read(mapSettingsKey(device));
  if (!raw) return { ...DEFAULT_MAP_PREFS };
  try {
    return clampPrefs(JSON.parse(raw) as Partial<MapPrefs>);
  } catch {
    return { ...DEFAULT_MAP_PREFS };
  }
}

export function writeMapSettings(
  device: DeviceClass,
  prefs: MapPrefs,
  write: (key: string, value: string) => void = writeStorage,
): void {
  write(mapSettingsKey(device), JSON.stringify(clampPrefs(prefs)));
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
    // The map still uses the choice until the next reload.
  }
}
