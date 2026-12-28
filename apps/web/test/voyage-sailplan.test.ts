import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { configurations, transitions } from "../src/experiments/mvp-004a/configurations.ts";
import { acceptCatalog, sailInventory, sailplanComparison, type SailplanLeg, type Wind } from "../src/voyage-sailplan.ts";
import { renderSailplans } from "../src/voyage-sailplan-view.ts";
import { sailplanLegs, type ResultCard } from "../src/voyage-wizard-results.ts";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";
import { bench } from "./maplibre-bench.ts";

const leaveUtc = "2026-12-28T08:00:00Z", departure = Date.parse(leaveUtc);
const leg = (miles: number, start: number, extra: Partial<SailplanLeg> = {}): SailplanLeg =>
  ({ start, end: start + 1, course: 0, miles, motorHours: 0, ...extra });
const track = (legs: SailplanLeg[]) => ({ legs, leaveUtc, positions: Array.from({ length: legs.length + 1 }, (_, i) => ({ latitude: 38 + i / 10, longitude: 20 })) });
const steady = (windKn = 12, windFromDeg = 120) => (): Wind => ({ windKn, windFromDeg });
type Compared = Extract<ReturnType<typeof sailplanComparison>, { status: "compared" }>;
function compared(...args: Parameters<typeof sailplanComparison>): Compared {
  const result = sailplanComparison(...args);
  assert.equal(result.status, "compared");
  return result as Compared;
}
const held = (result: Compared, label: string) => result.held.find(row => row.label === label)!.result;

test("sailplans: inventory lists the HR38 sails and every combination without a table stays unknown", () => {
  // Only what the owner stated. No wind ranges or handling rules.
  assert.deepEqual([...sailInventory], ["Mainsail with three reefs: R1, R2 and R3", "Genoa", "Staysail", "Drifter", "Headsails can be poled out"]);
  const result = compared(track([leg(6, 8)]), steady());
  // 6 NM at the placeholder 6 kn for 12 kn of wind at 120 degrees.
  assert.deepEqual(held(result, "Full main and genoa"), { status: "complete", minutes: 60, changes: 0, changeMinutes: 0 });
  for (const label of ["R3 main and staysail", "Full main and poled-out genoa"])
    assert.deepEqual(held(result, label), { status: "unknown", reason: "no speed table" });
  assert.equal(result.held.length, 7);
});

test("sailplans: missing wind is unknown and never yields a time", () => {
  for (const windAt of [() => null, steady(NaN), steady(-1), () => ({ windKn: "12", windFromDeg: 120 }) as unknown as Wind]) {
    const result = compared(track([leg(6, 8)]), windAt);
    for (const row of [...result.held.map(r => r.result), result.fastest, result.fewestChanges]) {
      assert.equal(row.status, "unknown");
      assert.ok(!Object.hasOwn(row, "minutes"));
    }
  }
  const late = compared(track([leg(12, 8)]), (_, utc) => utc < departure + 3600000 ? { windKn: 12, windFromDeg: 120 } : null);
  assert.equal(held(late, "Full main and genoa").status, "unknown", "a gap late in the passage still counts");
  assert.deepEqual(sailplanComparison(track([leg(6, 8)]), undefined), { status: "unknown", reason: "No forecast for this route." });
});

test("sailplans: wind follows each combination's own timing", () => {
  const windAt = (_: unknown, utc: number): Wind => ({ windKn: utc < departure + 3600000 ? 12 : 18, windFromDeg: 170 });
  const result = compared(track([leg(12, 8)]), windAt);
  // Genoa: 5 kn in both hours. Poled genoa: 8 NM in the first hour, then 4 NM at 7 kn.
  assert.equal((held(result, "Full main and genoa") as { minutes: number }).minutes, 144);
  assert.equal((held(result, "Poled-out genoa and staysail, main down") as { minutes: number }).minutes, 95);
});

test("sailplans: a change is used only when it saves time and its duration is counted", () => {
  const legs = [leg(10, 8), leg(40, 10)];
  const windAt = (at: { latitude: number }): Wind => ({ windKn: 12, windFromDeg: at.latitude < 38.1 ? 120 : 170 });
  const { fastest, fewestChanges } = compared(track(legs), windAt);
  assert.equal(fastest.status, "complete");
  // Genoa 10 NM at 6 kn = 100 min, 15 min change, poled 40 NM at 8 kn = 300 min.
  assert.deepEqual([(fastest as { minutes: number }).minutes, fastest.steps?.length], [415, 2]);
  assert.equal(fastest.steps?.[1].utcMs, departure + 100 * 60000);
  assert.equal((fewestChanges as { changes: number }).changes, 0);
});

