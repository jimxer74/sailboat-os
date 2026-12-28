import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { buildCompareTable, canCompareOptions } from "../src/voyage-wizard-compare.ts";
import { renderCompareView } from "../src/voyage-wizard-compare-view.ts";
import type { ResultCard } from "../src/voyage-wizard-results.ts";

function card(partial: Partial<ResultCard> & Pick<ResultCard, "id" | "label">): ResultCard {
  return {
    selected: false,
    leaveUtc: "2026-12-15T08:00:00.000Z",
    arriveUtc: "2026-12-15T14:00:00.000Z",
    miles: 28,
    hours: 6,
    weatherUsed: true,
    ...partial,
  };
}

test("compare table columns are options and rows cover card measures with coloured bars", () => {
  const cards = [
    card({
      id: "a", label: "Earliest arrival", selected: true,
      mix: { closeH: 2, beamH: 2, downwindH: 1, motorH: 1, totalH: 6 },
      waves: { headH: 1, beamH: 2, quarterH: 2, followH: 1, totalH: 6, peakWaveM: 1.4, minPeriodS: 5 },
      waveHeights: { calmH: 0, slightH: 2, moderateH: 3, roughH: 1, highH: 0, totalH: 6, peakWaveM: 1.4, maxSteepnessPct: 2.1 },
      winds: { lightH: 0, moderateH: 4, strongH: 2, galeH: 0, totalH: 6, peakWindKn: 22 },
      currents: { headH: 2, tailH: 3, crossH: 1, totalH: 6, maxCurrentKn: 0.8, maxOpposingKn: 0.4 },
      comfort: { status: "scored", score: 3, coverage: 0.92, penalty: 3.1, drivers: ["2 h steep head seas"], missing: { gusts: true } },
      peakWind: 22, peakWave: 1.4,
    }),
    card({
      id: "b", label: "Lower wave exposure",
      miles: 30, hours: 7, motorHours: 2,
      leaveUtc: "2026-12-15T08:00:00.000Z",
      arriveUtc: "2026-12-15T15:00:00.000Z",
      mix: { closeH: 1, beamH: 3, downwindH: 2, motorH: 1, totalH: 7 },
      waves: { headH: 0, beamH: 1, quarterH: 2, followH: 4, totalH: 7, peakWaveM: 0.9, minPeriodS: 7 },
      waveHeights: { calmH: 1, slightH: 4, moderateH: 2, roughH: 0, highH: 0, totalH: 7, peakWaveM: 0.9, maxSteepnessPct: 1.2 },
      winds: { lightH: 2, moderateH: 5, strongH: 0, galeH: 0, totalH: 7, peakWindKn: 16 },
      currents: { headH: 1, tailH: 4, crossH: 2, totalH: 7, maxCurrentKn: 0.5 },
      comfort: { status: "scored", score: 4, coverage: 0.95, penalty: 1.8, drivers: ["4 h following seas"], missing: { gusts: true } },
      peakWind: 16, peakWave: 0.9,
    }),
  ];
  assert.equal(canCompareOptions(cards), true);
  assert.equal(canCompareOptions(cards.slice(0, 1)), false);

  const table = buildCompareTable(cards);
  assert.deepEqual(table.columns.map(c => c.label), ["Earliest arrival", "Lower wave exposure"]);
  assert.equal(table.columns[0].selected, true);

  const ids = table.rows.map(r => r.id);
  assert.ok(ids.includes("passage"));
  assert.ok(ids.includes("underway"));
  assert.ok(ids.includes("comfort"));
  assert.ok(ids.includes("comfort-score"));
  assert.ok(ids.includes("sail"));
  assert.ok(ids.includes("sail-closeH"));
  assert.ok(ids.includes("waves"));
  assert.equal(table.rows.find(r => r.id === "waves")?.label, "Wave direction");
  const comfortScore = table.rows.find(r => r.kind === "metric" && r.id === "comfort-score");
  assert.ok(comfortScore && comfortScore.kind === "metric");
  assert.equal(comfortScore.cells[0].text, "3");
  assert.equal(comfortScore.cells[1].text, "4");
  assert.equal(comfortScore.cells[1].fraction, 1);
  assert.ok(ids.includes("wave-period"));
  assert.ok(ids.includes("waveHeight"));
  assert.equal(table.rows.find(r => r.id === "waveHeight")?.label, "Wave height");
  assert.ok(ids.includes("peak-wave"));
  assert.ok(ids.includes("max-steep"));
  assert.ok(ids.includes("wind"));
  assert.ok(ids.includes("peak-wind"));
  assert.ok(ids.includes("current"));
  assert.ok(ids.includes("max-current"));
  assert.ok(ids.includes("max-oppose"));

  const close = table.rows.find(r => r.kind === "metric" && r.id === "sail-closeH");
  assert.ok(close && close.kind === "metric");
  assert.equal(close.cells[0].cls, "wz-mix-red");
  assert.equal(close.cells[0].text, "33%");
  assert.equal(close.cells[0].fraction, 2 / 6, "bar matches that option’s share, not the cross-option max");
  assert.equal(close.cells[1].text, "14%");
  assert.equal(close.cells[1].fraction, 1 / 7);

  const peakWave = table.rows.find(r => r.kind === "metric" && r.id === "peak-wave");
  assert.ok(peakWave && peakWave.kind === "metric");
  assert.equal(peakWave.cells[0].text, "1.4 m");
  assert.equal(peakWave.cells[1].text, "0.9 m");
  assert.equal(peakWave.cells[0].fraction, 1);

  const slight = table.rows.find(r => r.kind === "metric" && r.id === "waveHeight-slightH");
  assert.ok(slight && slight.kind === "metric");
  assert.equal(slight.cells[0].cls, "wz-mix-yellow");
  assert.equal(slight.cells[0].text, "33%");
  assert.equal(slight.cells[0].fraction, 2 / 6);

  const steep = table.rows.find(r => r.kind === "metric" && r.id === "max-steep");
  assert.ok(steep && steep.kind === "metric");
  assert.equal(steep.cells[0].text, "2.1%");
  assert.equal(steep.cells[1].text, "1.2%");
});

