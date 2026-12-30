/**
 * Colours for wind speed and wave height. The stops are copied from v0.1, where they colour the arrows
 * on the voyage planner's route options, so both apps read the same. A test compares them with v0.1.
 */
type Stop = readonly [at: number, red: number, green: number, blue: number];

export const WIND_STOPS: readonly Stop[] = [[0, 198, 236, 208], [7, 110, 196, 130], [12, 42, 143, 92], [18, 212, 160, 23], [25, 217, 119, 6], [34, 194, 59, 46]];
export const WAVE_STOPS: readonly Stop[] = [[0, 198, 236, 208], [0.5, 42, 143, 92], [1, 212, 160, 23], [1.5, 217, 119, 6], [2, 194, 59, 46], [2.8, 91, 44, 111]];

export const windColour = (kn: number): string => blend(kn, WIND_STOPS);
export const waveColour = (metres: number): string => blend(metres, WAVE_STOPS);

/**
 * The ranges a spread of wind or waves is shown in. A range starts at its lower end and stops before its upper one. Its
 * colour is that of its middle, or of its lower end when it has no upper one. It stands for the range, not for a value.
 */
export type Band = { name: string; from: number; below: number; colour: string };
const bands = (edges: readonly number[], unit: string, colour: (value: number) => string): readonly Band[] =>
  edges.map((from, index) => {
    const below = edges[index + 1] ?? Infinity;
    return { name: below === Infinity ? `${from}+ ${unit}` : `${from}–${below} ${unit}`, from, below, colour: colour(below === Infinity ? from : (from + below) / 2) };
  });
export const WIND_BANDS = bands([0, 10, 20, 30], "kn", windColour);
export const WAVE_BANDS = bands([0, 0.5, 1, 1.5, 2], "m", waveColour);
export const bandOf = (list: readonly Band[], value: number): Band => list.find(({ below }) => value < below)!;

function blend(value: number, stops: readonly Stop[]): string {
  const upper = stops.findIndex(([at]) => value <= at);
  const b = stops[upper === -1 ? stops.length - 1 : upper]!;
  const a = stops[Math.max(0, upper === -1 ? stops.length - 1 : upper - 1)]!;
  const part = a === b ? 0 : (value - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((channel) => Math.round(a[channel]! + (b[channel]! - a[channel]!) * part)).join(", ")})`;
}
