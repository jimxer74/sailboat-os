/**
 * Watchkeeper "Coming up": what the current evidence says is ahead, in time order.
 *
 * Pure. It only arranges what the observer, the advisor and the skipper's own entries already hold.
 * It keeps the time something is projected to happen apart from the need to review it now, and it
 * never invents a deadline: a closest approach is an estimate, not a time to act by.
 */
import type { ContactView } from "./watchkeeper-observer";

export type TimelineCard = {
  id: string;
  summary: string;
  state: "open" | "acknowledged" | "snoozed" | "accepted";
  snoozedUntilMs: number | null;
  /** The contact a traffic card is about. */
  contactId: string | null;
};

export type TimelineInput = {
  nowMs: number;
  /** Own position and motion are both valid. Otherwise no approach is current, whatever was last computed. */
  ownValid: boolean;
  cards: TimelineCard[];
  contacts: ContactView[];
  /** Skipper confirmations with the time each runs out. */
  confirmations: { label: string; untilMs: number }[];
};

export type TimelineItem = {
  /** Stable across refreshes, so an item keeps its identity while its estimate moves. */
  id: string;
  kind: "review" | "approach" | "snooze-end" | "confirmation-end";
  /** Null for something to review now. */
  atMs: number | null;
  /** True for a projection that moves with the evidence, false for a set time. */
  estimate: boolean;
  text: string;
};

export type Timeline = { items: TimelineItem[]; more: number; unassessed: number };

export const TIMELINE_MAX = 6;

const minute = (ms: number) => Math.floor(ms / 60_000);

export function watchTimeline(input: TimelineInput): Timeline {
  const { nowMs, ownValid, cards, contacts, confirmations } = input;
  const assessed = (contact: ContactView) => ownValid && contact.quality === "valid" && contact.cpaM != null;
  const review: TimelineItem[] = cards
    .filter((card) => card.state === "open")
    .map((card) => ({ id: "review:" + card.id, kind: "review", atMs: null, estimate: false, text: card.summary }));

  const ahead: (TimelineItem & { atMs: number })[] = [];
  const carded = new Set(cards.map((card) => card.contactId));
  for (const contact of contacts) {
    // Only ships still approaching inside the AIS warning limits, or already on a card. Unknown is left out and counted.
    if (!assessed(contact) || contact.tcpaS == null || contact.tcpaS < 0) continue;
    if (contact.approach === "none" && !carded.has(contact.id)) continue;
    ahead.push({
      id: "approach:" + contact.id,
      kind: "approach",
      atMs: nowMs + contact.tcpaS * 1000,
      estimate: true,
      text: "Ship " + contact.label + " at its closest, " + ((contact.cpaM as number) / 1852).toFixed(2) + " NM, if both hold course and speed",
    });
  }
  for (const card of cards) {
    if (card.state !== "snoozed" || card.snoozedUntilMs == null) continue;
    ahead.push({
      id: "snooze:" + card.id,
      kind: "snooze-end",
      atMs: card.snoozedUntilMs,
      estimate: false,
      text: "Snoozed card returns, or sooner if it gets worse · " + card.summary,
    });
  }
  // Confirmations made together run out together, so they share a line.
  const byMinute = new Map<number, { labels: string[]; atMs: number }>();
  for (const { label, untilMs } of confirmations) {
    if (untilMs <= nowMs) continue;
    const group = byMinute.get(minute(untilMs)) ?? { labels: [], atMs: untilMs };
    group.labels.push(label);
    group.atMs = Math.min(group.atMs, untilMs);
    byMinute.set(minute(untilMs), group);
  }
  for (const [key, group] of byMinute) {
    ahead.push({
      id: "confirmation:" + key,
      kind: "confirmation-end",
      atMs: group.atMs,
      estimate: false,
      text: "Your confirmation runs out: " + group.labels.join("; "),
    });
  }
  // By minute, then by identity, so small movements in an estimate do not reshuffle the list.
  ahead.sort((a, b) => minute(a.atMs) - minute(b.atMs) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const items = [...review, ...ahead];
  // Ships and reviews are never the ones cut for a routine reminder.
  const routine = (item: TimelineItem) => item.kind === "confirmation-end" || item.kind === "snooze-end";
  const kept = new Set([...items.filter((i) => !routine(i)), ...items.filter(routine)].slice(0, TIMELINE_MAX));
  return {
    items: items.filter((item) => kept.has(item)),
    more: items.length - kept.size,
    // No relative motion (a CPA but no time to it) is an assessment, not a gap.
    unassessed: contacts.filter((contact) => !assessed(contact)).length,
  };
}
