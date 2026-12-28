import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { knownSailplans, cardSailplans, type SailplanLeg, type Wind, type WindAt } from "../src/voyage-sailplan.ts";
import { sailplanRows, sailplanSection } from "../src/voyage-sailplan-compare.ts";
import { buildCompareTable } from "../src/voyage-wizard-compare.ts";
import { renderCompareView } from "../src/voyage-wizard-compare-view.ts";
import type { ResultCard } from "../src/voyage-wizard-results.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { defaultResultsDeps, renderResultsStep } from "../src/voyage-wizard-results-view.ts";
import { desktopWeather } from "../src/voyage-desktop-weather.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { bench } from "./maplibre-bench.ts";

const leaveUtc = "2026-12-28T08:00:00Z", departure = Date.parse(leaveUtc);
const leg = (miles: number, i: number, extra: Partial<SailplanLeg> = {}): SailplanLeg =>
  ({ start: 8 + i, end: 9 + i, course: 0, miles, motorHours: 0, ...extra });
function option(id: string, sailplanLegs: SailplanLeg[] | undefined, partial: Partial<ResultCard> = {}): ResultCard {
  return { id, label: id, selected: false, leaveUtc, arriveUtc: leaveUtc, miles: 1, hours: 1, weatherUsed: true, sailplanLegs,
    positions: Array.from({ length: (sailplanLegs?.length ?? 1) + 1 }, (_, i) => ({ latitude: 38 + i / 10, longitude: 20 })), ...partial };
}
// The first tenth of a degree has wind at 120 degrees, the rest at 170.
const windAt: WindAt = at => ({ windKn: 12, windFromDeg: at.latitude < 38.1 ? 120 : 170 });
const texts = (cards: ResultCard[], wind: WindAt) => Object.fromEntries(sailplanRows(cards.map(card => cardSailplans(card, wind)))
  .flatMap(row => row.kind === "metric" ? [[row.id, row.cells.map(cell => cell.text)]] : []));
