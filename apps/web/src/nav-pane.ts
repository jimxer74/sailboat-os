const KEY = "sailboat-nav-minimized";

/** Expanded unless this device stored a minimized menu. Junk is ignored. */
export function readNavMinimized(read: (key: string) => string | null = readStorage): boolean {
  return read(KEY) === "1";
}

export function writeNavMinimized(minimized: boolean, write: (key: string, value: string) => void = writeStorage): void {
  write(KEY, minimized ? "1" : "0");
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
    // The menu still toggles for this visit.
  }
}
