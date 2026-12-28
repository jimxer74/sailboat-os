import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { capabilityMargins, marginText, vesselLimits, type ExposureLeg } from "../src/voyage-capability-margins.ts";
import { buildCompareTable } from "../src/voyage-wizard-compare.ts";
import { renderCompareView } from "../src/voyage-wizard-compare-view.ts";
import { exposureLegs, type ResultCard } from "../src/voyage-wizard-results.ts";
import type { Route } from "../src/voyage-planner.ts";

// Synthetic fixture limits only. These are not HR38 capability.
const reviewed = { source: "synthetic limit sheet", review: "synthetic-reviewed", applicability: "fixture-only" };
const sustained = { ...reviewed, metric: "sustained", upper: 30, unit: "kn", frame: "true-wind-10m-sustained" };
const gust = { ...reviewed, metric: "gust", upper: 40, unit: "kn", frame: "true-wind-10m-preceding-hour-max" };
const hs = { ...reviewed, metric: "hs", upper: 4, unit: "m", frame: "significant-wave-height" };
const limits = [sustained, gust, hs];

const leaveUtc = "2026-12-15T08:00:00.000Z";
const at = (hours: number) => Date.parse(leaveUtc) + hours * 3600000;
const leg = (start: number, wind: number, wave: number, hours = 1): ExposureLeg => ({ start, end: start + hours, wind, wave });
const legs = [leg(8, 20, 2), leg(9, 22, 2.5)];
const gustHours = [{ end: at(1), kn: 28 }, { end: at(2), kn: 33 }];
const run = (patch: Partial<Parameters<typeof capabilityMargins>[0]> = {}, use: unknown = limits) => {
  const [wind, gusts, waves] = capabilityMargins({ legs, gustHours, leaveUtc, ...patch }, use);
  return { wind, gusts, waves };
};

test("production has no vessel limits: margins are unknown and the sampled peaks stay visible", () => {
  assert.deepEqual(vesselLimits, []);
  const rows = capabilityMargins({ legs, gustHours, leaveUtc });
  assert.deepEqual(rows.map(r => [r.status, r.margin, r.limit, r.peak]),
    [["unknown", undefined, undefined, 22], ["unknown", undefined, undefined, 33], ["unknown", undefined, undefined, 2.5]]);
  assert.equal(marginText(rows[0]), "Unknown · no verified vessel limit · sampled peak 22.0 kn");
});

test("margins use the worst leg; sampled gusts can never prove a positive margin", () => {
  const { wind, gusts, waves } = run();
  assert.deepEqual([wind.status, wind.margin, wind.complete], ["positive", 8, true]);
  assert.deepEqual([waves.status, waves.margin], ["positive", 1.5]);
  assert.deepEqual([gusts.status, gusts.complete, gusts.reason], ["unknown", false, "coverage incomplete"]);
  assert.equal(run({ legs: [leg(8, 30, 2)] }).wind.status, "at-limit");
  assert.equal(marginText(wind), "8.0 kn margin · synthetic limit 30 kn");
});

test("a known breach survives missing data in the same leg, other legs and other metrics", () => {
  const { wind, gusts, waves } = run({ legs: [leg(8, 34, NaN), leg(9, NaN, 2)], gustHours: undefined });
  assert.deepEqual([wind.status, wind.margin, wind.complete], ["exceeded", -4, false]);
  assert.equal(marginText(wind), "Exceeded by 4.0 kn · coverage incomplete · synthetic limit 30 kn");
  assert.deepEqual([waves.status, waves.reason], ["unknown", "coverage incomplete"]);
  assert.deepEqual([gusts.status, gusts.peak], ["unknown", undefined]);

  const gapped = run({ legs: [leg(8, 34, 2), leg(11, 20, 2)] });
  assert.deepEqual([gapped.wind.status, gapped.wind.complete, gapped.waves.status], ["exceeded", false, "unknown"]);
  const badTimes = run({ legs: [leg(8, 20, 2), { start: NaN, end: NaN, wind: 35, wave: 2 }] });
  assert.deepEqual([badTimes.wind.status, badTimes.wind.complete], ["exceeded", false]);
  assert.equal(run({ gustHours: [gustHours[0], { end: at(2), kn: 44 }] }).gusts.status, "exceeded");
});

