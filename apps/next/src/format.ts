const HOUR = 3_600_000;
const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const compass = (deg: number): string => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;

/** Local time in the scenario, whatever the computer's own time zone is. */
export function clock(at: number, utcOffsetMinutes: number): string {
  const local = new Date(at + utcOffsetMinutes * 60_000);
  return `${DAYS[local.getUTCDay()]} ${local.toISOString().slice(11, 16)}`;
}

export function duration(ms: number): string {
  if (ms < HOUR) return `${Math.max(0, Math.round(ms / 60_000))} min`;
  return `${Math.round(ms / HOUR)} h`;
}

type Wind = { directionDeg: number | null; speedKn: number | null; gustKn: number | null };

/** Sustained wind with gusts in brackets, such as 14 (21). A question mark means not given. */
export function strength({ speedKn, gustKn }: Omit<Wind, "directionDeg">): string {
  return `${speedKn === null ? "?" : Math.round(speedKn)} (${gustKn === null ? "?" : Math.round(gustKn)})`;
}

export function wind(value: Wind): string {
  return `${value.directionDeg === null ? "Direction not given," : compass(value.directionDeg)} ${strength(value)} kn`;
}
