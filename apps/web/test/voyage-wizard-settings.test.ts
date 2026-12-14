import assert from "node:assert/strict";
import { test } from "node:test";
import { planTrip, type Trip } from "../src/voyage-planner.ts";
import type { Propulsion } from "../src/voyage-polar.ts";
import { defaultSettings, describeSettings, engineSupport, instantToLocal, localToInstant, parseMinSailing, toEngineOptions, validateSettings, zoneLabel, type Settings } from "../src/voyage-wizard-settings.ts";

const NOW = Date.UTC(2026, 11, 14, 10, 20); // 2026-12-14 10:20 UTC, 12:20 in Helsinki
const base = (patch: Partial<Settings> = {}): Settings => ({ ...defaultSettings(NOW, "UTC"), ...patch });

test("a wall-clock time in a zone names one instant, and the engine side is always UTC", () => {
  assert.equal(new Date(localToInstant("2026-12-15T14:00", "Europe/Helsinki")!).toISOString(), "2026-12-15T12:00:00.000Z");
  assert.equal(new Date(localToInstant("2027-07-01T14:00", "Europe/Helsinki")!).toISOString(), "2027-07-01T11:00:00.000Z", "summer time is UTC+3");
  assert.equal(new Date(localToInstant("2026-12-15T14:00", "UTC")!).toISOString(), "2026-12-15T14:00:00.000Z");
  assert.equal(instantToLocal(Date.UTC(2026, 11, 15, 12), "Europe/Helsinki"), "2026-12-15T14:00");
  assert.equal(instantToLocal(Date.UTC(2026, 11, 15, 0), "UTC"), "2026-12-15T00:00");
  // The hour skipped when clocks go forward does not exist, and so is refused rather than guessed.
  assert.equal(localToInstant("2027-03-28T03:30", "Europe/Helsinki"), undefined);
  assert.equal(localToInstant("2026-02-30T10:00", "UTC"), undefined);
  assert.equal(localToInstant("garbage", "UTC"), undefined);
  assert.equal(localToInstant("2026-12-15T14:00", "Not/AZone"), undefined);
  assert.equal(zoneLabel("Europe/Helsinki", Date.UTC(2026, 11, 15)), "Europe/Helsinki (UTC+02:00)");
  assert.equal(zoneLabel("UTC", NOW), "UTC");
});

test("the default is departing at the next full hour, with weather off and the engine's own speed model", () => {
  const s = defaultSettings(NOW, "Europe/Helsinki");
  assert.equal(s.timeKind, "depart");
  assert.equal(s.local, "2026-12-14T13:00", "11:00 UTC is 13:00 in Helsinki");
  assert.equal(localToInstant(s.local, s.zone), Date.UTC(2026, 11, 14, 11));
  assert.equal(defaultSettings(Date.UTC(2026, 11, 14, 11, 0), "UTC").local, "2026-12-14T12:00", "on the hour it still moves to the next hour");
  assert.deepEqual([s.weather, s.ensemble, s.currents, s.turns, s.mode, s.minSailingKn], [false, false, false, false, "motor", ""]);
  assert.deepEqual(validateSettings(s, NOW), {});
});

test("time validation: valid, passed, impossible, and beyond the weather horizon only when weather routing is on", () => {
  assert.deepEqual(validateSettings(base(), NOW), {});
  assert.match(validateSettings(base({ local: "2026-12-14T09:00" }), NOW).time!, /already passed/);
  assert.match(validateSettings(base({ timeKind: "arrive", local: "2026-12-14T09:00" }), NOW).time!, /arrival time has already passed/);
  assert.match(validateSettings(base({ local: "" }), NOW).time!, /Enter the departure/);
  assert.match(validateSettings(base({ local: "2027-03-28T03:30", zone: "Europe/Helsinki" }), NOW).time!, /not a valid time/);
  const far = "2026-12-25T12:00";
  assert.deepEqual(validateSettings(base({ local: far }), NOW), {}, "weather off has no horizon");
  assert.match(validateSettings(base({ local: far, weather: true }), NOW).time!, /about 4 days/);
});

