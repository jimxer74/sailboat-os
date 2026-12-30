import type { Run } from "./run.js";
import type { PhysicalContext } from "./scenario.js";

/**
 * How the app and its simulation controls talk. They are two pages in one browser.
 *
 * The app owns the run. The controls send commands, and show the state the app sends back after each one.
 */
export type CardStyle = "map" | "simple";
export type Command =
  /** Asks for the state, when the controls open. */
  | { kind: "hello" }
  | { kind: "step" }
  | { kind: "play" }
  | { kind: "pause" }
  | { kind: "reset" }
  | { kind: "replay" }
  | { kind: "scenario"; index: number }
  | { kind: "intention"; value: string }
  /** What the simulated yacht does. It opens no page, and no page reports it. */
  | { kind: "context"; value: PhysicalContext }
  | { kind: "style"; value: CardStyle }
  | { kind: "import"; text: string };
export type State = {
  labels: string[];
  current: number;
  run: Run;
  playing: boolean;
  cardStyle: CardStyle;
  /** The result of the last import. */
  notice: { title: string; lines: string[] } | null;
};
/** Null when the app closes. */
export type Report = { state: State | null };

export type Link<Sent, Received> = { send: (message: Sent) => void; listen: (hear: (message: Received) => void) => void };

/** Each app tab has its own channel, so two of them do not follow each other's controls. It never leaves the browser. */
export function linkOver<Sent, Received>(name: string, side: "app" | "controls"): Link<Sent, Received> {
  const channel = new BroadcastChannel(name);
  return {
    send: (message) => channel.postMessage({ side, message }),
    listen: (hear) => channel.addEventListener("message", ({ data }) => data.side !== side && hear(data.message)),
  };
}
