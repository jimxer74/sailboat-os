/** Display choices kept in this browser. The only thing the app stores, and separate from v0.1. */
const HEADER_KEY = "sailboat-next-header";

export function loadHeader(): string | null {
  try {
    return localStorage.getItem(HEADER_KEY);
  } catch {
    return null;
  }
}

export function saveHeader(points: readonly string[]): void {
  try {
    localStorage.setItem(HEADER_KEY, JSON.stringify(points));
  } catch {
    // The choice still applies until the page is closed.
  }
}
