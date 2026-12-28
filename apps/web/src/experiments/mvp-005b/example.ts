import type { Exposure, SyntheticLimit } from "../mvp-005a/screen";
import type { Barrier, Dependency } from "./strategies";

const source = { source: "synthetic fixture", revision: "bench-1" };
const evidence = { ...source, review: "synthetic-reviewed" as const };
const applicability = "fixture-only" as const;
const sustainedFrame = "true-wind-10m-sustained";
const gustFrame = "true-wind-10m-preceding-hour-max";
const hsFrame = "significant-wave-height";
const limits: SyntheticLimit[] = [
  { ...evidence, applicability, metric: "sustained", unit: "kn", frame: sustainedFrame, upper: 30 },
  { ...evidence, applicability, metric: "gust", unit: "kn", frame: gustFrame, upper: 40 },
  { ...evidence, applicability, metric: "hs", unit: "m", frame: hsFrame, upper: 4 },
];
const reading = (value: number, unit: string, frame: string) => ({ value, unit, frame, quality: "supported" as const });
const hour = (startMinute: number, wind: number, gust: number): Exposure => ({
  ...source, startMinute, endMinute: startMinute + 60, coverage: "supported", gustWindowEndMinute: startMinute + 60,
  sustained: reading(wind, "kn", sustainedFrame), gust: reading(gust, "kn", gustFrame), hs: reading(2, "m", hsFrame),
});
const dependencies: Dependency[] = [
  { ...evidence, id: "shared-power", status: "unavailable" },
  { ...evidence, id: "synthetic-refuge-evidence", status: "available" },
  { ...evidence, id: "crew", status: "available", review: "unreviewed" },
];
const checked = { ...source, condition: "supported", applicability: "synthetic-reviewed" } as const;
const barriers: Barrier[] = [
  { ...checked, id: "steering", category: "steering-fallback", prerequisites: ["shared-power"] },
  { ...checked, id: "comms", category: "communications", prerequisites: ["shared-power"] },
  { ...checked, id: "refuge", category: "refuge", prerequisites: ["synthetic-refuge-evidence"] },
  { ...checked, id: "conventional", category: "conventional-drogue", condition: "unknown", prerequisites: ["attachment", "crew"] },
  { ...checked, id: "series", category: "series-drogue", applicability: "unknown", prerequisites: ["procedure"] },
  { ...checked, id: "anchor", category: "sea-anchor", condition: "unknown", prerequisites: ["sea-room"] },
];
const fixture = {
  decisionMinute: 0, limits, barriers, dependencies,
  weather: [hour(0, 20, 33), hour(60, 17, 26)],
  options: [
    { id: "original", kind: "original" as const, departureMinute: 0, durationMinutes: 60 },
    { id: "delayed", kind: "delay" as const, departureMinute: 60, durationMinutes: 60 },
  ],
};

export { fixture, evidence, reading, gustFrame, hour };
