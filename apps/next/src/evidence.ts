import type { SailInput } from "./sail-configurations.js";
import type { Scenario } from "./scenario.js";
import type { AnchorageMap, AnchorWatch, EnergyInputs, Forecast, FuelInputs, FuelReport, HarvestReading, Intention, PassageIdea, PhysicalContext, Sector, SolarCheck, SourceKind, SunReading, WaterInputs } from "./scenario.js";
import type { ElectricalEvidence } from "./telemetry/index.js";

/** One reading as the simulated yacht sent it. Values may be nonsense; whoever uses them must check. */
export type WindReading = { observedAt: number; directionDeg: number; speedKn: number; gustKn: number };

export type PositionReading = { observedAt: number; latDeg: number; lonDeg: number };

/** The anchor alarm as the skipper has set it. Off keeps the place, so it can be started again. */
export type Watch = {
  latDeg: number;
  lonDeg: number;
  state: "on" | "paused" | "off";
  /** Rode and tolerance, or null when they are not known. */
  rode: AnchorWatch | null;
  /** A radius the skipper chose. Null follows the rode and the measured depth. */
  radiusM: number | null;
};

export type AisReport = PositionReading & { name: string; headingDeg: number };

/** Readings the header can show, in the units it shows them in. */
export const INSTRUMENTS = ["aws", "awa", "depth", "houseSoc", "houseCurrent", "houseVoltage", "starterVoltage", "sog", "heading"] as const;
export type InstrumentId = (typeof INSTRUMENTS)[number];
export type InstrumentReading = { value: number; observedAt: number };

/** What was entered, with only the solar forecasts received so far. The stock is the battery reading. */
export type EnergyEvidence = Omit<EnergyInputs, "sources" | "solarCheck"> & { sources: SourceReading[] | null; solarCheck?: SolarCheckEvidence };
/** The array as entered, and the last readings received for judging its output. */
export type SolarCheckEvidence = { array: SolarCheck["array"]; sun: SunReading | null; harvest: HarvestReading | null };
/** Power from one fitted charging source into the house system, in watts. */
export type SourceReading = { name: string; kind: SourceKind; measured: boolean; reading: InstrumentReading | null };
/** What was entered, and the last tank reading in litres. */
export type WaterEvidence = WaterInputs & { level: InstrumentReading | null };

/** What was entered, and the crew's last report of the usable fuel. */
export type FuelEvidence = Omit<FuelInputs, "reports"> & { report: FuelReport | null };

/** A start time the crew chose to prepare for, and what it was chosen on. Not a departure. */
export type DepartureChoice = { departure: number; candidateId: string; routeRevision: string; assumptionsRevision: string; criteriaRevision: string; forecastIssuedAt: number; result: string };

/**
 * Everything the yacht and crew could know at one moment, and the only input to the advice logic.
 * It carries no scenario name, no true weather and nothing that has not happened yet.
 */
export type Evidence = {
  /** Full simulated provenance and quality for the selected electrical stream. */
  electricalReplay?: ElectricalEvidence;
  now: number;
  utcOffsetMinutes: number;
  physicalContext: { value: PhysicalContext; reportedAt: number | null };
  intention: { value: Intention; reportedAt: number | null };
  /** Skipper-described. Null when nobody has described it. */
  shelter: Sector[] | null;
  map: AnchorageMap | null;
  /** The point the map is measured from. */
  mapAt: { latDeg: number; lonDeg: number };
  position: PositionReading | null;
  /** Every position measured since the start, or since the skipper reset the area covered. */
  track: PositionReading[];
  anchor: Watch | null;
  /** The last report heard from each other boat. */
  ais: AisReport[];
  latestWind: WindReading | null;
  instruments: Record<InstrumentId, InstrumentReading | null>;
  /** Forecast models in order of preference. */
  models: string[];
  /** Every forecast received so far. */
  forecasts: Forecast[];
  /** An idea for a passage, with only what had been entered and received by now, the goal the crew linked it to and the start time they chose. */
  passage?: (PassageIdea & { goalId: string | null; chosen: DepartureChoice | null }) | null;
  routePlanning?: Scenario["routePlanning"];
  /** `sails` comes only from a practice scenario of the app, never from a file. */
  geographicStudy?: NonNullable<Scenario["geographicStudy"]> & { sails?: SailInput };
  /** Null when nothing is known about them. */
  resources: { energy: EnergyEvidence | null; water: WaterEvidence | null; fuel?: FuelEvidence | null };
};
