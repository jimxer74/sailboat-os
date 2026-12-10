/** Display math for the one generic widget. Values stay in the widget; nothing here raises an alarm. */

export const QUANTITY_UNITS = [
  "kn",
  "m/s",
  "m",
  "ft",
  "deg",
  "rad",
  "V",
  "A",
  "W",
  "percent",
  "ratio",
  "C",
  "K",
  "hPa",
  "Pa",
] as const;

export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

export type GenericFormat = "integer" | "decimal" | "percentage";
export type GenericStyle = "number" | "bar" | "gauge";
export type ThresholdSide = "low" | "high";
export type GenericTone = "normal" | "warn" | "alarm";

export type GenericView = {
  format: GenericFormat;
  decimals: 1 | 2 | 3;
  style: GenericStyle;
  min?: number;
  max?: number;
  warn?: number;
  alarm?: number;
  thresholdSide: ThresholdSide;
  sourceUnit?: QuantityUnit;
  displayUnit?: QuantityUnit;
};

const KNOTS_PER_MPS = 3600 / 1852;

export function unitForPath(path: string): QuantityUnit | undefined {
  if (path.endsWith("stateOfCharge") || path.endsWith("currentLevel")) return "ratio";
  if (path.endsWith("voltage")) return "V";
  if (path.endsWith("current")) return "A";
  if (path.endsWith("temperature") || path.includes(".temperature")) return "K";
  if (
    path.endsWith("speedOverGround") ||
    path.endsWith("speedThroughWater") ||
    path.endsWith("speedApparent") ||
    path.endsWith("speedTrue") ||
    path.includes("wind.speed")
  ) {
    return "m/s";
  }
  if (
    path.endsWith("courseOverGroundTrue") ||
    path.endsWith("headingTrue") ||
    path.endsWith("headingMagnetic") ||
    path.includes("wind.angle")
  ) {
    return "rad";
  }
  if (path.includes("depth.")) return "m";
  if (path.endsWith("pressure")) return "Pa";
  return undefined;
}

