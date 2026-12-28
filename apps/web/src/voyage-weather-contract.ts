import type { Point } from "./ionian-forecast";
import type { Lookup } from "./voyage-weather-cache";
import type { Usage } from "./voyage-weather-usage";

/** Same-origin API of the shared Voyage weather service. The server owns every value it can derive. */
export const servicePath = "/voyage-weather/";
export type WeatherRequest = { points: Point[]; currents: boolean; ensemble: boolean; window: boolean };
export type AcquireKind = "batch" | "refresh" | "pair";
export type Access = {
  version: 1;
  /** "off" outside Windows playback. The ordinary planner then keeps its own rules. */
  service: "playback" | "off";
  role: "owner" | "device" | "unpaired";
  read: boolean;
  download: boolean;
  now: number;
};
export type Cost = { units: number; replay: boolean; ensemble: boolean; omitted: boolean };
export type Budget = {
  units: number; now: number; providerUntil: number | null; admissibleAt: number | null;
  allowances: { window: string; remaining: number }[]; binding: string[];
};
export type Coverage = Pick<Lookup, "matches" | "hit" | "covered" | "reason" | "unavailable">;
export type Quote = { now: number; cost: Cost; coverage: Coverage; budget: Budget | null };
/** One immutable provider acquisition, exactly as validated and stored by the server. */
export type SharedSnapshot = { id: string; raw: string; retrieved: number; used: number; saved: boolean };
export type ReadResult = { now: number; cost: Cost; reason: string; snapshot?: SharedSnapshot };
export type AcquireResult = {
  now: number;
  outcome: "download" | "denied" | "failed" | "requote" | "newer" | "interrupted";
  message: string;
  cost: Cost;
  /** Set when a local allowance, not the provider, delays this request. */
  retryAt?: number;
  snapshot?: SharedSnapshot;
};
export type PairedDevice = { id: string; name: string; created: number; expires: number; download: boolean };
export type PairingCode = { code: string; expires: number; addresses: string[] };
export type { Usage };