test("minimum sailing speed: only checked for sailing with motoring fallback, required, positive and bounded", () => {
  for (const mode of ["motor", "sail"] as const) assert.deepEqual(validateSettings(base({ mode, minSailingKn: "nonsense" }), NOW), {}, mode + " never needs it");
  const fb = (minSailingKn: string) => validateSettings(base({ mode: "fallback", minSailingKn }), NOW).minSailingKn;
  assert.match(fb("")!, /Enter the speed/);
  assert.match(fb("  ")!, /Enter the speed/);
  assert.match(fb("abc")!, /number of knots/);
  assert.match(fb("0")!, /from 0.5 to 10/);
  assert.match(fb("-2")!, /from 0.5 to 10/);
  assert.match(fb("10.1")!, /from 0.5 to 10/);
  assert.equal(fb("0.5"), undefined);
  assert.equal(fb("10"), undefined);
  assert.equal(fb("3.5"), undefined);
  assert.equal(parseMinSailing("3.5"), 3.5);
  assert.equal(parseMinSailing(""), undefined);
  assert.equal(parseMinSailing("11"), undefined);
});

test("mapping: depart at is rounded up to a whole UTC hour and says so", () => {
  const m = toEngineOptions(base({ local: "2026-12-15T09:30" }), { now: NOW });
  assert.ok(m.ok);
  const o = m.options;
  assert.equal(o.date, "2026-12-15");
  assert.deepEqual(o.trip, { earliest: 10, latest: 10 });
  assert.equal(o.adjustments.length, 1);
  assert.deepEqual([o.adjustments[0].from, o.adjustments[0].to], ["2026-12-15 09:30", "2026-12-15 10:00"]);
  const exact = toEngineOptions(base({ local: "2026-12-15T09:00" }), { now: NOW });
  assert.ok(exact.ok && exact.options.adjustments.length === 0);
  // Rounding up across midnight moves the date as well, never the hour alone.
  const late = toEngineOptions(base({ local: "2026-12-15T23:30" }), { now: NOW });
  assert.ok(late.ok);
  assert.equal(late.options.date, "2026-12-16");
  assert.deepEqual(late.options.trip, { earliest: 0, latest: 0 });
  // Entered in Helsinki, the engine still gets UTC.
  const hel = toEngineOptions(base({ zone: "Europe/Helsinki", local: "2026-12-15T02:00" }), { now: NOW });
  assert.ok(hel.ok);
  assert.equal(hel.options.date, "2026-12-15");
  assert.equal(hel.options.trip.earliest, 0);
  const prior = toEngineOptions(base({ zone: "Europe/Helsinki", local: "2026-12-15T01:00" }), { now: NOW });
  assert.ok(prior.ok);
  assert.equal(prior.options.date, "2026-12-14", "01:00 in Helsinki is 23:00 UTC the day before");
  assert.equal(prior.options.trip.earliest, 23);
});

test("mapping: arrive by is a deadline that needs a departure window from a later step", () => {
  const s = base({ timeKind: "arrive", local: "2026-12-16T18:30" });
  const alone = toEngineOptions(s, { now: NOW });
  assert.ok(alone.ok);
  assert.equal(alone.options.trip.arriveBy, undefined);
  assert.ok(alone.options.gaps.some(g => g.kind === "later-step" && /departure window/.test(g.field)));
  assert.ok(alone.options.gaps.some(g => g.kind === "partial-engine" && /deadline/.test(g.message)));
  assert.deepEqual([alone.options.adjustments[0].from, alone.options.adjustments[0].to], ["2026-12-16 18:30", "2026-12-16 18:00"], "rounded down, never later than asked");
  const full = toEngineOptions(s, { now: NOW, departure: { date: "2026-12-15", earliest: 6, latest: 12 } });
  assert.ok(full.ok);
  assert.deepEqual(full.options.trip, { earliest: 6, latest: 12, arriveBy: 24 + 18 });
  assert.equal(full.options.date, "2026-12-15");
  // Too far from the departure date for the engine: reported as a gap, not clamped.
  const far = toEngineOptions(base({ timeKind: "arrive", local: "2026-12-30T10:00" }), { now: NOW, departure: { date: "2026-12-15", earliest: 6, latest: 12 } });
  assert.ok(far.ok);
  assert.equal(far.options.trip.arriveBy, undefined);
  assert.ok(far.options.gaps.some(g => /four UTC dates/.test(g.message)));
});

test("mapping: weather routing off passes no forecast flags and lists what it kept but did not use", () => {
  const off = toEngineOptions(base({ weather: false, ensemble: true, currents: true, turns: true, mode: "sail" }), { now: NOW });
  assert.ok(off.ok);
  assert.deepEqual(off.options.forecast, { needed: false, directional: false, includeCurrents: false, includeEnsemble: false, days: 5 });
  assert.equal(off.options.allowTurns, false);
  assert.deepEqual(off.options.ignored.map(i => i.field).sort(), ["ocean currents", "tacks and gybes", "wind ensemble"]);
  assert.ok(off.options.gaps.some(g => g.kind === "needs-engine" && g.field === "weather routing"));
});

