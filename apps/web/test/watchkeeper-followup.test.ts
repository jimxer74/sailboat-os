import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { observedSince, situation, type FollowUp } from "../src/watchkeeper-followup.ts";
import type { ContactView } from "../src/watchkeeper-observer.ts";
import { createWatchkeeperBridge, decisionCards, mountWatchkeeper, renderWatchkeeper } from "../src/watchkeeper-view.ts";

const { document } = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { document });
const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const ship: ContactView = { id: "a", label: "A", quality: "valid", rangeM: 3704, bearingRad: 0, cpaM: 926, tcpaS: 600, sogMps: 4, cogRad: 0, approach: "warn" };
const at = (extra: Partial<Parameters<typeof situation>[0]> = {}) =>
  situation({ ownFixValid: true, ownMotionValid: true, cogRad: 0, sogMps: 3, contacts: [ship], contactId: "a", ...extra });
const item = (before = at()): FollowUp => ({ id: "f", label: "L", chosenAtMs: 0, contactId: "a", contactLabel: "A", before, report: null });

/** second-contact replay, stepped until options are offered, with the first one noted as the choice. */
function chosen() {
  const bridge = createWatchkeeperBridge();
  bridge.selectScenario("second-contact");
  for (const name of ["seaRoomVerified", "depthClear", "visibilityClear", "windLimitsKnown"] as const) bridge.setConstraint(name, true);
  while (!decisionCards(bridge.snapshot())[0]?.proposals.length) bridge.stepReplay(1);
  const card = decisionCards(bridge.snapshot())[0];
  bridge.decide({ type: "accept", card: card.id, optionId: card.proposals[0].option.id });
  return { bridge, id: bridge.snapshot().followUps[0].id, card };
}
const view = (bridge: ReturnType<typeof createWatchkeeperBridge>) =>
  renderWatchkeeper(bridge.snapshot(), bridge.snapshot().observation!.nowMs).querySelector(".wk-followups");

test("follow-up: before-and-now values are observations, and anything not valid is unknown, never 0", () => {
  assert.deepEqual(observedSince(item(), at({ cogRad: Math.PI / 12, contacts: [{ ...ship, cpaM: 1852 }] })), [
    "Course over ground 000° → 015°, speed 5.8 kn → 5.8 kn",
    "Ship A projected closest approach 0.50 NM → 1.00 NM",
  ]);
  assert.match(observedSince(item(), at({ contacts: [{ ...ship, tcpaS: -5 }] }))[1], /past its closest point, now 2\.00 NM away/);
  const lost = observedSince(item(), at({ ownMotionValid: false }));
  assert.match(lost[0], /→ unknown, speed 5\.8 kn → unknown/);
  assert.match(lost[1], /unknown now/);
  for (const gone of [at({ contacts: [] }), at({ contacts: [{ ...ship, quality: "stale" }] }), at({ ownFixValid: false })]) assert.match(observedSince(item(), gone)[1], /unknown now/);
  assert.match(observedSince(item(at({ contacts: [] })), at())[1], /unknown → 0\.50 NM/);
});

test("follow-up: a choice asks what was done, and choosing alone is never taken as done", () => {
  const { bridge } = chosen();
  assert.equal(bridge.snapshot().followUps[0].report, null);
  assert.match(text(view(bridge)), /What did you do\?/);
  assert.doesNotMatch(text(view(bridge)), /You reported/);
});

test("follow-up: each answer is recorded as the skipper's own report, can be corrected, and changes nothing else", () => {
  for (const [type, words] of [["report-done", "made this change"], ["report-different", "did something else"], ["report-none", "made no change"]] as const) {
    const { bridge, id } = chosen();
    const before = bridge.snapshot();
    bridge.decide({ type, card: id });
    const after = bridge.snapshot();
    assert.match(text(view(bridge)), new RegExp("that you " + words + "\\. Your own report, not verified"));
    assert.equal(after.decisionLog[0].type, "reported");
    assert.equal(after.decisionLog[0].sent, false);
    assert.deepEqual([after.advisory, after.decisions], [before.advisory, before.decisions]);
    bridge.decide({ type: "report-undo", card: id });
    assert.equal(bridge.snapshot().followUps[0].report, null);
    assert.match(bridge.snapshot().decisionLog[0].text, /^Report taken back/);
  }
});

test("follow-up: it outlives its card, and closing keeps the answer and what was seen in the history", () => {
  const { bridge, id, card } = chosen();
  bridge.stepReplay(50);
  assert.notEqual(bridge.snapshot().advisory.current?.revision, card.advisory.revision, "the situation has moved on");
  assert.ok(view(bridge));
  bridge.decide({ type: "follow-close", card: id });
  assert.equal(view(bridge), null);
  assert.match(bridge.snapshot().decisionLog[0].text, /^Follow-up closed · .* · not reported whether it was done · Course over ground/);
});

test("follow-up: stepping back before the choice hides it, and another replay forgets it", () => {
  const { bridge } = chosen();
  bridge.resetReplay();
  assert.equal(view(bridge), null);
  bridge.selectScenario("sensor-loss");
  assert.deepEqual(bridge.snapshot().followUps, []);
});

test("follow-up: the buttons work in the mounted page", () => {
  const { bridge } = chosen();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  mountWatchkeeper(host as unknown as HTMLElement, () => bridge.snapshot(), bridge.snapshot().observation!.nowMs);
  const press = (type: string) => host.querySelector('.wk-followup [data-watchkeeper-decision="' + type + '"]')!.dispatchEvent(new (document.defaultView as unknown as { Event: typeof Event }).Event("click", { bubbles: true }));
  press("report-done");
  assert.equal(host.querySelectorAll('[data-watchkeeper-decision="report-done"]').length, 0);
  assert.match(text(host.querySelector(".wk-followup")), /that you made this change/);
  press("report-undo");
  press("report-none");
  assert.equal(bridge.snapshot().followUps[0].report?.what, "none");
  press("follow-close");
  assert.equal(host.querySelector(".wk-followups"), null);
});
