import { z } from "zod";

/**
 * A boat file describes equipment and alarm thresholds.
 * It must not name any system Sailboat OS is allowed to command.
 * The core stays boat-agnostic; only this file changes between boats.
 */
export const presenceSchema = z.enum(["present", "absent", "unknown", "planned"]);

const notes = z.string().min(1).optional();

/** One physical battery whose current is its own Signal K path, not a share of the shunt. */
const houseBatteryModuleSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  label: z.string().min(1).optional(),
  current: z.string().min(1),
});

const trackedGearSchema = z.object({
  status: presenceSchema,
  make: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  notes,
});

/** Whether a fact was checked on the boat or only reported by the owner. */
const confirmationSchema = z.enum(["confirmed", "owner-reported-unconfirmed"]);

const autopilotSchema = trackedGearSchema.extend({
  /** Course computer, for example the ACU-200 of an EV-200 system. */
  courseComputer: trackedGearSchema.optional(),
  /** Heading and attitude sensor core, for example the EV-1. */
  sensorCore: trackedGearSchema.optional(),
  /** Rudder reference transducer. Rudder angle is expected on the bus when present. */
  rudderReference: trackedGearSchema.optional(),
  drive: z
    .object({
      status: presenceSchema,
      make: z.string().min(1).optional(),
      kind: z.enum(["linear", "hydraulic", "rotary", "unknown"]),
      /** The maker's drive type name, for example "Type 1". */
      type: z.string().min(1).optional(),
      confirmation: confirmationSchema,
      notes,
    })
    .optional(),
  /** What the pilot is operated from. This system never commands it. */
  controlHead: z.enum(["axiom-mfd", "p70s", "other", "unknown"]).optional(),
  /** Rating of the supply circuit in amperes. */
  circuitA: z.number().positive().optional(),
  /** A current sensor on the pilot's supply feed. Planned until fitted. */
  currentSensor: trackedGearSchema.optional(),
  /** A second, separate autopilot. */
  secondary: trackedGearSchema.extend({ circuitA: z.number().positive().optional() }).optional(),
});

const rigSchema = z.object({
  mainsail: z.object({ status: presenceSchema, reefs: z.number().int().nonnegative().optional(), notes }),
  genoa: z.object({ status: presenceSchema, notes }),
  staysail: z.object({ status: presenceSchema, notes }),
  drifter: z.object({ status: presenceSchema, notes }),
  mainsheetTraveller: z.object({ status: presenceSchema, notes }),
  /** Whether headsails can be poled out. */
  headsailPoleOut: z.object({ status: presenceSchema, notes }),
});

