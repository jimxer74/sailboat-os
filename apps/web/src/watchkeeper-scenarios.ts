/**
 * Watchkeeper bench scenarios.
 *
 * Four self-contained, deterministic, simulated encounters for exercising the observer and
 * the advisor on the bench, with a pure replay runner. Every frame is computed by replaying
 * steps 0..n from scratch, so stepping forward, stepping back, resetting, and changing the
 * skipper-confirmed context or the sail state at any step are all deterministic.
 *
 * Bench only. Every scenario is "simulated". Nothing here reads a sensor, the alarm engine or
 * the network, and nothing here sends anything to the boat.
 */
import { GPS_STALE_MS } from "@sailboat/data-quality";
import { DEFAULT_AIS_LIMITS } from "./ais";
import {
  advise,
  createAdvisor,
  type AdvisoryConstraints,
  type AdvisoryOutput,
  type AdvisoryState,
  type SailState,
} from "./watchkeeper-advisory";
import type { EvidenceInstant, Origin } from "./watchkeeper-evidence";
import { createObserver, expire, observe, type Observation, type ObserverState } from "./watchkeeper-observer";

export type ScenarioStep = { kind: "instant"; instant: EvidenceInstant } | { kind: "expire"; nowMs: number };

export type WatchkeeperScenario = {
  id: string;
  title: string;
  summary: string;
  origin: Extract<Origin, "simulated">;
  steps: ScenarioStep[];
};

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const R = 6_371_000;
const BASE = { latitude: 38.9, longitude: 20.5 };
/** 13 December 2026, 12:00 UTC. Fixed so every run produces the same timestamps. */
export const SCENARIO_EPOCH_MS = Date.UTC(2026, 11, 13, 12, 0, 0);
const STEP_S = 30;

export const CROSSER_ID = "vessels.urn:mrn:imo:mmsi:239000101";
export const SECOND_ID = "vessels.urn:mrn:imo:mmsi:239000202";

function at(northM: number, eastM: number) {
  return {
    latitude: BASE.latitude + northM / R / DEG,
    longitude: BASE.longitude + eastM / (R * Math.cos(BASE.latitude * DEG)) / DEG,
  };
}

type Shape = {
  /** Wind rises 17 to 23.5 kn and backs 16 degrees between 210 s and 360 s. */
  windChange?: boolean;
  /** A second vessel, southbound 1500 m to starboard, is tracked from the start. */
  second?: boolean;
  /** The crosser turns away to the east after this time. */
  turnAwayAt?: number;
  /** Own fix stops updating after this time. */
  fixStopsAt?: number;
  /** Heading is lost from this time. */
  headingLostAt?: number;
};

/**
 * Own ship north at 6 kn, heading 000, wind 17 kn from the port quarter. A crosser on the starboard
 * bow heading 330 at 8 kn turns west at 120 s, giving a CPA of 0.35 NM about 17 minutes out at 180 s.
 */
function instantAt(t: number, shape: Shape): EvidenceInstant {
  const nowMs = SCENARIO_EPOCH_MS + t * 1000;
  const fixT = shape.fixStopsAt != null && t > shape.fixStopsAt ? shape.fixStopsAt : t;
  const turnNorth = 6 * KN * 120 + 3852;
  const turnEast = 4056;
  let north: number;
  let east: number;
  let cog: number;
  if (t <= 120) {
    north = turnNorth - 8 * KN * Math.cos(330 * DEG) * (120 - t);
    east = turnEast - 8 * KN * Math.sin(330 * DEG) * (120 - t);
    cog = 330 * DEG;
  } else if (shape.turnAwayAt == null || t <= shape.turnAwayAt) {
    north = turnNorth;
    east = turnEast - 8 * KN * (t - 120);
    cog = 270 * DEG;
  } else {
    north = turnNorth;
    east = turnEast - 8 * KN * (shape.turnAwayAt - 120) + 8 * KN * (t - shape.turnAwayAt);
    cog = 90 * DEG;
  }
  const f = shape.windChange ? Math.min(1, Math.max(0, (t - 210) / 150)) : 0;
  const contacts: EvidenceInstant["contacts"] = [
    { id: CROSSER_ID, name: "Crosser", mmsi: "239000101", ...at(north, east), cogRad: cog, sogMps: 8 * KN, observedAtMs: nowMs },
  ];
  if (shape.second) {
    contacts.push({ id: SECOND_ID, name: "Second", mmsi: "239000202", ...at(4000 - 6 * KN * t, 1500), cogRad: 180 * DEG, sogMps: 6 * KN, observedAtMs: nowMs });
  }
  const headingLost = shape.headingLostAt != null && t >= shape.headingLostAt;
  return {
    nowMs,
    aisLimits: { ...DEFAULT_AIS_LIMITS },
    ownFixMaxAgeMs: GPS_STALE_MS,
    own: {
      ...at(6 * KN * fixT, 0),
      cogRad: 0,
      sogMps: 6 * KN,
      headingRad: headingLost ? null : 0,
      observedAtMs: SCENARIO_EPOCH_MS + fixT * 1000,
    },
    wind: { speedTrueMps: (17 + 6.5 * f) * KN, angleTrueWaterRad: (-125 - 16 * f) * DEG, observedAtMs: nowMs },
    contacts,
  };
}

