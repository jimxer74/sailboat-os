import { isComplete, mayThunder, RULES, strongest, type OutlookPoint } from "./assess.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const CARD = {
  /** The card describes these local hours. Anything unusual at any hour becomes an event. */
  dayFromHour: 6,
  dayToHour: 22,
  /** This much above the typical wind stands out. */
  extraSpeedKn: 6,
  extraGustKn: 8,
  extraWaveM: 0.5,
  /** Rain in fewer daytime hours than this share is an event, not the day's weather. */
  rainyShare: 1 / 3,
  /** Hours this close together are one event. */
  joinMs: 2 * HOUR,
} as const;

export type Sky = "sun" | "part-cloud" | "cloud" | "showers" | "rain" | "thunder" | "unknown";

/** Something shorter than the day. `to` is the end of its last hour. */
export type DayEvent =
  | { kind: "waves"; from: number; to: number; night: boolean; review: false; waveM: number }
  | { kind: "thunder" | "rain"; from: number; to: number; night: boolean; review: boolean }
  | { kind: "wind"; from: number; to: number; night: boolean; review: boolean; directionDeg: number | null; speedKn: number | null; gustKn: number | null };

export type DaySummary = {
  start: number;
  /** none: no forecast at all. partial: some hours or values are missing. */
  coverage: "complete" | "partial" | "none";
  sky: Sky;
  /** Typical daytime wind: the middle value, so a short blow does not change it. */
  directionDeg: number | null;
  speedKn: number | null;
  gustKn: number | null;
  /** Typical daytime waves in open water outside the anchorage. */
  waveM: number | null;
  waveFromDeg: number | null;
  /** Highest temperature left in the day. Null when an hour is missing, because that could be the warmest. */
  highC: number | null;
  /** Most of the day is worth a look, not just an event. */
  review: boolean;
  events: DayEvent[];
};

const given = (values: (number | null)[]) => values.filter((value): value is number => value !== null);

function middle(values: (number | null)[]): number | null {
  const sorted = given(values).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null;
}