export const boatConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    boat: z.object({
      id: z
        .string()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .describe("Stable id used in logs and notification topics."),
      name: z.string().min(1),
      builder: z.string().min(1),
      model: z.string().min(1),
      year: z.number().int().gte(1900).lte(2100),
      homeWaters: z.string().min(1).optional(),
      notes,
    }),
    safety: z.object({
      role: z.literal("observe-and-advise"),
      commandedSystems: z.array(z.string()).max(0, {
        message:
          "Sailboat OS only observes and advises. commandedSystems must stay empty.",
      }),
    }),
    equipment: z.object({
      houseBank: z.discriminatedUnion("status", [
        z.object({
          status: z.literal("present"),
          id: z.string().min(1),
          chemistry: z.enum(["LiFePO4", "AGM", "lead-acid", "gel"]),
          capacityAh: z.number().positive(),
          monitor: z
            .object({
              make: z.string().min(1),
              model: z.string().min(1),
            })
            .optional(),
          /** Individual batteries in the bank. Their current paths are never derived from the shunt. */
          batteries: z.array(houseBatteryModuleSchema).max(8).default([]),
          notes,
        }),
        z.object({ status: z.literal("absent"), notes }),
        z.object({ status: z.literal("unknown"), notes }),
      ]),
      starterBattery: z.object({
        status: presenceSchema,
        id: z.string().min(1).optional(),
        chemistry: z.enum(["AGM", "lead-acid", "gel", "LiFePO4", "unknown"]).optional(),
        model: z.string().min(1).optional(),
        make: z.string().min(1).optional(),
        notes,
      }),
      thrusterBattery: z.object({
        status: presenceSchema,
        id: z.string().min(1).optional(),
        chemistry: z.enum(["AGM", "lead-acid", "gel", "LiFePO4", "unknown"]).optional(),
        capacityAh: z.number().positive().optional(),
        notes,
      }),
      mppts: z.array(
        z.object({
          status: presenceSchema,
          make: z.string().min(1).optional(),
          model: z.string().min(1).optional(),
          notes,
        }),
      ),
      inverter: trackedGearSchema.extend({
        continuousW: z.number().positive().optional(),
      }),
      alternator: z.object({
        status: presenceSchema,
        ratingA: z.number().positive().optional(),
        notes,
      }),
      fuel: z.object({
        status: presenceSchema,
        kind: z.enum(["diesel", "gasoline", "none"]).optional(),
        capacityL: z.number().positive().optional(),
        approximate: z.boolean().optional(),
        preFilter: trackedGearSchema.optional(),
        notes,
      }),
      depthSpeedTemperature: trackedGearSchema,
      display: trackedGearSchema,
      gps: trackedGearSchema,
      ais: trackedGearSchema,
      radar: trackedGearSchema.extend({
        connection: z.enum(["wifi", "seatalk-ng", "ethernet", "unknown"]).optional(),
      }),
      wind: trackedGearSchema,
      autopilot: autopilotSchema,
      vhf: trackedGearSchema.optional(),
      /** Sails and rig fittings. Used to ground sail advice in what the boat has. */
      rig: rigSchema.optional(),
      solarPanels: z
        .array(z.object({ status: presenceSchema, watts: z.number().positive(), notes }))
        .optional(),
      windGenerator: trackedGearSchema.optional(),
      dcDcCharger: trackedGearSchema
        .extend({ ratedA: z.number().positive().optional(), setA: z.number().positive().optional() })
        .optional(),
      engine: trackedGearSchema.optional(),
      batteryIsolator: trackedGearSchema.optional(),
      watermaker: trackedGearSchema.optional(),
      bowThruster: trackedGearSchema.optional(),
      lifejackets: z
        .object({
          status: presenceSchema,
          count: z.number().int().positive().optional(),
          /** Fitted with AIS personal locator beacons. */
          aisMob: z.boolean().optional(),
          notes,
        })
        .optional(),
      bilge: z.object({
        manualPump: trackedGearSchema.extend({
          operation: z.enum(["manual", "electric", "unknown"]).optional(),
        }),
        floatSwitch: z.object({
          status: presenceSchema,
          operation: z.enum(["automatic-contact", "unknown"]).optional(),
          notes,
        }),
        notes,
      }),
      uplink: trackedGearSchema,
      groundTackle: z.object({
        status: presenceSchema,
        chainM: z.number().nonnegative().optional(),
        ropeM: z.number().nonnegative().optional(),
        notes,
      }),
      cameras: z.array(
        z.object({
          id: z.string().min(1),
          status: presenceSchema,
          location: z.string().min(1).optional(),
          power: z.enum(["poe", "12v", "unknown"]).optional(),
          protocols: z.array(z.enum(["rtsp", "onvif"])).optional(),
          notes,
        }),
      ),
    }),
    units: z
      .object({
        speed: z.enum(["kn", "m/s"]).default("kn"),
        depth: z.enum(["m", "ft"]).default("m"),
        angle: z.enum(["deg"]).default("deg"),
      })
      .default({ speed: "kn", depth: "m", angle: "deg" }),
    display: z
      .object({
        depthReference: z.enum(["belowTransducer", "belowSurface"]).default("belowTransducer"),
      })
      .default({ depthReference: "belowTransducer" }),
    charts: z
      .object({
        directory: z.string().min(1).default("data/charts"),
      })
      .default({ directory: "data/charts" }),
    signalk: z.object({
      paths: z.object({
        position: z.string().min(1),
        depth: z.string().min(1),
        depthBelowSurface: z.string().min(1).default("environment.depth.belowSurface"),
        houseSoc: z.string().min(1),
        starterVoltage: z.string().min(1),
        bilgeFloat: z.string().min(1),
        sog: z.string().min(1).default("navigation.speedOverGround"),
        stw: z.string().min(1).default("navigation.speedThroughWater"),
        cog: z.string().min(1).default("navigation.courseOverGroundTrue"),
        heading: z.string().min(1).default("navigation.headingTrue"),
        awa: z.string().min(1).default("environment.wind.angleApparent"),
        aws: z.string().min(1).default("environment.wind.speedApparent"),
        twaWater: z.string().min(1).default("environment.wind.angleTrueWater"),
        twaGround: z.string().min(1).default("environment.wind.angleTrueGround"),
        tws: z.string().min(1).default("environment.wind.speedTrue"),
        /**
         * Autopilot supply current in amperes. No default: the autopilot-overload alarm is
         * disabled unless this path is set.
         */
        autopilotCurrent: z.string().min(1).optional(),
      }),
    }),
    alarms: z.object({
      anchorDrag: z.object({
        enabled: z.boolean(),
        swingToleranceM: z.number().nonnegative(),
      }),
      stale: z.object({
        enabled: z.boolean(),
        gpsMaxAgeS: z.number().positive(),
        streamMaxAgeS: z.number().positive(),
      }),
      dataLost: z
        .object({
          enabled: z.boolean().default(true),
          afterS: z.number().positive().default(30),
        })
        .default({ enabled: true, afterS: 30 }),
      houseBattery: z.object({
        enabled: z.boolean(),
        warnBelow: z.number().gt(0).lt(1),
        alarmBelow: z.number().gt(0).lt(1),
      }),
      starterBattery: z.object({
        enabled: z.boolean(),
        warnBelowV: z.number().positive(),
        alarmBelowV: z.number().positive(),
      }),
      bilge: z.object({
        enabled: z.boolean(),
      }),
      ais: z
        .object({
          cpaWarnNm: z.number().positive().default(1),
          cpaAlarmNm: z.number().positive().default(0.5),
          tcpaWarnS: z.number().positive().default(20 * 60),
          tcpaAlarmS: z.number().positive().default(10 * 60),
          staleAfterS: z.number().positive().default(3 * 60),
          dropAfterS: z.number().positive().default(10 * 60),
        })
        .default({}),
    }),
    notifiers: z.object({
      local: z.object({
        enabled: z.boolean(),
      }),
      ntfy: z.object({
        enabled: z.boolean(),
        url: z.string().url().optional(),
        queueWhenOffline: z.boolean(),
      }),
    }),
  })
  .superRefine((config, ctx) => {
    const house = config.alarms.houseBattery;
    if (house.alarmBelow >= house.warnBelow) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["alarms", "houseBattery", "alarmBelow"],
        message: "alarmBelow must be lower than warnBelow.",
      });
    }
    const ais = config.alarms.ais;
    if (ais.cpaAlarmNm >= ais.cpaWarnNm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["alarms", "ais", "cpaAlarmNm"],
        message: "cpaAlarmNm must be lower than cpaWarnNm.",
      });
    }
    if (ais.tcpaAlarmS >= ais.tcpaWarnS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["alarms", "ais", "tcpaAlarmS"],
        message: "tcpaAlarmS must be lower than tcpaWarnS.",
      });
    }
    const starter = config.alarms.starterBattery;
    if (starter.alarmBelowV >= starter.warnBelowV) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["alarms", "starterBattery", "alarmBelowV"],
        message: "alarmBelowV must be lower than warnBelowV.",
      });
    }
  });