export function friendlyPathName(path: string): string {
  const named: Record<string, string> = {
    "tanks.fuel.main.currentLevel": "Main fuel",
    "tanks.fuel.main.capacity": "Main fuel capacity",
    "tanks.fuel.day.currentLevel": "Day fuel",
    "environment.inside.engineRoom.temperature": "Engine room temperature",
    "electrical.batteries.house.temperature": "Battery temperature",
    "electrical.batteries.bowThruster.voltage": "Bow thruster battery",
    "electrical.inverters.main.dc.temperature": "Inverter temperature",
  };
  if (named[path]) return named[path];
  const tail = path.split(".").pop() ?? path;
  const known: Record<string, string> = {
    stateOfCharge: "State of charge",
    speedOverGround: "Speed over ground",
    speedThroughWater: "Speed through water",
    belowTransducer: "Depth",
    belowSurface: "Depth",
    belowKeel: "Depth",
    voltage: "Voltage",
    courseOverGroundTrue: "Course",
    position: "Position",
  };
  if (known[tail]) return known[tail];
  const spaced = tail.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Units the owner may pick when the path's Signal K unit is known. */
export function allowedDisplayUnits(source: QuantityUnit | undefined): QuantityUnit[] {
  if (source === "m/s" || source === "kn") return ["kn", "m/s"];
  if (source === "K" || source === "C") return ["C", "K"];
  if (source === "rad" || source === "deg") return ["deg", "rad"];
  if (source === "m" || source === "ft") return ["m", "ft"];
  if (source === "ratio" || source === "percent") return ["percent", "ratio"];
  if (source === "Pa" || source === "hPa") return ["hPa", "Pa"];
  if (source) return [source];
  return [];
}

export function convertUnit(value: number, from: QuantityUnit | undefined, to: QuantityUnit | undefined): number {
  if (!from || !to || from === to) return value;
  if (from === "m/s" && to === "kn") return value * KNOTS_PER_MPS;
  if (from === "kn" && to === "m/s") return value / KNOTS_PER_MPS;
  if (from === "K" && to === "C") return value - 273.15;
  if (from === "C" && to === "K") return value + 273.15;
  if (from === "rad" && to === "deg") return (value * 180) / Math.PI;
  if (from === "deg" && to === "rad") return (value * Math.PI) / 180;
  if (from === "m" && to === "ft") return value * 3.280839895;
  if (from === "ft" && to === "m") return value / 3.280839895;
  if (from === "ratio" && to === "percent") return value * 100;
  if (from === "percent" && to === "ratio") return value / 100;
  if (from === "Pa" && to === "hPa") return value / 100;
  if (from === "hPa" && to === "Pa") return value * 100;
  return value;
}

export function defaultRange(
  format: GenericFormat,
  displayUnit: QuantityUnit | undefined,
  sourceUnit: QuantityUnit | undefined,
): { min: number; max: number } {
  if (format === "percentage" || displayUnit === "percent" || sourceUnit === "ratio" || sourceUnit === "percent") {
    return { min: 0, max: 100 };
  }
  if (displayUnit === "V" || sourceUnit === "V") return { min: 0, max: 16 };
  if (displayUnit === "kn" || sourceUnit === "m/s" || sourceUnit === "kn") return { min: 0, max: 12 };
  if (displayUnit === "m" || sourceUnit === "m") return { min: 0, max: 30 };
  if (displayUnit === "deg" || sourceUnit === "rad" || sourceUnit === "deg") return { min: 0, max: 360 };
  if (displayUnit === "C" || sourceUnit === "K" || sourceUnit === "C") return { min: 0, max: 40 };
  if (displayUnit === "A" || sourceUnit === "A") return { min: 0, max: 30 };
  return { min: 0, max: 100 };
}

/** 0 at min, 1 at max, stuck at the ends outside the range. */
export function clampFraction(value: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

export function thresholdTone(value: number, warn: number | undefined, alarm: number | undefined, side: ThresholdSide): GenericTone {
  if (side === "low") {
    if (alarm != null && value <= alarm) return "alarm";
    if (warn != null && value <= warn) return "warn";
    return "normal";
  }
  if (alarm != null && value >= alarm) return "alarm";
  if (warn != null && value >= warn) return "warn";
  return "normal";
}

export type GenericPresentation = {
  text: string;
  /** Bar or gauge fill, clamped to 0..1. Null for a plain number. */
  fraction: number | null;
  tone: GenericTone;
};

export function presentGeneric(value: number, view: GenericView): GenericPresentation {
  const converted = convertUnit(value, view.sourceUnit, view.displayUnit);
  const scaled =
    view.format === "percentage" && view.sourceUnit === "ratio" && view.displayUnit !== "percent" ? converted * 100 : converted;
  const text = `${formatMagnitude(scaled, view.format, view.decimals)}${unitSuffix(view)}`;
  const tone = thresholdTone(scaled, view.warn, view.alarm, view.thresholdSide);
  if (view.style === "number" || view.min == null || view.max == null) {
    return { text, fraction: null, tone };
  }
  return { text, fraction: clampFraction(scaled, view.min, view.max), tone };
}

function formatMagnitude(value: number, format: GenericFormat, decimals: 1 | 2 | 3): string {
  if (!Number.isFinite(value)) return "--";
  if (format === "integer") return String(Math.round(value));
  if (format === "percentage") {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }
  return value.toFixed(decimals);
}

function unitSuffix(view: GenericView): string {
  if (view.format === "percentage" || view.displayUnit === "percent") return "%";
  if (view.displayUnit === "deg") return "°";
  if (view.displayUnit === "C") return "°C";
  if (!view.displayUnit || view.displayUnit === "ratio" || view.displayUnit === "rad" || view.displayUnit === "K") return "";
  return ` ${view.displayUnit}`;
}
