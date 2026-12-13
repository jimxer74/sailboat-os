/** Synthetic, single-day corridor forecasts. Times are minutes after midnight UTC. */
export type Period = { start: number; end: number; windKn: number | null; waveM: number | null };
export type Candidate = { name: string; distanceNm: number; forecast: Period[] };
export type Passage = { departure: number; speedKn: number; windLimitKn: number; waveLimitM: number };
type Segment = {
  start: number;
  end: number;
  status: "within" | "over" | "unknown";
  windOver: boolean;
  waveOver: boolean;
};
export type Comparison = {
  name: string;
  distanceNm: number;
  duration: number;
  arrival: number;
  segments: Segment[];
  overMinutes: number;
  peakWind: number | null;
  peakWave: number | null;
  incomplete: boolean;
};

// Approximate itinerary distances only. Source and direction in docs/voyage-demo.md.
type Leg = { to: string; nm: number };
function corridor(name: string, legs: Leg[], forecast: Period[]) {
  return { name, legs, distanceNm: legs.reduce((total, leg) => total + leg.nm, 0), forecast };
}

export const demoRoutes = [
  corridor("Mainland", [
    { to: "Parga", nm: 27 }, { to: "Syvota", nm: 12 }, { to: "Mandraki", nm: 21 },
  ], [
    { start: 360, end: 540, windKn: 14, waveM: 0.9 },
    { start: 540, end: 780, windKn: 23, waveM: 1.8 },
    { start: 780, end: 1260, windKn: 16, waveM: 1.1 },
  ]),
  corridor("Islands", [
    { to: "Antipaxos", nm: 40 }, { to: "Paxos", nm: 6 }, { to: "Mandraki", nm: 27 },
  ], [
    { start: 360, end: 540, windKn: 10, waveM: 0.5 },
    { start: 540, end: 780, windKn: 17, waveM: 1.0 },
    { start: 780, end: 1260, windKn: 12, waveM: 0.7 },
  ]),
];

// A second, hypothetical run for the same day. Hold distances, speed and limits fixed.
export const revisedRoutes: Candidate[] = demoRoutes.map(({ name, distanceNm }, index) => ({
  name, distanceNm,
  forecast: index === 0 ? [
    { start: 360, end: 540, windKn: 14, waveM: 0.9 },
    { start: 540, end: 660, windKn: 22, waveM: 1.4 },
    { start: 660, end: 960, windKn: 18, waveM: 1.2 },
    { start: 960, end: 1260, windKn: 16, waveM: 1.1 },
  ] : [
    { start: 360, end: 540, windKn: 10, waveM: 0.5 },
    { start: 540, end: 660, windKn: 17, waveM: 1.0 },
    { start: 660, end: 960, windKn: 19, waveM: 1.7 },
    { start: 960, end: 1260, windKn: 12, waveM: 0.7 },
  ],
}));

export function compareRoute(route: Candidate, plan: Passage): Comparison {
  const { departure, speedKn, windLimitKn, waveLimitM } = plan;
  if (![route.distanceNm, speedKn, windLimitKn, waveLimitM].every(n => Number.isFinite(n) && n > 0) ||
      !Number.isFinite(departure) || departure < 0) throw new RangeError("Invalid passage inputs");
  const duration = route.distanceNm * 60 / speedKn;
  const arrival = departure + duration;
  let cursor = departure;
  let lastEnd = 0;
  const segments: Segment[] = [];
  let peakWind: number | null = null;
  let peakWave: number | null = null;
  let missingWind = false;
  let missingWave = false;
  function add(end: number, wind: number | null, wave: number | null) {
    if (wind == null || !Number.isFinite(wind) || wind < 0) missingWind = true;
    else peakWind = Math.max(peakWind ?? 0, wind);
    if (wave == null || !Number.isFinite(wave) || wave < 0) missingWave = true;
    else peakWave = Math.max(peakWave ?? 0, wave);
    const windOver = wind != null && Number.isFinite(wind) && wind > windLimitKn;
    const waveOver = wave != null && Number.isFinite(wave) && wave > waveLimitM;
    const unknown = wind == null || wave == null || !Number.isFinite(wind) || !Number.isFinite(wave) || wind < 0 || wave < 0;
    segments.push({ start: cursor, end, windOver, waveOver, status: windOver || waveOver ? "over" : unknown ? "unknown" : "within" });
    cursor = end;
  }
  for (const period of route.forecast) {
    if (![period.start, period.end].every(Number.isFinite) || period.start < lastEnd || period.end <= period.start)
      throw new RangeError("Expected ordered, non-overlapping forecast periods");
    lastEnd = period.end;
    if (period.end <= departure || period.start >= arrival) continue;
    if (period.start > cursor) add(period.start, null, null);
    add(Math.min(period.end, arrival), period.windKn, period.waveM);
  }
  if (cursor < arrival) add(arrival, null, null);
  const overMinutes = segments.reduce((sum, s) => sum + (s.status === "over" ? s.end - s.start : 0), 0);
  return {
    name: route.name, distanceNm: route.distanceNm, duration, arrival, segments, overMinutes,
    peakWind: missingWind ? null : peakWind, peakWave: missingWave ? null : peakWave,
    incomplete: missingWind || missingWave,
  };
}