test("sailplans: motored legs take the planned time in every row", () => {
  const legs = [leg(5, 8, { motorHours: 1 }), leg(6, 9)];
  const windAt = (at: { latitude: number }): Wind => at.latitude < 38.1 ? null : { windKn: 12, windFromDeg: 120 };
  const result = compared(track(legs), windAt);
  assert.equal(result.motoredLegs, 1);
  assert.equal((held(result, "Full main and genoa") as { minutes: number }).minutes, 120);
  const engine = sailplanComparison(track([leg(5, 8, { motorHours: 1 })]), steady());
  assert.equal(engine.status, "unknown");
});

test("sailplans: a partly motored leg is compared under sail, not counted as an engine leg", () => {
  // Light air: the drifter table gives 6 kn at 6 kn of wind, the genoa table 4 kn.
  const result = compared(track([leg(6, 8, { motorHours: .5 })]), steady(6));
  assert.deepEqual([result.motoredLegs, result.partlyMotoredLegs], [0, 1]);
  assert.equal((held(result, "Full main and drifter") as { minutes: number }).minutes, 60);
  assert.equal((held(result, "Full main and genoa") as { minutes: number }).minutes, 90);
  assert.equal(held(compared(track([leg(6, 8, { motorHours: .5 })]), () => null), "Full main and genoa").status, "unknown");
  assert.equal(sailplanComparison(track([leg(6, 8, { motorHours: 1 - 1e-9 })]), steady()).status, "unknown", "rounding still counts as engine");
});

test("sailplans: legs too short to compare pass their distance on", () => {
  const tiny = (miles: number, minutes: number) => leg(miles, 8, { end: 8 + minutes / 60 });
  const minutes = (legs: SailplanLeg[]) => (held(compared(track(legs), steady()), "Full main and genoa") as { minutes: number }).minutes;
  assert.equal(minutes([leg(6, 8)]), 60);
  // Twelve legs of 0.009 NM add 0.108 NM, just over a minute at 6 kn.
  const short = Array.from({ length: 12 }, () => tiny(.009, .09));
  assert.equal(minutes([...short, leg(6, 8)]), 62);
  assert.equal(minutes([leg(6, 8), ...short]), 62);
  assert.equal(sailplanComparison(track([tiny(.005, 30), leg(6, 8)]), steady()).status, "unknown", "time with almost no distance");
  assert.equal(sailplanComparison(track([tiny(6, 0)]), steady()).status, "unknown", "distance with no time");
});

test("sailplans: a table for every listed combination is accepted", () => {
  const extra = ["R3", "main-poled-genoa"].map(id => ({ ...structuredClone(configurations[1]), id }));
  const result = compared(track([leg(6, 8)]), steady(), [...configurations, ...extra], transitions);
  assert.equal(held(result, "R3 main and staysail").status, "complete");
  assert.equal(held(result, "Full main and poled-out genoa").status, "complete");
});

test("sailplans: contract refuses malformed, duplicate and supposedly measured tables", () => {
  const base = structuredClone(configurations) as unknown as Record<string, any>[];
  const bad: ((plan: Record<string, any>) => void)[] = [
    p => { p.evidence = "measured"; }, p => { p.evidence = undefined; }, p => { p.polar.rows[0].speeds[0] = "4"; },
    p => { p.polar.rows[0].speeds[0] = NaN; }, p => { p.polar.winds = []; }, p => { p.envelope.windKn = ["4", 18]; },
    p => { p.envelope.angleDeg = [45, 200]; }, p => { p.equipment = ["spinnaker"]; }, p => { p.clearForedeck = 1; }, p => { p.id = "A"; },
  ];
  for (const spoil of bad) {
    const plans = structuredClone(base);
    spoil(plans[1]);
    const result = compared(track([leg(6, 8)]), steady(), plans, transitions);
    assert.deepEqual(held(result, "Full main and genoa"), { status: "unknown", reason: "no speed table" });
  }
  for (const plans of [null, {}, [], [null], "A"]) assert.equal(sailplanComparison(track([leg(6, 8)]), steady(), plans, transitions).status, "unknown");
  const edges = structuredClone(transitions) as unknown as Record<string, any>[];
  edges[0].minutes = "12"; edges[1].workload = null;
  assert.equal(acceptCatalog(base, edges).transitions.length, transitions.length - 2);
  assert.notEqual(acceptCatalog(configurations, transitions).configurations[0], configurations[0]);
});

