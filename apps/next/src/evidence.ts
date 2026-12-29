import type { Forecast, Intention, PhysicalContext, Sector } from "./scenario.js";

/** One reading as the simulated yacht sent it. Values may be nonsense; whoever uses them must check. */
export type WindReading = { observedAt: number; directionDeg: number; speedKn: number; gustKn: number };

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
  latestWind: WindReading | null;
  /** Every forecast received so far, oldest first. */
  forecasts: Forecast[];
};
