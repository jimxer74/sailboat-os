/**
 * Watchkeeper follow-up: what the skipper says was done after noting a choice, and what was seen since.
 *
 * Pure. A choice is not an execution, and a report is the skipper's own word: Watchkeeper cannot verify
 * it. The before-and-now values are observations only and never claim that the change caused them.
 */
import type { ContactView } from "./watchkeeper-observer";

export type FollowUpReport = "done" | "different" | "none";

/** Own motion and one ship's approach at a moment. Null means it was not valid then: never 0. */
export type Situation = {
  cogDeg: number | null;
  sogKn: number | null;
  contact: Pick<ContactView, "rangeM" | "cpaM" | "tcpaS"> | null;
};

export type FollowUp = {
  /** "follow:" plus the card id and the advisory revision the choice was made on. */
  id: string;
  /** The option chosen, for example "Course 15° to starboard". */
  label: string;
  chosenAtMs: number;
  contactId: string | null;
  contactLabel: string | null;
  before: Situation;
  report: { what: FollowUpReport; atMs: number } | null;
};

/** Oldest are closed first, and the log says so. */
export const FOLLOW_UP_MAX = 3;

export const REPORT_TEXT: Record<FollowUpReport, string> = {
  done: "made this change",
  different: "did something else",
  none: "made no change",
};

export function situation(input: {
  ownFixValid: boolean;
  ownMotionValid: boolean;
  cogRad: number | null;
  sogMps: number | null;
  contacts: ContactView[];
  contactId: string | null;
}): Situation {
  const { ownFixValid, ownMotionValid, cogRad, sogMps } = input;
  const contact = input.contacts.find((c) => c.id === input.contactId && c.quality === "valid");
  return {
    cogDeg: ownMotionValid && cogRad != null ? ((Math.round((cogRad * 180) / Math.PI) % 360) + 360) % 360 : null,
    sogKn: ownMotionValid && sogMps != null ? (sogMps * 3600) / 1852 : null,
    contact: ownFixValid && ownMotionValid && contact ? { rangeM: contact.rangeM, cpaM: contact.cpaM, tcpaS: contact.tcpaS } : null,
  };
}

const course = (deg: number | null) => (deg == null ? "unknown" : String(deg).padStart(3, "0") + "°");
const speed = (kn: number | null) => (kn == null ? "unknown" : kn.toFixed(1) + " kn");
const miles = (m: number | null | undefined) => (m == null ? "unknown" : (m / 1852).toFixed(2) + " NM");

/** Observed values at the choice and now, one line each. */
export function observedSince(item: FollowUp, now: Situation): string[] {
  const lines = [
    "Course over ground " + course(item.before.cogDeg) + " → " + course(now.cogDeg) + ", speed " + speed(item.before.sogKn) + " → " + speed(now.sogKn),
  ];
  if (item.contactId == null) return lines;
  const ship = "Ship " + (item.contactLabel ?? item.contactId);
  if (!now.contact) lines.push(ship + ": unknown now, no valid AIS or own-position data for it");
  else if (now.contact.tcpaS != null && now.contact.tcpaS < 0) lines.push(ship + " is past its closest point, now " + miles(now.contact.rangeM) + " away");
  else lines.push(ship + " projected closest approach " + miles(item.before.contact?.cpaM) + " → " + miles(now.contact.cpaM));
  return lines;
}
