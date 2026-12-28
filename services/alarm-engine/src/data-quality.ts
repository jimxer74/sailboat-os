/**
 * Data quality and subsystem health for GET /api/data-quality.
 *
 * Read only. It classifies the readings the alarm engine already holds with the shared rules in
 * @sailboat/data-quality and groups them by subsystem using what the boat file says is fitted.
 * The report feeds no alarm rule. The wind speed alarms do use boatRules and envelopeFor to decide whether a
 * reading is usable, so a change to those limits changes when these alarms can raise or clear.
 */
import { houseCurrentPath, houseVoltagePath, type BoatConfig } from "@sailboat/boat-config";
import {
  aisSubsystem,
  classify,
  defaultRules,
  fallbackRule,
  matchesPattern,
  rollupSubsystem,
  ruleFor,
  type DataQualityReport,
  type Envelope,
  type Fitted,
  type PathRule,
  type SubsystemDef,
} from "@sailboat/data-quality";
import type { AisTarget } from "./ais-targets.js";
import type { Reading } from "./engine.js";

const FITTED = new Set<Fitted>(["present", "absent", "planned", "unknown"]);

function gear(value: unknown): { fitted: Fitted; text: string | null } {
  if (!value || typeof value !== "object") return { fitted: "unknown", text: null };
  const record = value as Record<string, unknown>;
  const status = typeof record.status === "string" && FITTED.has(record.status as Fitted) ? (record.status as Fitted) : "unknown";
  const name = [record.make, record.model].filter((part) => typeof part === "string" && part).join(" ");
  return { fitted: status, text: name || null };
}

function words(label: string, item: { fitted: Fitted; text: string | null }): string {
  const name = item.text ? label + " (" + item.text + ")" : label;
  if (item.fitted === "unknown") return name + ", not recorded in the boat file";
  if (item.fitted === "planned") return name + ", planned";
  if (item.fitted === "absent") return name + ", not fitted";
  return name;
}

/** The shared rules with this boat's stale limits. */
export function boatRules(config: BoatConfig): PathRule[] {
  return defaultRules(config.alarms.stale);
}

/** Classify one alarm-engine reading. Stream deltas age from receipt and snapshots from observation, as readingTime does. */
export function envelopeFor(config: BoatConfig, rules: readonly PathRule[], path: string, reading: Reading | undefined, now: number): Envelope {
  const rule = ruleFor(path, rules) ?? fallbackRule(path, config.alarms.stale);
  return classify(path, reading ? { value: reading.value, observedAt: reading.observedAt ?? null, receivedAt: reading.receivedAt, source: reading.source ?? null } : undefined, now, {
    rule,
    ageFrom: reading?.origin === "stream" ? "received" : "observed",
  });
}

