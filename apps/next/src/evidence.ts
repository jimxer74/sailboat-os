import type { AnchorageMap, AnchorWatch, Forecast, Intention, PhysicalContext, Sector } from "./scenario.js";

/** One reading as the simulated yacht sent it. Values may be nonsense; whoever uses them must check. */
export type WindReading = { observedAt: number; directionDeg: number; speedKn: number; gustKn: number };

export type PositionReading = { observedAt: number; latDeg: number; lonDeg: number };

export type AisReport = PositionReading & { name: string; headingDeg: number };

/** Readings the header can show, in the units it shows them in. */
export const INSTRUMENTS = ["aws", "awa", "depth", "houseSoc", "houseCurrent", "houseVoltage", "starterVoltage", "sog", "heading"] as const;
export type InstrumentId = (typeof INSTRUMENTS)[number];
export type InstrumentReading = { value: number; observedAt: number };

/**
 * Everything the yacht and crew could know at one moment, and the only input to the advice logic.
 * It carries no scenario name, no true weather and nothing that has not happened yet.
 */
export type Evidence = {
  now: number;
  utcOffsetMinutes: number;
  physicalContext: { value: PhysicalContext; reportedAt: number | null };
  intention: { value: Intention; reportedAt: number | null };
  /** Skipper-described. Null when nobody has described it. */
  shelter: Sector[] | null;
  map: AnchorageMap | null;
  position: PositionReading | null;
  /** The anchor watch the skipper has set: where the anchor was dropped, and the rode and tolerance. */
  anchor: ({ latDeg: number; lonDeg: number } & AnchorWatch) | null;
  /** The last report heard from each other boat. */
  ais: AisReport[];
  latestWind: WindReading | null;
  instruments: Record<InstrumentId, InstrumentReading | null>;
  /** Forecast models in order of preference. */
  models: string[];
  /** Every forecast received so far. */
  forecasts: Forecast[];
};
