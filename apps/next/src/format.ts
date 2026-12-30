const HOUR = 3_600_000;
const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const compass = (deg: number): string => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;

/** Local time in the scenario, whatever the computer's own time zone is. */
export function clock(at: number, utcOffsetMinutes: number): string {
  const local = new Date(at + utcOffsetMinutes * 60_000);
  return `${DAYS[local.getUTCDay()]} ${local.toISOString().slice(11, 16)}`;
}

/** With the day of the month, for when the same weekday can come twice: Tue 22 06:00. */
export function dated(at: number, utcOffsetMinutes: number): string {
  const [day, time] = clock(at, utcOffsetMinutes).split(" ");
  return `${day} ${new Date(at + utcOffsetMinutes * 60_000).getUTCDate()} ${time}`;
}

export function duration(ms: number): string {
  if (ms < HOUR) return `${Math.max(0, Math.round(ms / 60_000))} min`;
  return `${Math.round(ms / HOUR)} h`;
}

/** To the minute, for a time that was calculated: 1 h 12 min. */
export function exactly(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes % 60 === 0 ? `${minutes / 60} h` : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

type Wind = { directionDeg: number | null; speedKn: number | null; gustKn: number | null };

/** Sustained wind with gusts in brackets, such as 14 (21). A question mark means not given. */
export function strength({ speedKn, gustKn }: Omit<Wind, "directionDeg">): string {
  return `${speedKn === null ? "?" : Math.round(speedKn)} (${gustKn === null ? "?" : Math.round(gustKn)})`;
}

export function wind(value: Wind): string {
  return `${value.directionDeg === null ? "Direction not given," : compass(value.directionDeg)} ${strength(value)} kn`;
}

/** Degrees and minutes to a thousandth, as a GPS shows them: 38°25.278′N 020°38.622′E. */
export function position(latDeg: number, lonDeg: number): string {
  const part = (deg: number, digits: number, positive: string, negative: string) => {
    // Rounded before splitting, so 59.9996 minutes becomes the next degree and not 60.000.
    const thousandths = Math.round(Math.abs(deg) * 60_000);
    const minutes = ((thousandths % 60_000) / 1000).toFixed(3).padStart(6, "0");
    return `${String(Math.floor(thousandths / 60_000)).padStart(digits, "0")}°${minutes}′${deg < 0 ? negative : positive}`;
  };
  return `${part(latDeg, 2, "N", "S")} ${part(lonDeg, 3, "E", "W")}`;
}
