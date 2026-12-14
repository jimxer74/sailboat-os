/**
 * Data-quality states shared by the alarm engine, the recorder and the web app.
 *
 * Every reading is one of five states. Only valid and estimated carry a usable value. Missing is
 * never turned into 0, and a stale value is never shown or used as if it were current.
 */
export const QUALITIES = ["valid", "estimated", "stale", "missing", "invalid"] as const;
export type Quality = (typeof QUALITIES)[number];

/** Valid or estimated: a value that may be used, with estimated flagged as such. */
export function isUsable(quality: Quality): boolean {
  return quality === "valid" || quality === "estimated";
}

/** Why a reading has its quality. Short codes, so callers can word them for their screen. */
export type QualityReason =
  | "ok"
  | "estimated-source"
  | "no-reading"
  | "no-value"
  | "no-timestamp"
  | "too-old"
  | "wrong-type"
  | "not-finite"
  | "out-of-range"
  | "future-timestamp";

export const REASON_TEXT: Record<QualityReason, string> = {
  ok: "valid",
  "estimated-source": "estimated by a calculating source",
  "no-reading": "no data received",
  "no-value": "the reading has no value",
  "no-timestamp": "the reading has no observation time",
  "too-old": "no update within the stale limit",
  "wrong-type": "not the expected kind of value",
  "not-finite": "not a finite number",
  "out-of-range": "outside the plausible range",
  "future-timestamp": "timestamp is in the future",
};

/**
 * One reading with everything needed to judge it. Values are SI, as Signal K delivers them.
 * value is null for stale and missing readings. For invalid readings it is the raw value, kept for
 * diagnosis and never for use.
 */
export type Envelope<T = unknown> = {
  path: string;
  value: T | null;
  /** The Signal K timestamp, ms since epoch. Null when absent or unparseable. */
  observedAt: number | null;
  /** When this process received it, ms since epoch. */
  receivedAt: number | null;
  source: string | null;
  quality: Quality;
  reason: QualityReason;
  /** Age used for staleness, ms. Null when there is no reading. */
  ageMs: number | null;
};
