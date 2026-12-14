import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { cacheAge, downloadBatch, hour, parseBatch } from "../src/ionian-forecast.ts";
import { compareMembers, ensembleFields, rankEnsemble } from "../src/voyage-ensemble.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";
import { forecastField, plannerPoints } from "../src/voyage-weather.ts";
import { exampleComfort } from "../src/voyage-comfort.ts";

const start = Date.UTC(2026, 11, 14);
const day = start + 24 * hour;
const trip = { earliest: 6, latest: 6, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };
const request: typeof fetch = async input => {
  const url = String(input);
  const ensemble = url.includes("ensemble-api.");
  if (ensemble) assert.match(url, /wind_speed_10m,wind_direction_10m&wind_speed_unit=kn&models=icon_eu/);
  const time = Array.from({ length: 48 }, (_, h) => (start + h * hour) / 1000);
  return Response.json(plannerPoints.map((point, index) => {
    const hourly: Record<string, (number | null)[]> = { time };
    const hourly_units: Record<string, string> = { time: "unixtime" };
    function add(name: string, unit: string, value: number | null) {
      hourly_units[name] = unit;
      hourly[name] = time.map(() => value);
    }
    if (url.includes("wave_height")) {
      add("wave_height", "m", .6);
      add("wave_direction", "°", 150);
      add("wave_period", "s", 6);
    } else {
      for (let id = ensemble ? 39 : 0; id >= 0; id--) {
        const suffix = id ? "_member" + String(id).padStart(2, "0") : "";
        add("wind_direction_10m" + suffix, "°", 210 + id);
        add("wind_speed_10m" + suffix, "kn", id === 39 ? null : id === 38 ? 27 : 10 + index / 100 + id / 10);
      }
    }
    return { ...point, location_id: index || undefined, utc_offset_seconds: 0, hourly, hourly_units };
  }).reverse());
};

test("40 wind members keep their location, direction and identifier through offline reload", async () => {
  const { serialized } = await downloadBatch(plannerPoints, request, () => start, true, false, true);
  const batch = parseBatch(JSON.parse(serialized), plannerPoints, true);
  const fields = ensembleFields(batch, day, start);
  assert.equal(fields.length, 40);
  assert.equal(fields[0](0, 4, 6)?.wind, 10.01);
  assert.equal(fields[7](0, 4, 6)?.windFrom, 217);
  assert.equal(fields[7](12, 4, 6)?.windFrom, 217);
  assert.equal(fields[7](12, 4, 6)?.wind, 10.19 + .7);
  assert.equal(fields[39](0, 4, 6), null);
  assert.throws(() => ensembleFields(batch, day, start + cacheAge), /expired/);
  const plan = planTrip(trip, 120, forecastField(batch, day, start), "fixed", false, undefined, exampleComfort);
  const check = compareMembers(plan.preferred, plan.replay, fields);
  assert.deepEqual([check.total, check.met, check.failed, check.unknown], [40, 38, 1, 1]);
  assert.equal(check.failures.get("Wind limit"), 1);
  assert.equal(check.withinPreferences, 38);
  assert.equal(check.arrival?.median, plan.preferred.arrival);
  assert.ok(check.wind!.high < trip.windLimit);
  assert.equal(compareMembers(plan.preferred, plan.replay, [fields[38], fields[39]]).arrival, undefined);
});

test("bad sources, units and missing member columns invalidate a saved ensemble", async () => {
  const { serialized } = await downloadBatch(plannerPoints, request, () => start, true, false, true);
  const raw = JSON.parse(serialized);
  assert.throws(() => parseBatch({ ...raw, ensembleSource: raw.windSource }, plannerPoints, true), /ensemble source/);
  const location = raw.ensemble[0];
  location.hourly_units.wind_speed_10m_member19 = "m/s";
  assert.throws(() => parseBatch(raw, plannerPoints, true), /format/);
  location.hourly_units.wind_speed_10m_member19 = "kn";
  delete location.hourly.wind_direction_10m_member32;
  assert.throws(() => parseBatch(raw, plannerPoints, true), /format/);
});