/** Average direction, with stronger hours counting for more. */
function meanDirection(entries: { directionDeg: number | null; strength: number | null }[]): number | null {
  let x = 0;
  let y = 0;
  for (const { directionDeg, strength } of entries) {
    if (directionDeg === null) continue;
    const weight = Math.max(0.1, strength ?? 0.1);
    x += Math.cos((directionDeg * Math.PI) / 180) * weight;
    y += Math.sin((directionDeg * Math.PI) / 180) * weight;
  }
  return Math.hypot(x, y) < 1e-6 ? null : ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const isWet = (point: { rainMm: number | null }) => point.rainMm !== null && point.rainMm >= 0.2;

function skyFrom(points: Pick<OutlookPoint, "cloudPct" | "rainMm">[], rainy: boolean): Sky {
  // Sun between showers depends on the cloud while it rains, not on a clear evening afterwards.
  const cloud = given((rainy ? points.filter(isWet) : points).map((point) => point.cloudPct));
  const mean = cloud.length ? cloud.reduce((sum, value) => sum + value, 0) / cloud.length : null;
  if (rainy) return mean !== null && mean < 65 ? "showers" : "rain";
  if (mean === null || points.some((point) => point.cloudPct === null || point.rainMm === null)) return "unknown";
  return mean < 25 ? "sun" : mean < 70 ? "part-cloud" : "cloud";
}

/** The picture for a single hour. */
export const skyOfHour = (point: OutlookPoint): Sky => (mayThunder(point) ? "thunder" : skyFrom([point], isWet(point)));

export function dayStarts(now: number, utcOffsetMinutes: number): number[] {
  const offset = utcOffsetMinutes * 60_000;
  const today = Math.floor((now + offset) / DAY) * DAY - offset;
  return Array.from({ length: RULES.lookAheadDays }, (_, day) => today + day * DAY);
}

export function summariseDays(points: OutlookPoint[], now: number, utcOffsetMinutes: number): DaySummary[] {
  // The point covering now may have started earlier. Anything before that is over.
  const covering = points.filter((point) => point.at <= now).at(-1);
  const ahead = points.filter((point) => point === covering || point.at > now).map((point) => ({ ...point, at: Math.max(point.at, now) }));
  return dayStarts(now, utcOffsetMinutes).map((start): DaySummary => {
    const end = start + DAY;
    const from = Math.max(start, now);
    const hours = ahead.filter((point) => point.at >= start && point.at < end);
    if (!hours.length) return { start, coverage: "none", sky: "unknown", directionDeg: null, speedKn: null, gustKn: null, waveM: null, waveFromDeg: null, highC: null, review: false, events: [] };

    const isDaytime = (at: number) => at >= start + CARD.dayFromHour * HOUR && at < start + CARD.dayToHour * HOUR;
    const daytime = hours.filter((point) => isDaytime(point.at));
    const main = daytime.length ? daytime : hours;
    const speedKn = middle(main.map((point) => point.speedKn));
    const gustKn = middle(main.map((point) => point.gustKn));
    const waveM = middle(main.map((point) => point.waveM));
    const review = main.filter((point) => point.verdict === "review").length > main.length / 2;
    const rainy = main.filter(isWet).length >= main.length * CARD.rainyShare;

    const spells = (matches: (point: OutlookPoint) => boolean): OutlookPoint[][] => {
      const found: OutlookPoint[][] = [];
      for (const point of hours.filter(matches)) {
        const last = found.at(-1);
        if (last && point.at - last.at(-1)!.at <= CARD.joinMs) last.push(point);
        else found.push([point]);
      }
      return found;
    };
    const span = (spell: OutlookPoint[]) => {
      const last = spell.at(-1)!.at;
      const next = hours.find((point) => point.at > last)?.at ?? end;
      return { from: spell[0]!.at, to: Math.min(next, end), night: spell.every((point) => !isDaytime(point.at)) };
    };
    const standsOut = (point: OutlookPoint) =>
      (point.speedKn !== null && speedKn !== null && point.speedKn >= speedKn + CARD.extraSpeedKn) ||
      (point.gustKn !== null && gustKn !== null && point.gustKn >= gustKn + CARD.extraGustKn) ||
      (point.verdict === "review" && !review);

    const edges = [from, ...hours.map((point) => point.at), end];
    const covered = edges.every((time, index) => index === 0 || time - edges[index - 1]! <= RULES.forecastGapMs);
    return {
      start,
      coverage: covered && hours.every(isComplete) ? "complete" : "partial",
      sky: skyFrom(main, rainy),
      directionDeg: meanDirection(main.map((point) => ({ directionDeg: point.directionDeg, strength: point.speedKn }))),
      speedKn,
      gustKn,
      waveM,
      highC: covered && hours.every((point) => point.tempC !== null) ? Math.max(...given(hours.map((point) => point.tempC))) : null,
      waveFromDeg: meanDirection(main.map((point) => ({ directionDeg: point.waveFromDeg, strength: point.waveM }))),
      review,
      events: [
        ...spells(mayThunder).map((spell): DayEvent => ({ kind: "thunder", ...span(spell), review: true })),
        ...spells(standsOut).map((spell): DayEvent => {
          const { directionDeg, speedKn: speed, gustKn: gust } = strongest(spell);
          return { kind: "wind", ...span(spell), review: spell.some((point) => point.verdict === "review"), directionDeg, speedKn: speed, gustKn: gust };
        }),
        ...spells((point) => point.waveM !== null && waveM !== null && point.waveM >= waveM + CARD.extraWaveM).map((spell): DayEvent => ({ kind: "waves", ...span(spell), review: false, waveM: Math.max(...given(spell.map((point) => point.waveM))) })),
        ...(rainy ? [] : spells(isWet).map((spell): DayEvent => ({ kind: "rain", ...span(spell), review: false }))),
      ],
    };
  });
}