test("sailplans: incomplete routes, long passages and large searches stay bounded and unknown", () => {
  const ok = track([leg(6, 8)]);
  for (const broken of [{ ...ok, legs: undefined }, { ...ok, positions: ok.positions.slice(1) }, { ...ok, leaveUtc: "x" },
    { ...ok, legs: [leg(NaN, 8)] }, { ...ok, legs: [{ ...leg(6, 8), motorHours: undefined as unknown as number }] },
    track([leg(101, 8)]), track(Array.from({ length: 241 }, (_, i) => leg(1, i)))])
    assert.equal(sailplanComparison(broken, steady()).status, "unknown");
  const long = compared(track(Array.from({ length: 10 }, (_, i) => leg(40, i))), steady());
  assert.deepEqual(held(long, "Full main and genoa"), { status: "unknown", reason: "fixture horizon ended" });
  const started = performance.now();
  const many = compared(track(Array.from({ length: 40 }, (_, i) => leg(5, i))), steady(12, 170));
  assert.equal(many.fastest.status, "complete", "fewer change points are tried when the search exceeds its budget");
  assert.ok(performance.now() - started < 5000);
});

test("sailplans: panel is labelled as placeholder, stays collapsed until opened and does not rank routes", () => {
  const { document } = parseHTML("<html></html>");
  let lookups = 0;
  const card = { ...track([leg(6, 8)]), id: "a", label: "A", selected: true, arriveUtc: leaveUtc, miles: 6, hours: 1, weatherUsed: true } as unknown as ResultCard;
  card.sailplanLegs = [leg(6, 8)];
  const before = structuredClone(card);
  const panel = renderSailplans(document, card, () => { lookups++; return { windKn: 12, windFromDeg: 120 }; });
  assert.match(panel.querySelector("summary")!.textContent!, /placeholder speeds, not HR38 data/);
  assert.equal(lookups, 0);
  (panel as HTMLDetailsElement).open = true;
  panel.dispatchEvent(new document.defaultView!.Event("toggle"));
  assert.ok(lookups > 0);
  const text = panel.textContent!;
  assert.match(text, /invented placeholders/);
  assert.match(text, /Full main and genoa, throughout1 h 00 min/);
  assert.match(text, /R3 main and staysail, throughoutUnknown · no speed table/);
  assert.match(text, /order are not affected/);
  assert.deepEqual(card, before);
  (panel as HTMLDetailsElement).open = false;
  panel.dispatchEvent(new document.defaultView!.Event("toggle"));
});

test("sailplans: legs keep the planned distance, course and engine time", () => {
  assert.deepEqual(sailplanLegs({ legs: [{ start: 8, end: 10, course: 45, speed: 5, motorHours: .5, wind: 9, wave: 1 }] } as never),
    [{ start: 8, end: 10, course: 45, miles: 10, motorHours: .5 }]);
});

test("sailplans: the planner shows the panel for the selected weather route without changing the options", async () => {
  const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
  const b = bench(), values = new Map<string, string>();
  const { document } = parseHTML("<html></html>");
  const view = renderResultsStep(document, { ...defaultResultsDeps(), loadLand: async () => [], now: b.now }, { weather: desktopWeather({
    storage: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) } as unknown as Storage,
    budget: async () => "", consent: () => true, now: b.now, note: () => {}, request: b.request,
  }) });
  view.enter({ settings: { ...defaultSettings(b.now(), "UTC"), ensemble: false, currents: false }, grid });
  for (let i = 0; i < 800 && view.busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(!view.busy, view.status);
  const order = JSON.stringify(view.summary!.cards.map(card => [card.id, card.label, card.selected]));
  const panel = view.querySelector(".wz-sailplan") as HTMLDetailsElement;
  assert.ok(panel);
  panel.open = true;
  panel.dispatchEvent(new document.defaultView!.Event("toggle"));
  assert.match(panel.textContent!, /Time for this whole route/);
  assert.match(panel.textContent!, /Full main and genoa, throughout|planned under engine/);
  assert.equal(JSON.stringify(view.summary!.cards.map(card => [card.id, card.label, card.selected])), order);
});