test("missing and invalid samples are unknown, never zero", () => {
  for (const legsIn of [undefined, [], [leg(8, NaN, Infinity)], [leg(8, -1, -1)], [leg(8, 500, 90)]]) {
    const { wind, gusts, waves } = run({ legs: legsIn, gustHours: [] });
    for (const row of [wind, gusts, waves]) {
      assert.deepEqual([row.status, row.peak, row.margin], ["unknown", undefined, undefined]);
      assert.match(marginText(row), /no sampled value/);
    }
  }
  assert.equal(run({ gustHours: [{ end: at(1), kn: NaN }, { end: at(1.5), kn: 50 }] }).gusts.peak, undefined);
  assert.equal(run({ leaveUtc: "not a time" }).gusts.status, "unknown");
  assert.equal(run({ legs: [leg(8, 0, 0)] }).wind.margin, 30, "a sampled calm is real data");
});

test("runtime limit contract: malformed, conflicting or unreviewed records give unknown for that metric only", () => {
  for (const bad of [
    { ...sustained, upper: 0 }, { ...sustained, upper: -5 }, { ...sustained, upper: NaN }, { ...sustained, upper: "30" },
    { ...sustained, unit: "m/s" }, { ...sustained, frame: "apparent-wind" }, { ...sustained, source: "" },
    { ...sustained, review: "unreviewed" }, { ...sustained, applicability: "unknown" },
  ]) {
    const { wind, waves } = run({ legs: [leg(8, 34, 5)] }, [bad, hs]);
    assert.deepEqual([wind.status, wind.limit, wind.reason], ["unknown", undefined, "vessel limit record not usable"]);
    assert.equal(waves.status, "exceeded");
  }
  assert.equal(run({}, [sustained, { ...sustained, upper: 50 }]).wind.status, "unknown");
  for (const bad of [undefined, null, "30", {}, [null], Array(2), [{ metric: "period" }]])
    assert.ok(capabilityMargins({ legs, gustHours, leaveUtc }, bad).every(r => r.status === "unknown" && r.limit === undefined));
});

test("an hour only partly on passage cannot claim a breach but says the sample is over the limit", () => {
  const { gusts } = run({ leaveUtc: "2026-12-15T08:20:00.000Z", gustHours: [{ end: at(1), kn: 45 }, { end: at(2), kn: 30 }] });
  assert.deepEqual([gusts.status, gusts.peak, gusts.reason], ["unknown", 45, "sample over limit in an hour only partly on passage"]);
  const inside = run({ leaveUtc: "2026-12-15T08:20:00.000Z", gustHours: [{ end: at(1), kn: 30 }, { end: at(2), kn: 45 }] });
  assert.deepEqual([inside.gusts.status, inside.gusts.margin], ["exceeded", -5]);
  assert.equal(run({ gustHours: [{ end: at(0), kn: 60 }, { end: at(3), kn: 60 }] }).gusts.peak, undefined);
});

test("passages beyond the engine's 48 hour and 64 interval bounds still report a late breach", () => {
  const long = Array.from({ length: 200 }, (_, i) => leg(8 + i / 2, i === 190 ? 33 : 15, 1, .5));
  const hours = Array.from({ length: 100 }, (_, i) => ({ end: at(i + 1), kn: i === 97 ? 47 : 20 }));
  const { wind, gusts, waves } = run({ legs: long, gustHours: hours });
  assert.deepEqual([wind.status, wind.margin, wind.complete], ["exceeded", -3, true]);
  assert.deepEqual([gusts.status, gusts.margin], ["exceeded", -7]);
  assert.deepEqual([waves.status, waves.margin, waves.complete], ["positive", 3, true]);
  assert.equal(run({ legs: [leg(8, 33, 1, 60)] }).wind.status, "exceeded");
  const short = run({ legs: [leg(8, 20, 1), leg(9, 35, 1, .001), leg(9.001, 20, 1)] });
  assert.deepEqual([short.wind.status, short.wind.complete], ["exceeded", true]);
});