function steps(shape: Shape, untilS: number): ScenarioStep[] {
  const out: ScenarioStep[] = [];
  for (let t = 0; t <= untilS; t += STEP_S) out.push({ kind: "instant", instant: instantAt(t, shape) });
  return out;
}

const expireAt = (t: number): ScenarioStep => ({ kind: "expire", nowMs: SCENARIO_EPOCH_MS + t * 1000 });

export const WATCHKEEPER_SCENARIOS: readonly WatchkeeperScenario[] = [
  {
    id: "worked-example",
    title: "Crossing + backing wind (gybe withdrawal)",
    summary:
      "A crosser on the starboard bow closes to 0.35 NM while the wind rises from 17 to 23.5 kn and backs 16°. Starboard 30° is listed first, then withdrawn as it would put the wind near a gybe, and starboard 15° replaces it.",
    origin: "simulated",
    steps: steps({ windChange: true }, 420),
  },
  {
    id: "second-contact",
    title: "Crossing + second-contact conflict",
    summary:
      "The same crosser, plus a southbound vessel “Second” 1500 m to starboard. Starboard 30° opens the distance to the crosser but conflicts with Second; starboard 15° and half speed show no conflict until Second has passed.",
    origin: "simulated",
    steps: steps({ second: true }, 360),
  },
  {
    id: "target-clears",
    title: "Crossing target turns away (withdrawal)",
    summary: "The crosser opens a traffic advisory, then turns away to the east. The advisory is withdrawn and the history says why.",
    origin: "simulated",
    steps: steps({ turnAwayAt: 270 }, 420),
  },
  {
    id: "sensor-loss",
    title: "Heading loss + stale fix + feed stop",
    summary:
      "The crosser opens an advisory. Heading is lost (options withheld), then the own fix stops (advisory withdrawn as stale), then the whole feed stops and the contact goes stale and drops. Coverage shows as degraded throughout.",
    origin: "simulated",
    steps: [...steps({ headingLostAt: 270, fixStopsAt: 330 }, 390), expireAt(420), expireAt(600), expireAt(1000)],
  },
];

export function scenarioById(id: string): WatchkeeperScenario | undefined {
  return WATCHKEEPER_SCENARIOS.find((scenario) => scenario.id === id);
}

export type ScenarioOptions = { constraints?: AdvisoryConstraints; sailState?: Partial<SailState> | null };

export type ScenarioFrame = {
  stepIndex: number;
  kind: ScenarioStep["kind"];
  nowMs: number;
  /** Seconds since the first step. */
  elapsedS: number;
  instant: EvidenceInstant;
  observation: Observation;
  output: AdvisoryOutput;
  observer: ObserverState;
  advisor: AdvisoryState;
};

export function scenarioStepNowMs(step: ScenarioStep): number {
  return step.kind === "instant" ? step.instant.nowMs : step.nowMs;
}

export function scenarioTotalS(scenario: WatchkeeperScenario): number {
  const first = scenarioStepNowMs(scenario.steps[0]);
  return (scenarioStepNowMs(scenario.steps[scenario.steps.length - 1]) - first) / 1000;
}

/**
 * Replay steps 0..upTo (default: all) from scratch through the observer and the advisor and
 * return a frame per step. The same scenario and options always give the same frames.
 */
export function replayScenario(scenario: WatchkeeperScenario, options: ScenarioOptions = {}, upTo = scenario.steps.length - 1): ScenarioFrame[] {
  const last = Math.max(0, Math.min(scenario.steps.length - 1, Math.floor(upTo)));
  let observer = createObserver({ origin: scenario.origin, id: scenario.id });
  let advisor = createAdvisor({ origin: scenario.origin, id: scenario.id });
  const first = scenarioStepNowMs(scenario.steps[0]);
  const frames: ScenarioFrame[] = [];
  for (let i = 0; i <= last; i += 1) {
    const step = scenario.steps[i];
    const observed = step.kind === "instant" ? observe(observer, step.instant) : expire(observer, step.nowMs);
    observer = observed.state;
    const instant = observer.lastInstant as EvidenceInstant;
    const advised = advise(advisor, observed.observation, instant, { constraints: options.constraints, sailState: options.sailState });
    advisor = advised.state;
    frames.push({
      stepIndex: i,
      kind: step.kind,
      nowMs: observed.observation.nowMs,
      elapsedS: (observed.observation.nowMs - first) / 1000,
      instant,
      observation: observed.observation,
      output: advised.output,
      observer,
      advisor,
    });
  }
  return frames;
}

/** The frame at one step, computed by replaying from the start. The step index is clamped. */
export function stepScenario(scenario: WatchkeeperScenario, stepIndex: number, options: ScenarioOptions = {}): ScenarioFrame {
  const frames = replayScenario(scenario, options, stepIndex);
  return frames[frames.length - 1];
}
