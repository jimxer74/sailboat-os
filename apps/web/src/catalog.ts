export type WidgetGroup =
  | "Compound"
  | "Data tiles"
  | "Gauges"
  | "Navigation"
  | "Charts"
  | "Energy"
  | "Systems"
  | "Environment"
  | "Media and info"
  | "Advice";

export type CatalogEntry = {
  type: string;
  title: string;
  group: WidgetGroup;
  implemented: boolean;
  compound: boolean;
  minSpan: number;
};

function entries(group: WidgetGroup, implemented: string[], later: string[], compound = false): CatalogEntry[] {
  const row = (type: string, built: boolean): CatalogEntry => ({
    type,
    title: titleFor(type),
    group,
    implemented: built,
    compound,
    minSpan: minSpanFor(type),
  });
  return [...implemented.map((type) => row(type, true)), ...later.map((type) => row(type, false))];
}

const TITLES: Record<string, string> = {
  number: "Number",
  multiValue: "Several values",
  minMaxAvg: "Min, max, average",
  delta: "Change",
  stopwatch: "Stopwatch",
  countdown: "Countdown",
  clock: "Clock",
  statusLight: "Status light",
  switchState: "Switch state",
  roundDial: "Round dial",
  linearBar: "Bar",
  tankLevel: "Tank level",
  socBattery: "State of charge",
  analogNeedle: "Center needle",
  rpm: "RPM",
  rudderAngle: "Rudder angle",
  attitude: "Heel and pitch",
  windDial: "Wind dial",
  compass: "Compass",
  cogSog: "Course and speed",
  xteWaypoint: "Waypoint",
  laylinesVmg: "Laylines and VMG",
  polarTarget: "Polar target",
  miniMap: "Map",
  anchorWatch: "Anchor watch",
  aisTargets: "AIS targets",
  cpaTcpa: "CPA / TCPA",
  tideCurrent: "Tide and current",
  trend: "Trend",
  sparkline: "Sparkline",
  energyBar: "Daily energy",
  windHistogram: "Wind histogram",
  polarPlot: "Polar plot",
  windRose: "Wind rose",
  energyBalance: "Energy balance",
  batteryBank: "Battery bank",
  mppt: "Solar controller",
  inverter: "Inverter",
  fuelRange: "Fuel and range",
  bilge: "Bilge",
  temperatures: "Temperatures",
  engineHours: "Engine hours",
  maintenance: "Maintenance",
  piHealth: "Pi health",
  uplink: "Uplink",
  barometer: "Barometer",
  airWaterTemp: "Air and water",
  humidity: "Humidity",
  sunMoon: "Sun and moon",
  forecast: "Forecast",
  cameraLive: "Camera",
  cameraSnapshot: "Camera snapshot",
  alarms: "Alarms",
  checklist: "Checklist",
  markdown: "Text",
  logbook: "Logbook",
  pageLink: "Page link",
  dailySummary: "Daily summary",
  askTheBoat: "Ask the boat",
  routingSuggestion: "Routing suggestion",
};

const MIN_SPAN: Record<string, number> = {
  windDial: 2,
  roundDial: 2,
  analogNeedle: 2,
  attitude: 2,
  anchorWatch: 2,
  aisTargets: 2,
  laylinesVmg: 2,
  miniMap: 2,
  trend: 2,
  energyBar: 2,
  windHistogram: 2,
  polarPlot: 2,
  windRose: 2,
  energyBalance: 2,
  temperatures: 2,
  maintenance: 2,
  forecast: 2,
  cameraLive: 2,
  alarms: 2,
  checklist: 2,
  logbook: 2,
  dailySummary: 2,
  askTheBoat: 2,
};

function titleFor(type: string): string {
  return TITLES[type] ?? type;
}

function minSpanFor(type: string): number {
  return MIN_SPAN[type] ?? 1;
}

export const CATALOG: CatalogEntry[] = [
  ...entries("Compound", ["windDial", "alarms", "anchorWatch", "aisTargets"], ["miniMap"], true),
  ...entries(
    "Data tiles",
    ["number", "multiValue", "minMaxAvg", "delta", "stopwatch", "countdown", "clock", "statusLight", "switchState"],
    [],
  ),
  ...entries(
    "Gauges",
    ["roundDial", "linearBar", "tankLevel", "socBattery", "analogNeedle", "rpm", "rudderAngle", "attitude"],
    [],
  ),
  ...entries(
    "Navigation",
    ["compass", "cogSog"],
    ["xteWaypoint", "laylinesVmg", "polarTarget", "cpaTcpa", "tideCurrent"],
  ),
  ...entries("Charts", [], ["trend", "sparkline", "energyBar", "windHistogram", "polarPlot", "windRose"]),
  ...entries("Energy", [], ["energyBalance", "batteryBank", "mppt", "inverter", "fuelRange"]),
  ...entries("Systems", [], ["bilge", "temperatures", "engineHours", "maintenance", "piHealth", "uplink"]),
  ...entries("Environment", [], ["barometer", "airWaterTemp", "humidity", "sunMoon", "forecast"]),
  ...entries(
    "Media and info",
    [],
    ["cameraLive", "cameraSnapshot", "checklist", "markdown", "logbook", "pageLink"],
  ),
  ...entries("Advice", [], ["dailySummary", "askTheBoat", "routingSuggestion"]),
];

export const IMPLEMENTED = new Set(CATALOG.filter((entry) => entry.implemented).map((entry) => entry.type));

export function catalogEntry(type: string): CatalogEntry | undefined {
  return CATALOG.find((entry) => entry.type === type);
}