test("an unusable departure or leg time keeps later breaches and is never complete", () => {
  const { wind, gusts } = run({ legs: [{ start: NaN, end: 9, wind: 10, wave: 1 }, leg(9, 35, 1)] });
  assert.deepEqual([wind.status, wind.margin, wind.peak, wind.complete], ["exceeded", -5, 35, false]);
  assert.deepEqual([gusts.status, gusts.peak], ["unknown", 33]);
  const untimed = run({ legs: [{ start: NaN, end: 9, wind: 10, wave: 1 }], gustHours: [{ end: at(1), kn: 55 }] }).gusts;
  assert.deepEqual([untimed.status, untimed.peak, untimed.reason], ["unknown", 55, "sample over limit, passage timing unusable"]);
  // Out-of-order legs: an hour beyond the last leg's end is still in the peak.
  const disordered = run({ legs: [leg(8, 20, 1, 4), leg(9, 20, 1)], gustHours: [{ end: at(4), kn: 55 }] }).gusts;
  assert.deepEqual([disordered.status, disordered.peak, disordered.reason], ["unknown", 55, "sample over limit, passage timing unusable"]);
  for (const first of [{ start: NaN, end: NaN }, { start: 9, end: 8 }, { start: 8, end: Infinity }, undefined])
    assert.equal(run({ legs: [first && { ...first, wind: 10, wave: 1 }, leg(9, 35, 1)] as ExposureLeg[] }).wind.status, "exceeded");
  // Zero duration cannot be complete, alone or inside a passage.
  for (const legsIn of [[leg(8, 20, 1, 0)], [leg(8, 20, 1), leg(9, 20, 1, 0), leg(9, 20, 1)]]) {
    const row = run({ legs: legsIn }).wind;
    assert.deepEqual([row.status, row.complete, row.margin], ["unknown", false, undefined]);
  }
});

test("an unbounded passage stays cheap and keeps its samples without claiming completeness", () => {
  const started = performance.now();
  const { wind, waves } = run({ legs: [leg(8, 35, 1, 1e12), leg(8 + 1e12, 20, 1)] });
  assert.ok(performance.now() - started < 500);
  assert.deepEqual([wind.status, wind.margin, wind.complete], ["exceeded", -5, false]);
  assert.equal(waves.status, "unknown");
});

test("gust overlap is exact to the millisecond at both ends of the passage", () => {
  const second = 1 / 3600;
  const late = { legs: [leg(8, 20, 1, 1 + 30 * second)], gustHours: [{ end: at(1), kn: 20 }, { end: at(2), kn: 55 }] };
  assert.equal(run(late, []).gusts.peak, 55, "the last 30 seconds count without a limit too");
  assert.deepEqual([run(late).gusts.status, run(late).gusts.peak, run(late).gusts.reason],
    ["unknown", 55, "sample over limit in an hour only partly on passage"]);
  const early = { leaveUtc: "2026-12-15T07:59:30.000Z", legs: [leg(8, 20, 1, 1 + 30 * second)],
    gustHours: [{ end: at(0), kn: 55 }, { end: at(1), kn: 20 }] };
  assert.deepEqual([run(early).gusts.status, run(early).gusts.peak], ["unknown", 55]);
  // Exact boundaries: the hour on passage counts in full, its neighbours do not touch it.
  const exact = run({ legs: [leg(8, 20, 1)], gustHours: [{ end: at(0), kn: 60 }, { end: at(1), kn: 45 }, { end: at(2), kn: 60 }] }).gusts;
  assert.deepEqual([exact.status, exact.margin, exact.peak], ["exceeded", -5, 45]);
  // One millisecond short of the hour is only partly on passage.
  assert.equal(run({ legs: [leg(8, 20, 1, 1 - 1 / 3600000)], gustHours: [{ end: at(1), kn: 45 }] }).gusts.status, "unknown");
});