export function subsystemDefs(config: BoatConfig): SubsystemDef[] {
  const p = config.signalk.paths;
  const eq = config.equipment as unknown as Record<string, unknown>;
  const autopilot = (eq.autopilot ?? {}) as Record<string, unknown>;
  const gps = gear(eq.gps);
  const sensorCore = gear(autopilot.sensorCore);
  const wind = gear(eq.wind);
  const dst = gear(eq.depthSpeedTemperature);
  const pilot = gear(autopilot);
  const currentSensor = gear(autopilot.currentSensor);
  const house = gear(eq.houseBank);
  const houseMonitor = (eq.houseBank as { monitor?: unknown } | undefined)?.monitor;
  const starter = gear(eq.starterBattery);
  const mppts = Array.isArray(eq.mppts) ? (eq.mppts as unknown[]).map(gear) : [];
  const solarFitted: Fitted = mppts.some((m) => m.fitted === "present") ? "present" : mppts.some((m) => m.fitted === "planned") ? "planned" : mppts.length ? "absent" : "unknown";
  const defined = (list: Array<string | null | undefined>) => list.filter((x): x is string => typeof x === "string" && x.length > 0);

  const steeringOptional = ["steering.autopilot.state"];
  const steeringNotFitted: { path: string; fitted: Fitted; note?: string }[] = [];
  if (p.autopilotCurrent) {
    if (currentSensor.fitted === "planned" || currentSensor.fitted === "absent") {
      steeringNotFitted.push({ path: p.autopilotCurrent, fitted: currentSensor.fitted, note: words("Autopilot current sensor", currentSensor) });
    } else steeringOptional.push(p.autopilotCurrent);
  }

  return [
    { id: "position", label: "Position", equipment: words("GPS", gps), fitted: gps.fitted, expected: true, required: [p.position], optional: defined([p.cog, p.sog]),
      note: "The anchor and stale-GPS alarms rely on this, whatever device supplies it." },
    { id: "heading", label: "Heading", equipment: words("Sensor core", sensorCore), fitted: sensorCore.fitted, required: [p.heading], optional: ["navigation.attitude"] },
    { id: "wind", label: "Wind", equipment: words("Wind instrument", wind), fitted: wind.fitted, required: defined([p.awa, p.aws]), optional: defined([p.twaWater, p.tws, p.twaGround, "environment.wind.directionTrue"]) },
    { id: "depth", label: "Depth", equipment: words("Depth transducer", dst), fitted: dst.fitted, required: [p.depth], optional: defined([p.depthBelowSurface]) },
    { id: "stw", label: "Speed through water", equipment: words("Log transducer", dst), fitted: dst.fitted, required: [p.stw] },
    { id: "steering", label: "Steering and autopilot", equipment: words("Autopilot", pilot), fitted: pilot.fitted, required: ["steering.rudderAngle"], optional: steeringOptional, notFitted: steeringNotFitted,
      note: "Read only. Sailboat OS never commands the autopilot." },
    { id: "house", label: "House electrical", equipment: words("House bank", { ...house, text: houseMonitor ? gear({ status: "present", ...(houseMonitor as object) }).text : house.text }), fitted: house.fitted,
      required: defined([p.houseSoc, houseVoltagePath(config), houseCurrentPath(config)]) },
    { id: "starter", label: "Starter battery", equipment: words("Starter battery", starter), fitted: starter.fitted, required: [p.starterVoltage] },
    { id: "solar", label: "Solar", equipment: words(mppts.length + " solar charger" + (mppts.length === 1 ? "" : "s"), { fitted: solarFitted, text: mppts[0]?.text ?? null }), fitted: solarFitted,
      required: ["electrical.solar.*.panelPower"], note: "Charger ids are set when signalk-victron-ble is configured on the boat." },
    { id: "environment", label: "Environment (pressure)", equipment: "Barometer, not recorded in the boat file", fitted: "unknown", required: ["environment.outside.pressure"] },
  ];
}

export type DataQualityInput = {
  readings: Partial<Record<string, Reading>>;
  now: number;
  simulated: boolean;
  signalkConnected: boolean;
  aisSubscribed: boolean;
  aisTargets: readonly AisTarget[];
};

/** Every reading classified, and the subsystems rolled up. */
export function dataQualityReport(config: BoatConfig, input: DataQualityInput): DataQualityReport & { paths: Envelope[] } {
  const rules = boatRules(config);
  const known = Object.keys(input.readings).filter((path) => input.readings[path] != null);
  const cache = new Map<string, Envelope>();
  const envelope = (path: string) => {
    let found = cache.get(path);
    if (!found) {
      found = envelopeFor(config, rules, path, input.readings[path], input.now);
      cache.set(path, found);
    }
    return found;
  };
  const lookup = (pattern: string): Envelope[] => {
    if (!pattern.includes("*")) return input.readings[pattern] ? [envelope(pattern)] : [];
    return known.filter((path) => matchesPattern(pattern, path)).sort().map(envelope);
  };
  const context = { signalkConnected: input.signalkConnected };
  const defs = subsystemDefs(config);
  const subsystems = defs.map((def) => rollupSubsystem(def, lookup, context));
  const eq = config.equipment as unknown as Record<string, unknown>;
  const ais = gear(eq.ais);
  const ages = input.aisTargets.map((target) => input.now - target.updatedAt);
  subsystems.splice(5, 0, aisSubsystem({
    fitted: ais.fitted,
    equipment: words("AIS receiver", ais),
    signalkConnected: input.signalkConnected,
    subscribed: input.aisSubscribed,
    targetAgesMs: ages,
    staleAfterMs: config.alarms.ais.staleAfterS * 1000,
  }));
  return {
    generatedAt: input.now,
    simulated: input.simulated,
    signalkConnected: input.signalkConnected,
    subsystems,
    // Notifications and server provider counters are bookkeeping, not sensor data.
    paths: known.filter((path) => !/^(notifications|providers)\./.test(path)).sort().map(envelope),
  };
}
