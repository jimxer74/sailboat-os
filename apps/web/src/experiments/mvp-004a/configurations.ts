import type { PolarTable } from "../../voyage-polar";

export type Equipment = "main" | "drifter" | "genoa" | "staysail" | "pole";
export type Bounds = readonly [minimum: number, maximum: number];
export type Envelope = { windKn: Bounds; angleDeg: Bounds };
export type ConfigurationId = "A" | "B" | "C" | "D" | "E";
type SailState = { sail: Exclude<Equipment, "pole">; deployment: "set" | "poled" | "down";
  reefs?: 0 | 1 | 2; furling?: "full" | "reduced" };
type Configuration = {
  id: ConfigurationId;
  sails: readonly SailState[];
  arrangement: string;
  equipment: readonly Equipment[];
  clearForedeck: boolean;
  envelope: Envelope;
  polar: PolarTable;
  modelRevision: string;
  evidence: "synthetic";
};

export const configurations: readonly Configuration[] = [
  {
    id: "A", sails: [{ sail: "main", deployment: "set", reefs: 0 }, { sail: "drifter", deployment: "set" }],
    arrangement: "Full main and drifter", equipment: ["main", "drifter"], clearForedeck: true,
    envelope: { windKn: [4, 14], angleDeg: [60, 180] }, modelRevision: "bench-A1", evidence: "synthetic",
    polar: { winds: [6, 8, 12, 14], rows: [
      { angle: 60, speeds: [4, 4.5, 5, 5] },
      { angle: 120, speeds: [6, 6, 5, 4] },
      { angle: 170, speeds: [4, 4, 4, 4] },
      { angle: 180, speeds: [3, 3, 3, 3] },
    ] },
  },
  {
    id: "B", sails: [{ sail: "main", deployment: "set", reefs: 0 }, { sail: "genoa", deployment: "set", furling: "full" }],
    arrangement: "Full main and genoa", equipment: ["main", "genoa"], clearForedeck: false,
    envelope: { windKn: [4, 18], angleDeg: [45, 180] }, modelRevision: "bench-B1", evidence: "synthetic",
    polar: { winds: [6, 8, 12, 18], rows: [
      { angle: 45, speeds: [3, 3.5, 5, 5] },
      { angle: 120, speeds: [4, 4, 6, 6] },
      { angle: 170, speeds: [3, 4, 5, 5] },
      { angle: 180, speeds: [3, 3.5, 4, 4] },
    ] },
  },
  {
    id: "C", sails: [{ sail: "main", deployment: "down" }, { sail: "genoa", deployment: "poled", furling: "full" },
      { sail: "staysail", deployment: "set" }],
    arrangement: "Wing-on-wing with main down", equipment: ["genoa", "staysail", "pole"], clearForedeck: true,
    envelope: { windKn: [8, 18], angleDeg: [150, 180] }, modelRevision: "bench-C1", evidence: "synthetic",
    polar: { winds: [8, 12, 18], rows: [
      { angle: 150, speeds: [4, 6, 6] },
      { angle: 170, speeds: [5, 8, 7] },
      { angle: 180, speeds: [5, 7.5, 7] },
    ] },
  },
  {
    id: "D", sails: [{ sail: "main", deployment: "set", reefs: 1 }, { sail: "genoa", deployment: "set", furling: "reduced" }],
    arrangement: "First reef and reduced genoa", equipment: ["main", "genoa"], clearForedeck: false,
    envelope: { windKn: [6, 24], angleDeg: [45, 180] }, modelRevision: "bench-D1", evidence: "synthetic",
    polar: { winds: [6, 12, 24], rows: [
      { angle: 45, speeds: [0, 3, 5] },
      { angle: 120, speeds: [0, 4, 6] },
      { angle: 180, speeds: [0, 3, 5] },
    ] },
  },
  {
    id: "E", sails: [{ sail: "main", deployment: "set", reefs: 2 }, { sail: "staysail", deployment: "set" }],
    arrangement: "Second reef and staysail", equipment: ["main", "staysail"], clearForedeck: false,
    envelope: { windKn: [10, 28], angleDeg: [45, 180] }, modelRevision: "bench-E1", evidence: "synthetic",
    polar: { winds: [10, 18, 28], rows: [
      { angle: 45, speeds: [2, 4, 5] },
      { angle: 120, speeds: [3, 5, 6] },
      { angle: 180, speeds: [2, 4, 5] },
    ] },
  },
];

type Transition = {
  from: ConfigurationId;
  to: ConfigurationId;
  minutes: number;
  workload: number;
  equipment: readonly Equipment[];
  clearForedeck: boolean;
  envelope: Envelope;
};

export const transitions: readonly Transition[] = [
  { from: "B", to: "A", minutes: 12, workload: 2, equipment: ["drifter"], clearForedeck: true,
    envelope: { windKn: [4, 14], angleDeg: [60, 180] } },
  { from: "A", to: "B", minutes: 8, workload: 1, equipment: ["genoa"], clearForedeck: true,
    envelope: { windKn: [4, 18], angleDeg: [60, 180] } },
  { from: "A", to: "C", minutes: 15, workload: 3, equipment: ["pole", "staysail"], clearForedeck: true,
    envelope: { windKn: [8, 18], angleDeg: [150, 180] } },
  { from: "B", to: "C", minutes: 15, workload: 3, equipment: ["pole", "staysail"], clearForedeck: true,
    envelope: { windKn: [8, 18], angleDeg: [150, 180] } },
  { from: "C", to: "B", minutes: 10, workload: 2, equipment: ["pole", "main"], clearForedeck: true,
    envelope: { windKn: [8, 18], angleDeg: [90, 180] } },
  { from: "B", to: "D", minutes: 9, workload: 2, equipment: ["main", "genoa"], clearForedeck: false,
    envelope: { windKn: [6, 24], angleDeg: [45, 180] } },
  { from: "D", to: "E", minutes: 11, workload: 2, equipment: ["main", "staysail"], clearForedeck: false,
    envelope: { windKn: [10, 24], angleDeg: [45, 180] } },
  { from: "E", to: "D", minutes: 11, workload: 2, equipment: ["main", "genoa"], clearForedeck: false,
    envelope: { windKn: [10, 24], angleDeg: [45, 180] } },
];