test("mapping: weather routing on maps to the engine's download flags, propulsion and tacks", () => {
  const on = toEngineOptions(base({ weather: true, ensemble: true, currents: true, turns: true, mode: "sail" }), { now: NOW });
  assert.ok(on.ok);
  assert.deepEqual(on.options.forecast, { needed: true, directional: true, includeCurrents: true, includeEnsemble: true, days: 5 });
  assert.equal(on.options.propulsion, "sail");
  assert.equal(on.options.allowTurns, true);
  assert.deepEqual(on.options.ignored, []);
  const some = toEngineOptions(base({ weather: true, ensemble: false, currents: true, turns: false, mode: "fallback", minSailingKn: "3" }), { now: NOW });
  assert.ok(some.ok);
  assert.deepEqual([some.options.forecast.includeEnsemble, some.options.forecast.includeCurrents, some.options.allowTurns, some.options.propulsion], [false, true, false, "fallback"]);
  assert.equal(some.options.minSailingKn, 3);
  assert.ok(some.options.gaps.some(g => g.kind === "needs-engine" && /minimum sailing speed/.test(g.field)), "the threshold is stored but the engine cannot use it yet");
  const motor = toEngineOptions(base({ weather: true, turns: true, mode: "motor" }), { now: NOW });
  assert.ok(motor.ok);
  assert.equal(motor.options.propulsion, "fixed");
  assert.equal(motor.options.allowTurns, false);
  assert.deepEqual(motor.options.ignored.map(i => i.field), ["tacks and gybes"]);
  assert.equal(motor.options.minSailingKn, undefined);
  const stray = toEngineOptions(base({ mode: "sail", minSailingKn: "4" }), { now: NOW });
  assert.ok(stray.ok && stray.options.ignored.some(i => i.field === "minimum sailing speed"));
});

test("mapping: invalid settings give errors and no engine options", () => {
  const bad = toEngineOptions(base({ mode: "fallback", minSailingKn: "" , local: "2020-01-01T00:00" }), { now: NOW });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.time && bad.errors.minSailingKn);
});

test("mapping never fetches, and its output is valid input for the engine's own types", async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("no network in step 2"); }) as typeof fetch;
  try {
    const m = toEngineOptions(base({ local: "2026-12-15T08:00", weather: true, ensemble: true, currents: true, mode: "fallback", minSailingKn: "3" }), { now: NOW });
    assert.ok(m.ok);
    const propulsion: Propulsion = m.options.propulsion;
    const partial: Partial<Trip> = m.options.trip;
    const trip: Trip = { speed: 5, windLimit: 25, waveLimit: 2, earliest: 8, latest: 8, arriveBy: 23, ...partial };
    // planTrip accepts it. No forecast is passed, so this uses only the bench example weather and is not a result for the user.
    const plan = planTrip(trip, 120, undefined, propulsion, m.options.allowTurns);
    assert.ok(Array.isArray(plan.options));
  } finally { globalThis.fetch = real; }
  assert.equal(calls, 0);
});

test("the support table covers every option once and marks gaps plainly", () => {
  const rows = Object.values(engineSupport);
  assert.equal(rows.length, 10);
  assert.deepEqual(Object.entries(engineSupport).filter(([, r]) => r.status === "missing").map(([k]) => k).sort(), ["minSpeed", "weather"]);
  assert.deepEqual(Object.entries(engineSupport).filter(([, r]) => r.status === "partial").map(([k]) => k).sort(), ["arrive", "depart", "fallback", "sail"]);
  for (const r of rows.filter(r => r.status !== "supported")) assert.ok(r.short.length > 10, r.option + " needs a plain note");
  assert.match(engineSupport.minSpeed.short, /Needs engine support \(requested\)/);
  assert.match(describeSettings(base({ local: "2026-12-15T14:00", zone: "Europe/Helsinki", mode: "fallback", minSailingKn: "3", weather: true, currents: true })),
    /Depart 2026-12-15 14:00 Europe\/Helsinki \(UTC\+02:00\) = 2026-12-15 12:00 UTC · Weather routing on, ocean currents · Sailing with motoring fallback below 3 kn/);
});
