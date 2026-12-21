// Synthetic transport adapted from #36 at 842d03e. Never import from application code.
export const start = Date.UTC(2026, 11, 19);
export function bench(gustDelayMs = 0, missingSlot = -1) {
  let time = start, offline = false, calls = 0, gustFailure = false;
  const request: typeof fetch = async input => {
    calls++;
    const url = new URL(String(input));
    const gust = url.searchParams.get("hourly")!.includes("wind_gusts_10m");
    if (offline || (gust && gustFailure)) throw Error("offline");
    if (gust) time += gustDelayMs;
    const count = Number(url.searchParams.get("forecast_days")) * 24;
    const times = Array.from({ length: count }, (_, i) => start / 1000 + i * 3600);
    const lat = url.searchParams.get("latitude")!.split(",").map(Number);
    const lon = url.searchParams.get("longitude")!.split(",").map(Number);
    return Response.json(lat.map((latitude, location_id) => ({
      latitude, longitude: lon[location_id], location_id, utc_offset_seconds: 0,
      hourly_units: { time: "unixtime", wind_speed_10m: "kn", wind_direction_10m: "°",
        wave_height: "m", wave_direction: "°", wave_period: "s", wind_gusts_10m: "kn" },
      hourly: { time: times, wind_speed_10m: times.map(() => gustFailure ? 22 : 10), wind_direction_10m: times.map(() => 90),
        wave_height: times.map(() => location_id % 3 === 1 ? 1.8 : 0.3), wave_direction: times.map(() => 150),
        wave_period: times.map(() => 7), wind_gusts_10m: gust ? times.map((_, i) => i === missingSlot ? null : 18) : undefined },
    })));
  };

  return {
    request, now: () => time, offline: () => offline, calls: () => calls,
    disconnect() { offline = true; }, failGust() { gustFailure = true; },
    advance(ms: number) { time += ms; },
  };
}
