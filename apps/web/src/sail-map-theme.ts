/**
 * Shared MapLibre paint tokens for the realtime Map page and voyage planning maps.
 * Day land matches the voyage wizard gray coast (`.wz-land` ≈ muted mixed into bg).
 * See docs/features/voyage-wizard-maplibre-migration.md.
 */

export type SailMapTheme = {
  background: string;
  land: string;
  water: string;
  roads: string;
  contours: string;
  contourLabels: string;
  /** Engine-coast overlay (planning WYSIWYG land). */
  engineCoast: string;
  engineCoastOpacity: number;
  route: string;
  routeMuted: string;
  notice: string;
};

/** App shell references used to derive the planner gray day look. */
export const SAIL_SHELL = {
  bg: "#07141c",
  bgRaise: "#102432",
  muted: "#93aebb",
  sail: "#d5efe4",
  line: "#1e3d4f",
} as const;

/**
 * Day palette — cool gray land, dark water (wizard map feel).
 * `background` matches `water`: ocean is the style background so we never
 * paint the full OMT water fill (it triangulates into spikes when zoomed out).
 */
export const SAIL_MAP_DAY: SailMapTheme = {
  background: "#143044",
  land: "#50646e",
  water: "#143044",
  roads: "#6a7f8a",
  contours: "#7a9aa8",
  contourLabels: "#a8c4d0",
  engineCoast: "#50646e",
  engineCoastOpacity: 0.92,
  route: SAIL_SHELL.sail,
  routeMuted: SAIL_SHELL.muted,
  notice: SAIL_SHELL.muted,
};

/** Night palette — darker gray land; keeps contrast without the old cream chart look. */
export const SAIL_MAP_NIGHT: SailMapTheme = {
  background: "#0a1520",
  land: "#2a353c",
  water: "#0a1520",
  roads: "#4a5860",
  contours: "#8a6a62",
  contourLabels: "#c4a8a0",
  engineCoast: "#2a353c",
  engineCoastOpacity: 0.92,
  route: "#d5efe4",
  routeMuted: "#7a909c",
  notice: "#7a909c",
};

export function sailMapTheme(night: boolean): SailMapTheme {
  return night ? SAIL_MAP_NIGHT : SAIL_MAP_DAY;
}