export type BoatConfig = z.infer<typeof boatConfigSchema>;

export function maxRodeM(config: BoatConfig): number | null {
  const tackle = config.equipment.groundTackle;
  if (tackle.chainM == null && tackle.ropeM == null) return null;
  return (tackle.chainM ?? 0) + (tackle.ropeM ?? 0);
}

/** Signal K voltage for the house bank only. The starter bank is never used. */
export function houseVoltagePath(config: BoatConfig): string | null {
  const bank = config.equipment.houseBank;
  if (bank.status !== "present") return null;
  return `electrical.batteries.${bank.id}.voltage`;
}

/**
 * Signal K current for the whole house bank, in amperes.
 * For batteries, positive is charging and negative is discharging.
 */
export function houseCurrentPath(config: BoatConfig): string | null {
  const bank = config.equipment.houseBank;
  if (bank.status !== "present") return null;
  return `electrical.batteries.${bank.id}.current`;
}

export type HouseBatteryCurrent = { id: string; label: string; path: string };

/** Configured per-battery current paths. An empty list means none were recorded. */
export function houseBatteryCurrents(config: BoatConfig): HouseBatteryCurrent[] {
  const bank = config.equipment.houseBank;
  if (bank.status !== "present") return [];
  return bank.batteries.map((battery) => ({
    id: battery.id,
    label: battery.label ?? battery.id,
    path: battery.current,
  }));
}
