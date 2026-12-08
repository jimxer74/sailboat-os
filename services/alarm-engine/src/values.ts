export function asRatio(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value >= 0 && value <= 1) return value;
  // signalk-victron-ble has shipped state of charge as a percent. Accept both.
  if (value > 1 && value <= 100) return value / 100;
  return null;
}

export function asNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export function asPosition(value: unknown): { latitude: number; longitude: number } | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { latitude?: unknown; longitude?: unknown };
  if (typeof record.latitude !== "number" || typeof record.longitude !== "number") return null;
  if (!Number.isFinite(record.latitude) || !Number.isFinite(record.longitude)) return null;
  if (record.latitude < -90 || record.latitude > 90) return null;
  if (record.longitude < -180 || record.longitude > 180) return null;
  return { latitude: record.latitude, longitude: record.longitude };
}

/** Float switch closed, or any of the common on-values a contact gets mapped to. */
export function isSwitchOn(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  return text === "on" || text === "high" || text === "true" || text === "triggered" || text === "1";
}

export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function formatPercent(ratio: number): string {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(ratio * 100)}%`;
}

export function formatMeters(meters: number): string {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(meters)} m`;
}

export function formatVolts(volts: number): string {
  return `${new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(volts)} V`;
}
