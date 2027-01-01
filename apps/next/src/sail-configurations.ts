/**
 * Two sets of sails and the one change between them, copied from v0.1's made up catalogue (apps/web, MVP-004A). A test
 * compares them with it. They are no measurements of any yacht, no reefing limits and no advice on what to set.
 *
 * The catalogue has no change back to full sail, so a yacht that has reefed stays reefed.
 */
type Bounds = readonly [least: number, most: number];
type Envelope = { windKn: Bounds; angleDeg: Bounds };
export type Equipment = "main" | "genoa";
export type ConfigurationId = "B" | "D";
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
};
export type Transition = { from: ConfigurationId; to: ConfigurationId; minutes: number; equipment: readonly Equipment[]; envelope: Envelope };
export const TRANSITIONS: readonly Transition[] = [{ from: "B", to: "D", minutes: 9, equipment: ["main", "genoa"], envelope: { windKn: [6, 24], angleDeg: [45, 180] } }];

/** `to` is set just in time for wind that the first sails have no speeds for, and not at all without such wind. */
export type Strategy = { id: "reef-on-way" | "reefed"; from: ConfigurationId; to: ConfigurationId | null };
export type SailInput = { equipment: readonly Equipment[]; strategies: readonly Strategy[] };
export const REEFING: SailInput = { equipment: ["main", "genoa"], strategies: [{ id: "reef-on-way", from: "B", to: "D" }, { id: "reefed", from: "D", to: null }] };

/** What is set in one stretch. While it is changed, `to` is what it will be. */
export type SailsSet = { set: ConfigurationId; to: ConfigurationId | null };
export const isReefed = (sails: SailsSet | null | undefined): boolean => sails?.set === "D";
export const arrangement = (id: ConfigurationId): string => CONFIGURATIONS[id].arrangement;
export const within = ({ windKn, angleDeg }: Envelope, wind: number | null, angle: number | null): boolean =>
  wind !== null && angle !== null && wind >= windKn[0] && wind <= windKn[1] && angle >= angleDeg[0] && angle <= angleDeg[1];

/** What one worked out passage does with its sails. */
export type SailStory = { first: ConfigurationId; changes: { at: number; until: number; to: ConfigurationId }[] };
export function storyOf(steps: readonly { from: number; until: number; sails?: SailsSet }[]): SailStory | null {
  const first = steps[0]?.sails;
  if (!first) return null;
  const changes: SailStory["changes"] = [];
  for (const { from, until, sails } of steps) {
    if (!sails?.to) continue;
    const last = changes.at(-1);
    // A change goes on through a change of the weather.
    if (last && last.until === from && last.to === sails.to) last.until = until;
    else changes.push({ at: from, until, to: sails.to });
  }
  return { first: first.set, changes };
}
/** One line for a card. */
export const writeSails = ({ first, changes }: SailStory, when: (time: number) => string): string =>
  [arrangement(first), ...changes.map(({ at, to }) => `${arrangement(to).toLowerCase()} from ${when(at).split(" ").at(-1)}`)].join(", then ") + (changes.length ? "" : " all the way");
/** Beside the time of leaving, where two options can leave together. */
export const sailWord = ({ first, changes }: SailStory): string => (changes.length ? "reefs later" : first === "D" ? "reefed" : "full sail");