test("ensemble arrivals use each member's sailing speed and omit failed runs from the median", () => {
  const field = (wind: number) => () => ({ wind, windFrom: 230, wave: .3, waveFrom: 120, period: 7 });
  const plan = planTrip(trip, 120, field(12), "sail");
  const check = compareMembers(plan.preferred, plan.replay, [field(12), field(9), field(27)]);
  assert.equal(check.met, 2);
  assert.equal(check.arrival!.low, plan.preferred.arrival);
  assert.ok(check.arrival!.high > check.arrival!.low);
  assert.equal(check.arrival!.median, (check.arrival!.high + check.arrival!.low) / 2);
});

const calm = () => ({ wind: 10, windFrom: 230, wave: .3, waveFrom: 120, period: 7 });
const windowTrip = { ...trip, latest: 8 };

test("ranking can restore a dominated departure but cannot exceed the arrival allowance", () => {
  const plan = planTrip(windowTrip, 120, calm);
  const members = Array.from({ length: 40 }, () => (_r: number, _l: number, t: number) =>
    ({ ...calm(), wind: t < 7 ? 30 : 10 }));
  const ranked = rankEnsemble(plan, members, true);
  assert.equal(plan.preferred.departure, 6);
  assert.equal(ranked.choice?.departure, 7);
  assert.equal(plan.options.some(o => o.route === ranked.choice), false);
  assert.equal(ranked.options.filter(o => o.route === ranked.choice).length, 1);
  assert.equal(ranked.options[0].route, ranked.choice);
  assert.equal(ranked.comparisons[0].withinAllowance, 40);
  assert.equal(ranked.comparisons[1].met, 0);
  assert.deepEqual(rankEnsemble(plan, members, false).options, plan.options);
  assert.equal(rankEnsemble(planTrip(windowTrip, 0, calm), members, true).choice, undefined);
  assert.equal(rankEnsemble(plan, [calm], true).choice, plan.preferred);
  assert.equal(rankEnsemble(plan, [() => null], true).choice, undefined);
});

test("arrival allowance breaks ties even when both routes meet the hard deadline", () => {
  const plan = planTrip(trip, 120, calm, "sail");
  const ranked = rankEnsemble(plan, [(_r, lane) => ({ ...calm(), wind: lane >= 3 ? 5 : 16 })], true);
  const original = ranked.comparisons[ranked.options.findIndex(o => o.route === plan.preferred)];
  assert.equal(original.met, 1);
  assert.equal(original.withinAllowance, 0);
  assert.equal(ranked.comparisons[0].withinAllowance, 1);
  assert.notEqual(ranked.choice, plan.preferred);
});

test("crew preferences break equal completion counts", () => {
  const plan = planTrip(windowTrip, 120, calm, "fixed", false, undefined, exampleComfort);
  const ranked = rankEnsemble(plan, [(_r, _l, t) => t < 7 ? { ...calm(), wave: .8, period: 3 } : calm()], true);
  assert.equal(plan.preferred.departure, 6);
  assert.equal(ranked.choice?.departure, 7);
  assert.ok(ranked.comparisons.every(c => c.met === 1));
});

test("ensemble comparison is opt-in and does not fetch again on recalculation or simulation", async () => {
  const { document, Event } = parseHTML("<html></html>");
  let calls = 0;
  const view = plannerView(document, url => { calls++; return request(url); }, () => start);
  const box = view.querySelector<HTMLInputElement>('[name="planner-ensemble"]')!;
  box.checked = true;
  box.dispatchEvent(new Event("change"));
  assert.equal(calls, 0);
  assert.equal(view.querySelector(".voyage-ensemble"), null);
  view.querySelector<HTMLButtonElement>(".refresh")!.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 3);
  assert.match(view.querySelector(".voyage-ensemble")!.textContent!, /38\/40 met limits \(95%\) · 1 failed · 1 unknown/);
  assert.ok(view.querySelector(".voyage-stress"));
  const robust = view.querySelector<HTMLInputElement>('[name="planner-robust"]')!;
  robust.checked = true;
  robust.dispatchEvent(new Event("change"));
  assert.match(view.querySelector(".planner-status")!.textContent!, /Wind ensemble compared/);
  assert.match(view.querySelector(".planner-options .selected")!.textContent!, /Wind ensemble choice/);
  view.querySelector("form")!.dispatchEvent(new Event("submit"));
  view.querySelector<HTMLButtonElement>(".simulate")!.click();
  assert.doesNotMatch(view.textContent!, /Wind ensemble choice/);
  assert.equal(view.querySelector(".voyage-ensemble"), null);
  assert.equal(calls, 3);
});
