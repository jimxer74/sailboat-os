/** Invented bench values in knots. No HR38 performance data. */
export const polar = {
  winds: [4, 8, 12, 16, 20, 25],
  rows: [
    { angle: 45, speeds: [1.5, 3.2, 4.5, 5.2, 5.3, 5.0] },
    { angle: 60, speeds: [2.0, 4.0, 5.2, 5.9, 6.0, 5.7] },
    { angle: 90, speeds: [2.5, 4.6, 5.8, 6.4, 6.6, 6.3] },
    { angle: 120, speeds: [2.3, 4.4, 5.7, 6.3, 6.5, 6.2] },
    { angle: 150, speeds: [1.8, 3.6, 5.0, 5.8, 6.2, 6.1] },
    { angle: 180, speeds: [1.2, 2.8, 4.1, 5.0, 5.6, 5.8] },
  ],
};

export type Propulsion = "fixed" | "sail" | "fallback";

// Zero means the example excludes sailing. Null means no model coverage.
export function polarSpeed(wind: number, angle: number) {
  const { winds, rows } = polar;
  if (!Number.isFinite(wind) || !Number.isFinite(angle) || angle < 0 || angle > 180 ||
      wind < 0 || wind > winds[winds.length - 1]) return null;
  if (wind < winds[0] || angle < rows[0].angle) return 0;
  const i = Math.max(1, winds.findIndex(w => w >= wind));
  const j = Math.max(1, rows.findIndex(r => r.angle >= angle));
  const mix = (a: number, b: number, f: number) => a + (b - a) * f;
  const along = (row: typeof rows[number]) => mix(row.speeds[i - 1], row.speeds[i],
    (wind - winds[i - 1]) / (winds[i] - winds[i - 1]));
  return mix(along(rows[j - 1]), along(rows[j]),
    (angle - rows[j - 1].angle) / (rows[j].angle - rows[j - 1].angle));
}