test("compare view opens a table and selecting a column notifies listeners", () => {
  const { document } = parseHTML("<html></html>");
  const view = renderCompareView(document);
  document.body.append(view);
  let selected = "";
  let closed = 0;
  view.onSelect(id => { selected = id; });
  view.onClose(() => { closed++; });

  view.setCards([
    card({ id: "opt-0", label: "A", selected: true, mix: { closeH: 3, beamH: 1, downwindH: 0, motorH: 0, totalH: 4 } }),
    card({ id: "opt-1", label: "B", mix: { closeH: 1, beamH: 3, downwindH: 0, motorH: 0, totalH: 4 } }),
  ]);
  assert.equal(view.open, false);
  view.show();
  assert.equal(view.open, true);
  assert.equal(view.hidden, false);
  assert.ok(view.querySelector(".wz-cmp-table"));
  assert.equal(view.querySelectorAll(".wz-cmp-option").length, 2);
  assert.ok(view.querySelector(".wz-cmp-bar-fill.wz-mix-red"));
  assert.ok(view.querySelector("thead .wz-cmp-sticky"));
  assert.ok(view.querySelectorAll("tbody .wz-cmp-sticky").length >= 2);

  view.querySelectorAll<HTMLButtonElement>(".wz-cmp-option")[1].click();
  assert.equal(selected, "opt-1");

  view.querySelector<HTMLButtonElement>(".wz-cmp-close")!.click();
  assert.equal(view.open, false);
  assert.equal(closed, 1);
});

// ---- E01: per-option stress-test / ensemble summary ------------------------------------------

test("compare: a Weather tests section lists stress counts per option, with a robustness fill bar", () => {
  const cards: ResultCard[] = [
    card({
      id: "a", label: "Preferred", selected: true,
      uncertainty: { stress: { total: 6, met: 6, failed: 0, unknown: 0 } },
    }),
    card({
      id: "b", label: "More robust",
      uncertainty: { stress: { total: 6, met: 4, failed: 1, unknown: 1 } },
    }),
  ];
  const table = buildCompareTable(cards);
  const ids = table.rows.map(r => r.id);
  assert.ok(ids.includes("weather-tests"), "section header is present");
  assert.ok(ids.includes("stress"), "stress scenarios row is present");
  assert.ok(!ids.includes("ensemble"), "wind-members row is skipped when no card has ensemble");

  const stress = table.rows.find(r => r.id === "stress");
  assert.ok(stress && stress.kind === "metric");
  assert.equal(stress.cells[0].text, "6 met of 6");
  assert.equal(stress.cells[1].text, "4 met · 1 failed · 1 unknown of 6");
  // Fill bar reflects robustness (met/total), not failure counts.
  assert.ok(stress.cells[0].fraction !== undefined && Math.abs(stress.cells[0].fraction - 1) < 1e-9);
  assert.ok(stress.cells[1].fraction !== undefined && Math.abs(stress.cells[1].fraction - (4 / 6)) < 1e-9);
});

test("compare: a Wind members row appears only when at least one option carries ensemble evidence", () => {
  const cards: ResultCard[] = [
    card({
      id: "a", label: "Preferred", selected: true,
      uncertainty: {
        stress: { total: 6, met: 6, failed: 0, unknown: 0 },
        ensemble: { total: 40, met: 32, failed: 5, unknown: 3 },
      },
    }),
    card({
      id: "b", label: "More robust",
      // No ensemble on this card: the row must still render for comparison and show — .
      uncertainty: { stress: { total: 6, met: 5, failed: 0, unknown: 1 } },
    }),
  ];
  const table = buildCompareTable(cards);
  const ensemble = table.rows.find(r => r.id === "ensemble");
  assert.ok(ensemble && ensemble.kind === "metric");
  assert.equal(ensemble.cells[0].text, "32 met · 5 failed · 3 unknown of 40");
  assert.equal(ensemble.cells[1].text, "—");
});

test("compare: the Weather tests section is omitted when no card carries uncertainty", () => {
  const cards: ResultCard[] = [
    card({ id: "a", label: "Earliest arrival", selected: true }),
    card({ id: "b", label: "Lower wave exposure" }),
  ];
  const table = buildCompareTable(cards);
  const ids = table.rows.map(r => r.id);
  assert.ok(!ids.includes("weather-tests"));
  assert.ok(!ids.includes("stress"));
  assert.ok(!ids.includes("ensemble"));
});

test("compare: a stress count of zero total renders as — and never as a reassuring 0 met", () => {
  const cards: ResultCard[] = [
    card({
      id: "a", label: "Preferred", selected: true,
      uncertainty: { stress: { total: 0, met: 0, failed: 0, unknown: 0 } },
    }),
    card({ id: "b", label: "More robust" }),
  ];
  const table = buildCompareTable(cards);
  const stress = table.rows.find(r => r.id === "stress");
  assert.ok(stress && stress.kind === "metric");
  assert.equal(stress.cells[0].text, "—");
  assert.equal(stress.cells[0].fraction, undefined, "no fill bar for empty evidence");
});
