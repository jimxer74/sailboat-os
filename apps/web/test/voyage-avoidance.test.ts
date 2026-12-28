import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { avoidanceEvidence } from "../src/voyage-avoidance.ts";
import { renderCompareView } from "../src/voyage-wizard-compare-view.ts";
import type { ResultCard } from "../src/voyage-wizard-results.ts";

const first: ResultCard = {
  id: "a", label: "A", selected: true, weatherUsed: true, hours: 2, miles: 10,
  leaveUtc: "2026-12-28T23:00:00.000Z", arriveUtc: "2026-12-29T01:00:00.000Z",
  exposureLegs: [{ start: 23, end: 25, wind: 22, wave: 2 }],
};
const later: ResultCard = {
  ...first, id: "b", label: "B", selected: false,
  leaveUtc: "2026-12-29T00:15:00.000Z", arriveUtc: "2026-12-29T02:15:00.000Z",
  exposureLegs: [{ start: .25, end: 1, wind: 17, wave: 2.5 }, { start: 1, end: 2.25, wind: 19, wave: 1 }],
};

test("avoidance uses a common clock across midnight and preserves option order", () => {
  assert.deepEqual(avoidanceEvidence([later, first]), [
    { wait: "1 h 15 m", elapsed: "3 h 15 m", wind: "Reference", wave: "Reference" },
    { wait: "No wait", elapsed: "2 h 00 m", wind: "3.0 kn higher", wave: "0.5 m lower" },
  ]);
});

test("incomplete evidence cannot establish lower peaks or silently remove waiting", () => {
  for (const exposureLegs of [undefined, [], Array(2), Array(4097), [{ start: 23, end: 24, wind: 1, wave: 1 }],
    [{ start: 23, end: 23.5, wind: 22, wave: 2 }, { start: 24, end: 25, wind: 18, wave: 1 }]]) {
    const rows = avoidanceEvidence([{ ...first, exposureLegs }, later]);
    assert.ok(rows.every(row => row.wind === "Unknown" && row.wave === "Unknown"));
  }
  const bad = avoidanceEvidence([{ ...first, leaveUtc: "" }, later]);
  assert.ok(bad.every(row => row.wait === "Unknown" && row.elapsed === "Unknown"));
  const [, partial] = avoidanceEvidence([first, { ...later,
    exposureLegs: [{ start: .25, end: 2.25, wind: NaN, wave: 1 }] }]);
  assert.equal(partial.wind, "Unknown");
  assert.equal(partial.wave, "1.0 m lower");
});

test("Compare separates unverified onboard readiness from the optional synthetic example", () => {
  const { document } = parseHTML("<html><body></body></html>");
  const view = renderCompareView(document);
  const cards = structuredClone([first, later]);
  view.onSelect(() => assert.fail("advisory changed selection"));
  view.setCards(cards);
  view.show();
  const table = view.querySelector("table")!;
  assert.match(table.textContent!, /3.0 kn lower/);
  assert.doesNotMatch(table.textContent!, /shared-power|synthetic-refuge/);
  const panel = view.querySelector(".wz-contingency")!;
  assert.match(panel.querySelectorAll("p")[1].textContent!, /Readiness · Unknown/);
  const demo = panel.querySelector("details")!;
  assert.equal(demo.hasAttribute("open"), false);
  assert.match(demo.querySelector("summary")!.textContent!, /Synthetic example/);
  demo.setAttribute("open", "");
  assert.match(demo.textContent!, /gust exceeded by 3 kn/);
  assert.equal(demo.textContent!.match(/shared power failed/g)?.length, 2);
  assert.match(demo.textContent!, /series drogue · Unknown/);
  assert.deepEqual(cards, [first, later]);
  view.setCards([{ ...first, weatherUsed: false }]);
  assert.equal(view.querySelector(".wz-contingency"), null);
});