test("incomplete evidence never exposes a nonnegative margin, a breach keeps its negative one", () => {
  const { gusts } = run({ gustHours: [{ end: at(1), kn: 20 }, { end: at(2), kn: 35 }] });
  assert.deepEqual([gusts.status, gusts.margin, gusts.peak], ["unknown", undefined, 35]);
  assert.equal(run({ legs: [leg(8, 20, NaN), leg(9, NaN, 2)] }).wind.margin, undefined);
  assert.equal(run({ gustHours: [{ end: at(1), kn: 20 }, { end: at(2), kn: 43 }] }).gusts.margin, -3);
});

function card(id: string, patch: Partial<ResultCard> = {}): ResultCard {
  return { id, label: id, selected: id === "a", leaveUtc, arriveUtc: "2026-12-15T10:00:00.000Z", miles: 10, hours: 2, weatherUsed: true, ...patch };
}

test("Compare shows capability rows per option without changing order, other rows or inputs", () => {
  const cards = [
    card("a", { exposureLegs: [leg(8, 34, 2)], windowGusts: { coverage: "Sampled", peakKn: 38, hours: [{ end: at(1), kn: 38 }] } }),
    card("b", { exposureLegs: legs }), card("c"),
  ];
  const before = structuredClone(cards);
  const table = buildCompareTable(cards, limits);
  const text = (id: string) => table.rows.flatMap(r => r.id === id && r.kind === "metric" ? r.cells : []);
  assert.deepEqual(table.columns.map(c => c.id), ["a", "b", "c"]);
  assert.deepEqual(text("margin-sustained").map(c => [c.text.split(" · ")[0], !!c.breach]),
    [["Exceeded by 4.0 kn", true], ["8.0 kn margin", false], ["Unknown", false]]);
  assert.match(text("margin-gust")[0].text, /^Unknown · coverage incomplete · sampled peak 38\.0 kn/);
  assert.deepEqual(text("susceptibility").map(c => c.text), ["Unassessed", "Unassessed", "Unassessed"]);
  assert.ok(text("margin-sustained").every(c => c.fraction === undefined), "no bar implies a ranking");
  const others = (rows: typeof table.rows) => rows.filter(r => !/^(margin-|capability|susceptibility)/.test(r.id));
  assert.deepEqual(others(table.rows), others(buildCompareTable(cards).rows));
  assert.deepEqual(cards, before);
  assert.equal(buildCompareTable([card("t", { weatherUsed: false })]).rows.some(r => r.id === "capability"), false);
});

test("the Compare dialog renders unknown margins and says why by default", () => {
  const { document } = parseHTML("<body></body>");
  const view = renderCompareView(document as unknown as Document);
  view.setCards([card("a", { exposureLegs: legs }), card("b")]);
  view.show();
  const cells = [...view.querySelectorAll('[data-row="margin-sustained"] td')].map(td => td.textContent);
  assert.deepEqual(cells, ["Unknown · no verified vessel limit · sampled peak 22.0 kn", "Unknown · no verified vessel limit · no sampled value"]);
  assert.match(view.textContent!, /trip limits and are not used here/);
  assert.equal(view.querySelector(".wz-cmp-breach"), null);
});

test("route legs carry their forecast maxima unchanged", () => {
  const route = { legs: [{ start: 8, end: 9, wind: 21, wave: 1.5, course: 90 }] } as unknown as Route;
  assert.deepEqual(exposureLegs(route), [{ start: 8, end: 9, wind: 21, wave: 1.5 }]);
});
