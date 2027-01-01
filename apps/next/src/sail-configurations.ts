/**
 * Two sets of sails and the one change between them, copied from v0.1's made up catalogue (apps/web, MVP-004A). A test
 * compares them with it. They are no measurements of any yacht, no reefing limits and no advice on what to set.
 *
 * The catalogue has no change back to full sail, so a yacht that has reefed stays reefed.
 */
import { exactly } from "./format.js";

type Bounds = readonly [least: number, most: number];
type Envelope = { windKn: Bounds; angleDeg: Bounds };
export type Equipment = "main" | "genoa";
export type ConfigurationId = "B" | "D" | "light";
type Configuration = {
  arrangement: string; equipment: readonly Equipment[]; envelope: Envelope; modelRevision: string; evidence: "synthetic";
  polar: { winds: readonly number[]; rows: readonly { angle: number; speeds: readonly number[] }[] };
};
export const CONFIGURATIONS: Readonly<Record<ConfigurationId, Configuration>> = {
  B: {
    arrangement: "Full main and genoa", equipment: ["main", "genoa"], envelope: { windKn: [4, 18], angleDeg: [45, 180] }, modelRevision: "bench-B1", evidence: "synthetic",
    polar: { winds: [6, 8, 12, 18], rows: [{ angle: 45, speeds: [3, 3.5, 5, 5] }, { angle: 120, speeds: [4, 4, 6, 6] }, { angle: 170, speeds: [3, 4, 5, 5] }, { angle: 180, speeds: [3, 3.5, 4, 4] }] },
  },
  D: {
    arrangement: "First reef and reduced genoa", equipment: ["main", "genoa"], envelope: { windKn: [6, 24], angleDeg: [45, 180] }, modelRevision: "bench-D1", evidence: "synthetic",
    polar: { winds: [6, 12, 24], rows: [{ angle: 45, speeds: [0, 3, 5] }, { angle: 120, speeds: [0, 4, 6] }, { angle: 180, speeds: [0, 3, 5] }] },
  },
  // B has no speeds under 6 kn of wind. These are v0.1's invented bench speeds (apps/web, voyage-polar.ts), which name no
  // sails. That they are those of full sail is an assumption of the scenario.
  light: {
    arrangement: "Full main and genoa", equipment: ["main", "genoa"], envelope: { windKn: [4, 25], angleDeg: [45, 180] }, modelRevision: "bench-polar", evidence: "synthetic",
    polar: { winds: [4, 8, 12, 16, 20, 25], rows: [
      { angle: 45, speeds: [1.5, 3.2, 4.5, 5.2, 5.3, 5] }, { angle: 60, speeds: [2, 4, 5.2, 5.9, 6, 5.7] }, { angle: 90, speeds: [2.5, 4.6, 5.8, 6.4, 6.6, 6.3] },
      { angle: 120, speeds: [2.3, 4.4, 5.7, 6.3, 6.5, 6.2] }, { angle: 150, speeds: [1.8, 3.6, 5, 5.8, 6.2, 6.1] }, { angle: 180, speeds: [1.2, 2.8, 4.1, 5, 5.6, 5.8] },
    ] },
  },
};
export type Transition = { from: ConfigurationId; to: ConfigurationId; minutes: number; equipment: readonly Equipment[]; envelope: Envelope };
export const TRANSITIONS: readonly Transition[] = [{ from: "B", to: "D", minutes: 9, equipment: ["main", "genoa"], envelope: { windKn: [6, 24], angleDeg: [45, 180] } }];

/** `to` is set just in time for wind that the first sails have no speeds for, and not at all without such wind. */
export type Strategy = { id: "reef-on-way" | "reefed" | "sail" | "assisted"; from: ConfigurationId; to: ConfigurationId | null; assist?: Assist };
/**
 * The engine runs beside the sails while these alone would give less than `belowKn` through the water, and together they
 * give `kn`. That is one assumed speed. Nothing is added to the speed under sail, because nobody knows what the two give.
 */
export type Assist = { belowKn: number; kn: number };
export type SailInput = { equipment: readonly Equipment[]; strategies: readonly Strategy[] };
export const REEFING: SailInput = { equipment: ["main", "genoa"], strategies: [{ id: "reef-on-way", from: "B", to: "D" }, { id: "reefed", from: "D", to: null }] };

/** The crew's own words for when they start it, and a guess for the speed. Neither is a measurement. */
export const ASSIST: Assist = { belowKn: 2.5, kn: 3.8 };
export const HELPED: SailInput = { equipment: ["main", "genoa"], strategies: [{ id: "sail", from: "light", to: null }, { id: "assisted", from: "light", to: null, assist: ASSIST }] };

/** What is set in one stretch. While it is changed, `to` is what it will be. */
export type SailsSet = { set: ConfigurationId; to: ConfigurationId | null };
export const isReefed = (sails: SailsSet | null | undefined): boolean => sails?.set === "D";
export const arrangement = (id: ConfigurationId): string => CONFIGURATIONS[id].arrangement;
export const within = ({ windKn, angleDeg }: Envelope, wind: number | null, angle: number | null): boolean =>
  wind !== null && angle !== null && wind >= windKn[0] && wind <= windKn[1] && angle >= angleDeg[0] && angle <= angleDeg[1];

/** What one worked out passage does with its sails. */
export type SailStory = {
  first: ConfigurationId; changes: { at: number; until: number; to: ConfigurationId }[];
  /** With the engine running beside the sails. That time is under sail as well, so the two are not parts of a whole. */
  engine: { from: number; until: number }[];
  sailsUpMs: number;
};
export function storyOf(steps: readonly { from: number; until: number; sails?: SailsSet; propulsion?: string }[]): SailStory | null {
  const first = steps[0]?.sails;
  if (!first) return null;
  const changes: SailStory["changes"] = [];
  const engine: SailStory["engine"] = [];
  for (const { from, until, sails, propulsion } of steps) {
    if (propulsion === "assisted") {
      const last = engine.at(-1);
      if (last?.until === from) last.until = until;
      else engine.push({ from, until });
    }
    if (!sails?.to) continue;
    const last = changes.at(-1);
    // A change goes on through a change of the weather.
    if (last && last.until === from && last.to === sails.to) last.until = until;
    else changes.push({ at: from, until, to: sails.to });
  }
  return { first: first.set, changes, engine, sailsUpMs: steps.reduce((sum, { from, until, propulsion }) => sum + (propulsion === "motor" ? 0 : until - from), 0) };
}
export const engineMs = ({ engine }: SailStory): number => engine.reduce((sum, { from, until }) => sum + until - from, 0);
/** One line for a card. */
export const writeSails = (story: SailStory, when: (time: number) => string): string => {
  const { first, changes } = story;
  return [arrangement(first), ...changes.map(({ at, to }) => `${arrangement(to).toLowerCase()} from ${when(at).split(" ").at(-1)}`)].join(", then ") + (changes.length ? "" : " all the way") + (story.engine.length ? `, with the engine for ${exactly(engineMs(story))}` : "");
};
/** Beside the time of leaving, where two options can leave together. */
export const sailWord = ({ first, changes, engine }: SailStory): string => (engine.length ? "with engine" : changes.length ? "reefs later" : first === "D" ? "reefed" : "full sail");
