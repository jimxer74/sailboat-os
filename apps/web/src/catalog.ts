import type { GenericSettings, QuantityUnit } from "@sailboat/layout";

export type WidgetGroup = "Compound" | "Generic";

export type GenericPresetId = "soc" | "depth" | "sog" | "voltage";

export type CatalogEntry = {
  type: string;
  title: string;
  group: WidgetGroup;
  implemented: boolean;
  compound: boolean;
  preset?: GenericPresetId;
};

export type GenericPreset = {
  title: string;
  path: string;
  unit: QuantityUnit;
  settings: GenericSettings;
};

export const GENERIC_PRESETS: Record<GenericPresetId, GenericPreset> = {
  soc: {
    title: "House battery",
    path: "electrical.batteries.house.capacity.stateOfCharge",
    unit: "percent",
    settings: {
      format: "percentage",
      decimals: 1,
      style: "gauge",
      min: 0,
      max: 100,
      thresholdSide: "low",
      warn: 30,
      alarm: 20,
      sourceUnit: "ratio",
    },
  },
  depth: {
    title: "Depth",
    path: "environment.depth.belowTransducer",
    unit: "m",
    settings: { format: "decimal", decimals: 1, style: "number", thresholdSide: "low", sourceUnit: "m" },
  },
  sog: {
    title: "SOG",
    path: "navigation.speedOverGround",
    unit: "kn",
    settings: { format: "integer", decimals: 1, style: "number", thresholdSide: "high", sourceUnit: "m/s" },
  },
  voltage: {
    title: "Battery voltage",
    path: "electrical.batteries.starter.voltage",
    unit: "V",
    settings: {
      format: "decimal",
      decimals: 2,
      style: "bar",
      min: 10,
      max: 15,
      thresholdSide: "low",
      warn: 12.2,
      alarm: 11.8,
      sourceUnit: "V",
    },
  },
};

const COMPOUNDS: CatalogEntry[] = [
  { type: "windDial", title: "Wind dial", group: "Compound", implemented: true, compound: true },
  { type: "alarms", title: "Alarms", group: "Compound", implemented: true, compound: true },
  { type: "anchorWatch", title: "Anchor watch", group: "Compound", implemented: true, compound: true },
  { type: "aisTargets", title: "AIS targets", group: "Compound", implemented: true, compound: true },
  { type: "miniMap", title: "Map", group: "Compound", implemented: false, compound: true },
];

const GENERICS: CatalogEntry[] = [
  { type: "generic", title: "Generic (number / bar / gauge)", group: "Generic", implemented: true, compound: false },
  { type: "generic", title: "House SoC", group: "Generic", implemented: true, compound: false, preset: "soc" },
  { type: "generic", title: "Depth", group: "Generic", implemented: true, compound: false, preset: "depth" },
  { type: "generic", title: "SOG", group: "Generic", implemented: true, compound: false, preset: "sog" },
  { type: "generic", title: "Battery voltage", group: "Generic", implemented: true, compound: false, preset: "voltage" },
];

export const CATALOG: CatalogEntry[] = [...COMPOUNDS, ...GENERICS];

export const IMPLEMENTED = new Set(CATALOG.filter((entry) => entry.implemented).map((entry) => entry.type));

export function catalogEntry(type: string): CatalogEntry | undefined {
  return CATALOG.find((entry) => entry.type === type && !entry.preset);
}
