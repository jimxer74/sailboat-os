const HOUR = 3_600_000;
const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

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

/** The date by itself, with the year when it is not the year that `now` is in: 15 Jun, or 15 Jun 2028. */
export function day(at: number, utcOffsetMinutes: number, now = NaN): string {
  const [local, today] = [new Date(at + utcOffsetMinutes * 60_000), new Date(now + utcOffsetMinutes * 60_000)];
  return `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}${local.getUTCFullYear() === today.getUTCFullYear() ? "" : ` ${local.getUTCFullYear()}`}`;
}

/** For a field with a date and a time: 2026-07-06T09:00, on the yacht's own clock. */
export const writeLocal = (at: number, utcOffsetMinutes: number): string => new Date(at + utcOffsetMinutes * 60_000).toISOString().slice(0, 16);
/** NaN when it is not a whole date and time. The computer's own time zone is never used. */
export const readLocal = (text: string, utcOffsetMinutes: number): number => (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(text) ? Date.parse(`${text}Z`) - utcOffsetMinutes * 60_000 : NaN);
export const zone = (utcOffsetMinutes: number): string => {
  const [hours, minutes] = [Math.floor(Math.abs(utcOffsetMinutes) / 60), Math.abs(utcOffsetMinutes) % 60];
  return utcOffsetMinutes === 0 ? "UTC" : `UTC${utcOffsetMinutes < 0 ? "−" : "+"}${hours}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}`;
};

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