const settled = async (done: () => boolean) => { for (let i = 0; i < 500 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(done()); };
const cells = (view: Element, id: string) => [...view.querySelectorAll(`[data-row='${id}'] .wz-cmp-value`)].map(cell => cell.textContent);

test("sailplan compare: each option gets its own fastest and least-handling plan, with change time", () => {
  const rows = texts([option("a", [leg(10, 0), leg(40, 1)]), option("b", [leg(6, 0)])], windAt);
  // a: genoa 100 min, 15 min change, poled genoa 300 min. b: genoa 6 NM at 6 kn.
  assert.deepEqual(rows["sail-fastest"], ["6 h 55 min · 1 sail change, 15 min", "1 h 00 min"]);
  assert.deepEqual(rows["sail-fastest-sails"], ["Full main and genoa → Poled-out genoa and staysail, main down", "Full main and genoa"]);
  // Genoa throughout: 100 min, then 40 NM at 5 kn.
  assert.deepEqual(rows["sail-least"], ["9 h 40 min", "1 h 00 min"]);
  assert.deepEqual(rows["sail-least-sails"], ["Full main and genoa", "Full main and genoa"]);
  assert.deepEqual(rows["sail-engine"], ["None", "None"]);
});

test("sailplan compare: wind follows each option's own departure and each plan's own timing", () => {
  const later = new Date(departure + 6 * 3600000).toISOString();
  const wind: WindAt = (_, utc) => ({ windKn: utc < departure + 3600000 ? 12 : 18, windFromDeg: 170 });
  const rows = texts([option("now", [leg(12, 0)]), option("later", [leg(12, 0)], { leaveUtc: later })], wind);
  // Poled genoa: 8 kn in the first hour, 7 kn afterwards. Leaving later meets only the stronger wind.
  assert.deepEqual(rows["sail-fastest"], ["1 h 35 min", "1 h 43 min"]);
});

test("sailplan compare: unknown evidence never becomes a zero or a time", () => {
  const good = option("good", [leg(6, 0)]);
  const winds: WindAt[] = [() => null, () => ({ windKn: NaN, windFromDeg: 120 }), () => ({ windKn: 60, windFromDeg: 120 }),
    () => ({ windKn: 12, windFromDeg: 10 }), (_, utc) => utc < departure + 1800001 ? { windKn: 12, windFromDeg: 120 } as Wind : null];
  for (const wind of winds) {
    const rows = texts([option("x", [leg(30, 0)])], wind);
    for (const id of ["sail-fastest", "sail-least", "sail-fastest-sails", "sail-least-sails"]) {
      assert.match(rows[id][0], /^Unknown/);
      assert.doesNotMatch(rows[id][0], /\d+ (h|min)\b/);
    }
  }
  const long = option("long", Array.from({ length: 10 }, (_, i) => leg(50, i)));
  const engine = option("engine", [leg(5, 0, { motorHours: 1 })]);
  const rows = texts([good, long, engine, option("none", undefined)], () => ({ windKn: 12, windFromDeg: 120 }));
  assert.equal(rows["sail-fastest"][0], "1 h 00 min");
  assert.match(rows["sail-fastest"][1], /^Unknown · passage longer than 48 hours$/);
  assert.match(rows["sail-fastest"][2], /^Unknown · This route is planned under engine/);
  assert.match(rows["sail-fastest"][3], /^Unknown · Route details are incomplete/);
});

test("sailplan compare: engine legs are disclosed", () => {
  const rows = texts([option("m", [leg(5, 0, { motorHours: 1 }), leg(6, 1, { motorHours: .5 }), leg(6, 2)])], () => ({ windKn: 12, windFromDeg: 120 }));
  assert.deepEqual(rows["sail-engine"], ["1 fully, at the planned time · 1 partly, compared under sail"]);
});

test("sailplan compare: dialog opens at once, fills in per option and leaves options and other rows alone", async () => {
  const { document } = parseHTML("<html></html>");
  const view = renderCompareView(document as unknown as Document);
  document.body.append(view);
  // The slower option comes first and stays first.
  const cards = [option("slow", [leg(40, 0)], { selected: true }), option("quick", [leg(6, 0)]), option("gap", [leg(6, 0)], { leaveUtc: "bad" })];
  const before = structuredClone(cards), plain = buildCompareTable(cards);
  view.setCards(cards, windAt);
  assert.equal(knownSailplans(cards[0], windAt), undefined, "nothing is calculated before the dialog opens");
  view.show();
  assert.deepEqual(cells(view, "sail-fastest"), ["Calculating…", "Calculating…", "Calculating…"]);
  const table = view.querySelector("table");
  await settled(() => view.querySelector(".wz-cmp-scroll")!.getAttribute("aria-busy") === "false");
  assert.equal(view.querySelector("table"), table, "filled in without a repaint");
  const [slow, quick, gap] = cells(view, "sail-fastest");
  assert.match(slow!, /^6 h 40 min/);
  assert.match(quick!, /^1 h 00 min/);
  assert.equal(gap, "Unknown · Route details are incomplete.");
  assert.deepEqual([...view.querySelectorAll(".wz-cmp-option")].map(el => el.getAttribute("data-option")), ["slow", "quick", "gap"]);
  assert.deepEqual(cards, before);
  assert.deepEqual(buildCompareTable(cards), plain);
  assert.equal(view.querySelectorAll("[data-row^='sail-'] .wz-cmp-bar").length, 0, "no bars rank placeholder times");
  view.hide();
});

test("sailplan compare: placeholder warning and stated sails show with the section, and nothing shows without wind", () => {
  const { document } = parseHTML("<html></html>");
  const view = renderCompareView(document as unknown as Document);
  const cards = [option("a", [leg(6, 0)]), option("b", [leg(6, 0)])];
  view.setCards(cards, windAt);
  view.show();
  const note = view.querySelector<HTMLElement>(".wz-cmp-sailplan-note")!;
  assert.equal(note.hidden, false);
  assert.match(note.textContent!, /invented placeholder boat speeds, wind ranges and sail-change times, not measured HR38 data/);
  assert.match(note.textContent!, /Sails aboard: Mainsail with three reefs: R1, R2 and R3 · Genoa · Staysail · Drifter · Headsails can be poled out\./);
  assert.match(sailplanSection, /placeholder/);
  assert.ok(view.textContent!.includes(sailplanSection));
  view.setCards(cards);
  assert.equal(note.hidden, true);
  assert.equal(view.querySelector("[data-row='sail-fastest']"), null);
  view.setCards(cards.map(card => ({ ...card, weatherUsed: false })), windAt);
  assert.equal(view.querySelector("[data-row='sail-fastest']"), null);
  view.hide();
});

test("sailplan compare: closing stops the work and reopening finishes it", async () => {
  const { document } = parseHTML("<html></html>");
  const view = renderCompareView(document as unknown as Document);
  const cards = [option("a", [leg(6, 0)]), option("b", [leg(6, 0)])];
  view.setCards(cards, windAt);
  view.show();
  view.hide();
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(knownSailplans(cards[0], windAt), undefined);
  view.show();
  await settled(() => !cells(view, "sail-fastest").includes("Calculating…"));
  // Selecting an option copies the cards. Results are reused, and a new forecast is not mixed with them.
  assert.ok(knownSailplans({ ...cards[1], selected: true }, windAt));
  assert.equal(knownSailplans(cards[1], () => null), undefined);
  view.hide();
});

test("sailplan compare: the planner fills the section for real route options without reordering them", async () => {
  const grid = await corridor({ latitude: 38.4, longitude: 18.8 }, { latitude: 38.72, longitude: 19.2 });
  const b = bench(), values = new Map<string, string>();
  const { document } = parseHTML("<html></html>");
  const view = renderResultsStep(document, { ...defaultResultsDeps(), loadLand: async () => [], now: b.now }, { weather: desktopWeather({
    storage: { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) } as unknown as Storage,
    budget: async () => "", consent: () => true, now: b.now, note: () => {}, request: b.request,
  }) });
  view.enter({ settings: { ...defaultSettings(b.now(), "UTC"), timingMode: "window", localEnd: "2026-12-19T12:00", ensemble: false, currents: false }, grid });
  await settled(() => !view.busy);
  const order = () => view.summary!.cards.map(card => [card.id, card.label, card.selected]);
  const before = order();
  assert.ok(before.length >= 2, "needs options to compare");
  [...view.querySelectorAll("button")].find(button => /Compare/.test(button.textContent!))!.dispatchEvent(new document.defaultView!.Event("click"));
  await settled(() => cells(view, "sail-fastest").length === before.length && !cells(view, "sail-fastest").includes("Calculating…"));
  for (const text of cells(view, "sail-fastest")) assert.match(text!, /^(\d+ h \d\d min|Unknown · )/);
  assert.deepEqual(order(), before);
  assert.deepEqual([...view.querySelectorAll(".wz-cmp-option")].map(el => el.getAttribute("data-option")), before.map(([id]) => id));
});