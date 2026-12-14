/**
 * Watchkeeper actions: actionable later, display-only now.
 *
 * A review option the advisor projected (for example "starboard 15") is turned into a structured
 * WatchkeeperAction the skipper can accept or cancel on the decision card. Accepting runs the action
 * through a WatchkeeperActionExecutor. The only executor today is DISPLAY_ONLY_EXECUTOR: it sends
 * nothing anywhere and returns a local confirmation telling the skipper to make the change himself on
 * the Axiom. A later autopilot adapter (SAI-38, parked) can implement the same interface behind an
 * explicit confirm, without changing the advisor or the view.
 *
 * Pure: no network, no storage, no timers, no Signal K writes.
 */
import type { AdvisoryOption, SailState } from "./watchkeeper-advisory";

export type TurnDirection = "port" | "starboard";

export type WatchkeeperAction =
  | {
      kind: "alter-course";
      optionId: string;
      direction: TurnDirection;
      /** Whole degrees, always positive. */
      degrees: number;
      /** Present true heading in degrees when heading is valid, else null. */
      fromHeadingDeg: number | null;
      /** fromHeadingDeg turned by degrees, or null when heading is not valid. */
      toHeadingDeg: number | null;
      /** Projected course over ground the advisor evaluated. */
      toCogDeg: number;
    }
  | {
      kind: "reduce-speed";
      optionId: string;
      /** Fraction of present speed, for example 0.5. */
      ratio: number;
      fromSogKn: number | null;
      toSogKn: number;
    }
  | {
      /** Defined for the executor seam. The advisor does not propose sail-plan changes yet, so none are built today. */
      kind: "sail-plan";
      optionId: string;
      to: Partial<SailState>;
      description: string;
    };

export type ActionResult = {
  /** Always false today: nothing is connected to the boat. */
  sent: boolean;
  executor: string;
  message: string;
};

export interface WatchkeeperActionExecutor {
  readonly name: string;
  /** False until a real adapter exists. The view says so on every accepted action. */
  readonly connected: boolean;
  /** Called only after the skipper pressed Accept on this exact action. */
  execute(action: WatchkeeperAction, confirmation: { confirmedBySkipper: true; atMs: number }): ActionResult;
}

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
export const bearing = (deg: number) => String(norm(deg)).padStart(3, "0") + "°";

/**
 * The structured action behind one projected option, or null when there is nothing to do (hold)
 * or the data does not support one (a non-finite projection).
 */
export function actionFromOption(
  option: AdvisoryOption,
  own: { headingRad: number | null; sogMps: number | null; headingValid: boolean },
): WatchkeeperAction | null {
  if (option.kind === "alter-course") {
    const turn = option.courseChangeRad / DEG;
    if (!Number.isFinite(turn) || Math.round(turn) === 0 || !Number.isFinite(option.projectedCogRad)) return null;
    const direction: TurnDirection = option.id.startsWith("port") ? "port" : option.id.startsWith("starboard") ? "starboard" : turn < 0 ? "port" : "starboard";
    const degrees = Math.abs(Math.round(turn));
    const from = own.headingValid && typeof own.headingRad === "number" && Number.isFinite(own.headingRad) ? norm(own.headingRad / DEG) : null;
    return {
      kind: "alter-course",
      optionId: option.id,
      direction,
      degrees,
      fromHeadingDeg: from,
      toHeadingDeg: from == null ? null : norm(from + (direction === "starboard" ? degrees : -degrees)),
      toCogDeg: norm(option.projectedCogRad / DEG),
    };
  }
  if (option.kind === "reduce-speed") {
    if (!Number.isFinite(option.speedRatio) || !Number.isFinite(option.projectedSogMps)) return null;
    const from = typeof own.sogMps === "number" && Number.isFinite(own.sogMps) ? own.sogMps / KN : null;
    return { kind: "reduce-speed", optionId: option.id, ratio: option.speedRatio, fromSogKn: from, toSogKn: option.projectedSogMps / KN };
  }
  return null;
}

/** Short imperative label for the card, e.g. "Change course 15° to starboard". */
export function actionLabel(action: WatchkeeperAction): string {
  if (action.kind === "alter-course") return "Change course " + action.degrees + "° to " + action.direction;
  if (action.kind === "reduce-speed") return "Reduce speed to about " + action.toSogKn.toFixed(1) + " kn";
  return action.description;
}

/** What the change is, with the numbers the skipper needs to make it himself. */
export function actionDetail(action: WatchkeeperAction): string {
  if (action.kind === "alter-course") {
    return (
      action.degrees + "° to " + action.direction +
      (action.toHeadingDeg != null ? ", new heading " + bearing(action.toHeadingDeg) : ", new course over ground " + bearing(action.toCogDeg) + " (heading not available)")
    );
  }
  if (action.kind === "reduce-speed") {
    return "slow to about " + action.toSogKn.toFixed(1) + " kn" + (action.fromSogKn != null ? ` from ${action.fromSogKn.toFixed(1)} kn` : "");
  }
  return action.description;
}

/** The only executor today. Sends nothing; tells the skipper where to make the change. */
export const DISPLAY_ONLY_EXECUTOR: WatchkeeperActionExecutor = {
  name: "display-only",
  connected: false,
  execute(action) {
    const message =
      action.kind === "alter-course"
        ? "Not connected to the autopilot yet. Make the change on the Axiom: " + actionDetail(action) + "."
        : action.kind === "reduce-speed"
          ? "Not connected to the boat. Make the change yourself: " + actionDetail(action) + "."
          : "Not connected to the boat. Make the sail change yourself: " + actionDetail(action) + ".";
    return { sent: false, executor: "display-only", message };
  },
};
