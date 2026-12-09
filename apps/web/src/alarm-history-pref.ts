import type { DeviceClass } from "@sailboat/layout";

/** View preference only. This is not written into the layout file. */
const PREFIX = "sailboat-alarms-history-open";

export function historyPreferenceKey(device: DeviceClass): string {
  return `${PREFIX}:${device}`;
}

export function historySectionOpen(
  device: DeviceClass,
  read: (key: string) => string | null = readStorage,
): boolean {
  return read(historyPreferenceKey(device)) !== "0";
}

export function setHistorySectionOpen(
  device: DeviceClass,
  open: boolean,
  write: (key: string, value: string) => void = writeStorage,
): void {
  write(historyPreferenceKey(device), open ? "1" : "0");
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
    // The section still toggles until the next reload.
  }
}
