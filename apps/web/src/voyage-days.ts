import { oceanDeadlineHours } from "./voyage-ocean";
import type { Route } from "./voyage-planner";

const day = 86400000;
export function utcDate(date: string, offset: number) {
  return new Date(Date.parse(date + "T00:00:00Z") + offset * day).toISOString().slice(0, 10);
}

export function deadlineHour(date: string, arrival: string, hour: number, ocean = false) {
  const offset = (Date.parse(arrival + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / day;
  if (!Number.isInteger(offset) || offset < 0 || offset >= (ocean ? oceanDeadlineHours / 24 : 5) || !Number.isInteger(hour) || hour < 0 || hour > 23)
    throw Error(ocean ? "Choose an arrival within ten UTC dates, at hour 00–23." : "Choose an arrival from the departure date through the next four UTC dates, at hour 00–23.");
  return offset * 24 + hour;
}

// Include turn time in elapsed hours. Estimate distance only while moving,
// using each leg's mean speed when it straddles midnight.
export function dailyProgress(route: Route, date: string) {
  const days = [];
  for (let i = 0; i * 24 < route.arrival; i++) {
    const start = Math.max(route.departure, i * 24);
    const end = Math.min(route.arrival, (i + 1) * 24);
    if (end <= start) continue;
    const miles = route.legs.reduce((sum, leg) => sum + leg.speed *
      Math.max(0, Math.min(end, leg.end) - Math.max(start, leg.start)), 0);
    days.push({ date: utcDate(date, i), duration: end - start, miles });
  }
  return days;
}
