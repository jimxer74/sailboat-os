import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { ContactView } from "../src/watchkeeper-observer.ts";
import { TIMELINE_MAX, watchTimeline, type TimelineCard, type TimelineInput } from "../src/watchkeeper-timeline.ts";
import { createWatchkeeperBridge, decisionCards, renderWatchkeeper } from "../src/watchkeeper-view.ts";

const { document } = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { document });
const T = Date.UTC(2026, 11, 13, 12);
const min = 60_000;
const ship = (id: string, tcpaS: number | null, extra: Partial<ContactView> = {}): ContactView => ({
  id, label: id.toUpperCase(), quality: "valid", rangeM: 5000, bearingRad: 0, cpaM: 926, tcpaS, sogMps: 4, cogRad: 0, approach: "warn", ...extra,
});
const card = (extra: Partial<TimelineCard> = {}): TimelineCard => ({ id: "c1", summary: "Ship A CPA 0.50 NM", state: "open", snoozedUntilMs: null, contactId: "a", ...extra });
const run = (input: Partial<TimelineInput>) => watchTimeline({ nowMs: T, ownValid: true, cards: [], contacts: [], confirmations: [], ...input });

test("timeline: review comes first, then events in time order, with estimates marked", () => {
  const { items } = run({
    cards: [card()],
    contacts: [ship("b", 1100), ship("a", 600)],
    confirmations: [{ label: "Depth", untilMs: T + 12 * min }, { label: "Sea room", untilMs: T + 12 * min + 5000 }],
  });
  assert.deepEqual(items.map((i) => [i.id, i.atMs, i.estimate]), [
    ["review:c1", null, false],
    ["approach:a", T + 600_000, true],
    ["confirmation:" + (T / min + 12), T + 12 * min, false],
    ["approach:b", T + 1_100_000, true],
  ]);
  assert.match(items[2].text, /Depth; Sea room$/);
});

test("timeline: a seen or snoozed card is not 'review now', and a snooze shows when it returns", () => {
  assert.deepEqual(run({ cards: [card({ state: "acknowledged", snoozedUntilMs: T + min })] }).items, []);
  const [item] = run({ cards: [card({ state: "snoozed", snoozedUntilMs: T + 10 * min })] }).items;
  assert.deepEqual([item.kind, item.atMs], ["snooze-end", T + 10 * min]);
  assert.match(item.text, /or sooner if it gets worse/);
});

test("timeline: past, distant and unknown approaches are left out, and only the unknown count as gaps", () => {
  const out = run({ contacts: [
    ship("past", -1), ship("far", 600, { approach: "none" }), ship("alongside", null),
    ship("stale", 600, { quality: "stale" }), ship("nocpa", null, { cpaM: null }),
  ] });
  assert.deepEqual([out.items, out.unassessed], [[], 2]);
});

test("timeline: with our own position or motion not valid, no approach is shown as current", () => {
  const out = run({ ownValid: false, contacts: [ship("a", 600), ship("b", 700)] });
  assert.deepEqual([out.items, out.unassessed], [[], 2]);
});

test("timeline: a few seconds of jitter does not reorder ships; routine reminders are cut before ships", () => {
  const order = (a: number, b: number) => run({ contacts: [ship("a", a), ship("b", b)] }).items.map((i) => i.id);
  assert.deepEqual(order(605, 601), order(601, 605));
  const ships = Array.from({ length: TIMELINE_MAX }, (_, i) => ship("s" + i, 600 + i * 60));
  const out = run({ contacts: ships, confirmations: [{ label: "Depth", untilMs: T + min }] });
  assert.equal(out.items.filter((i) => i.kind === "approach").length, TIMELINE_MAX);
  assert.equal(out.more, 1);
});

test("timeline view: follows a replay from review to snooze, and says so when the picture is incomplete", () => {
  const bridge = createWatchkeeperBridge();
  const view = () => renderWatchkeeper(bridge.snapshot(), bridge.snapshot().observation!.nowMs).querySelector(".wk-timeline")!;
  const kinds = () => [...view().querySelectorAll(".wk-timeline-item")].map((n) => (n as HTMLElement).dataset.kind);
  bridge.selectScenario("sensor-loss");
  assert.match(view().textContent!, /Nothing ahead in what Watchkeeper sees\. That is not a sign/);
  while (!decisionCards(bridge.snapshot()).length) bridge.stepReplay(1);
  assert.deepEqual(kinds(), ["review", "approach"]);
  assert.match(view().querySelector('[data-kind="approach"] .wk-timeline-when')!.textContent!, /^About \d\d:\d\d · in 1\d min$/);
  bridge.decide({ type: "snooze", card: decisionCards(bridge.snapshot())[0].id, minutes: 10 });
  assert.deepEqual(kinds(), ["snooze-end", "approach"]);
  assert.match(view().textContent!, /are not deadlines/);
  bridge.stepReplay(50);
  assert.deepEqual(kinds(), []);
  assert.match(view().querySelector(".wk-timeline-gap")!.textContent!, /Ship approaches are unknown: own position or motion is not valid\. No current AIS reports\./);
});
