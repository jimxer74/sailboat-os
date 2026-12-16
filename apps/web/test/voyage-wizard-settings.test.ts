import assert from "node:assert/strict";
import { test } from "node:test";
import type { Forecast } from "../src/ionian-forecast.ts";
import type { ScheduleRequest } from "../src/voyage-schedule.ts";
import { defaultSettings, describeSettings, engineSupport, instantToLocal, localToInstant, parseMinSailing, toEngineOptions, toScheduleRequest, utcMinute, validateSettings, zoneLabel, type Settings } from "../src/voyage-wizard-settings.ts";

const NOW = Date.UTC(2026, 11, 14, 10, 20); // 2026-12-14 10:20 UTC, 12:20 in Helsinki
const base = (patch: Partial<Settings> = {}): Settings => ({ ...defaultSettings(NOW, "UTC"), ...patch });

test("leave-anytime window validates length and requires weather routing", () => {
  assert.deepEqual(validateSettings(base({
    timingMode: "window", weather: true,
    local: "2026-12-15T08:00", localEnd: "2026-12-16T08:00",
  }), NOW), {});
  assert.match(validateSettings(base({
    timingMode: "window", weather: false,
    local: "2026-12-15T08:00", localEnd: "2026-12-16T08:00",
  }), NOW).time!, /weather routing/);
  assert.match(validateSettings(base({
    timingMode: "window", weather: true,
    local: "2026-12-15T08:00", localEnd: "2026-12-21T08:00",
  }), NOW).time!, /at most 5 days/);
  assert.match(validateSettings(base({
    timingMode: "window", weather: true,
    local: "2026-12-15T08:00", localEnd: "2026-12-15T08:00",
  }), NOW).time!, /Widen the window|Exact time/);
  const mapped = toEngineOptions(base({
    timingMode: "window", weather: true, currents: true,
    local: "2026-12-15T08:00", localEnd: "2026-12-16T08:00",
  }), { now: NOW, motorKn: 5 });
  assert.ok(mapped.ok);
  assert.equal(mapped.options.search, "window");
  assert.deepEqual(mapped.options.request.window, {
    earliest: { utc: "2026-12-15T08:00:00Z" },
    latest: { utc: "2026-12-16T08:00:00Z" },
  });
  assert.equal(mapped.options.request.stepMinutes, 60);
});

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

test("the default is departing at the next full hour, with weather routing and sailing fallback on", () => {
  const s = defaultSettings(NOW, "Europe/Helsinki");
  assert.equal(s.timingMode, "exact");
  assert.equal(s.timeKind, "depart");
  assert.equal(s.local, "2026-12-14T13:00", "11:00 UTC is 13:00 in Helsinki");
  assert.equal(s.localEnd, "2026-12-15T13:00", "suggested leave window end is +24 h");
  assert.equal(localToInstant(s.local, s.zone), Date.UTC(2026, 11, 14, 11));
  assert.equal(defaultSettings(Date.UTC(2026, 11, 14, 11, 0), "UTC").local, "2026-12-14T12:00", "on the hour it still moves to the next hour");
  assert.deepEqual([s.weather, s.ensemble, s.currents, s.turns, s.mode, s.minSailingKn], [true, true, true, true, "fallback", "3"]);
  assert.equal(s.maxWindKn, "25");
  assert.equal(s.maxWaveM, "2");
  assert.equal(s.minWavePeriodS, "4");
  assert.equal(s.noNightSailing, false);
  assert.equal(s.noNightArrival, false);
  assert.deepEqual(validateSettings(s, NOW), {});
});

test("time validation: valid, passed and impossible; far dates are allowed so advisories can run", () => {
  assert.deepEqual(validateSettings(base(), NOW), {});
  assert.match(validateSettings(base({ local: "2026-12-14T09:00" }), NOW).time!, /already passed/);
  assert.match(validateSettings(base({ timeKind: "arrive", local: "2026-12-14T09:00" }), NOW).time!, /arrival time has already passed/);
  assert.match(validateSettings(base({ local: "" }), NOW).time!, /Enter the departure/);
  assert.match(validateSettings(base({ local: "2027-03-28T03:30", zone: "Europe/Helsinki" }), NOW).time!, /not a valid time/);
  const far = "2026-12-25T12:00";
  assert.deepEqual(validateSettings(base({ local: far, weather: false }), NOW), {}, "weather off has no horizon");
  assert.deepEqual(validateSettings(base({ local: far, weather: true }), NOW), {},
    "no provisional four-day block: planWithAdvisories handles beyond-forecast after download");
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

test("mapping: depart at keeps the exact UTC minute with no rounding", () => {
  const m = toEngineOptions(base({ local: "2026-12-15T09:30" }), { now: NOW });
  assert.ok(m.ok);
  const o = m.options;
  assert.deepEqual(o.request.departure, { utc: "2026-12-15T09:30:00Z" });
  assert.equal(o.request.arrival, undefined);
  assert.equal(o.adjustments.length, 0);
  assert.equal(utcMinute(Date.UTC(2026, 11, 15, 9, 30)), "2026-12-15T09:30:00Z");
  // Entered in Helsinki, the engine still gets UTC minutes.
  const hel = toEngineOptions(base({ zone: "Europe/Helsinki", local: "2026-12-15T02:17" }), { now: NOW });
  assert.ok(hel.ok);
  assert.deepEqual(hel.options.request.departure, { utc: "2026-12-15T00:17:00Z" });
  const prior = toEngineOptions(base({ zone: "Europe/Helsinki", local: "2026-12-15T01:05" }), { now: NOW });
  assert.ok(prior.ok);
  assert.deepEqual(prior.options.request.departure, { utc: "2026-12-14T23:05:00Z" }, "01:05 in Helsinki is 23:05 UTC the day before");
});

test("mapping: arrive by plans backwards and does not need a departure window", () => {
  const s = base({ timeKind: "arrive", local: "2026-12-16T18:30" });
  const alone = toEngineOptions(s, { now: NOW });
  assert.ok(alone.ok);
  assert.deepEqual(alone.options.request.arrival, { utc: "2026-12-16T18:30:00Z" });
  assert.equal(alone.options.request.departure, undefined);
  assert.equal(alone.options.adjustments.length, 0);
  assert.ok(!alone.options.gaps.some(g => /departure window/.test(g.field)));
  assert.ok(!alone.options.gaps.some(g => /deadline/.test(g.message)));
});

test("mapping: weather routing off is an explicit mode and lists kept-but-unused options", () => {
  const off = toEngineOptions(base({
    weather: false, ensemble: true, currents: true, turns: true, mode: "sail", minSailingKn: "",
  }), { now: NOW });
  assert.ok(off.ok);
  assert.equal(off.options.request.weather, "off");
  assert.deepEqual(off.options.forecast, { needed: false, directional: false, includeCurrents: false, includeEnsemble: false, days: 5 });
  assert.equal(off.options.request.allowTurns, undefined);
  assert.ok(off.options.needed.includes("speed"));
  assert.deepEqual(off.options.ignored.map(i => i.field).sort(), [
    "maximum waves", "maximum wind", "minimum wave period", "ocean currents", "sailing only", "tacks and gybes", "wind ensemble",
  ]);
  assert.ok(!off.options.gaps.some(g => g.kind === "needs-engine"));
  const withSpeed = toEngineOptions(base({ weather: false, mode: "motor", minSailingKn: "" }), { now: NOW, motorKn: 5 });
  assert.ok(withSpeed.ok);
  assert.equal(withSpeed.options.request.speed, 5);
  assert.ok(!withSpeed.options.needed.includes("speed"));
});

test("mapping: weather routing on maps to forecast mode, propulsion draft and download flags", () => {
  const on = toEngineOptions(base({
    weather: true, ensemble: true, currents: true, turns: true, mode: "sail", minSailingKn: "",
  }), { now: NOW });
  assert.ok(on.ok);
  assert.equal(on.options.request.weather, "forecast");
  assert.deepEqual(on.options.forecast, { needed: true, directional: true, includeCurrents: true, includeEnsemble: true, days: 5 });
  assert.deepEqual(on.options.request.propulsion, { kind: "sail" });
  assert.equal(on.options.request.allowTurns, true);
  assert.equal(on.options.request.currents, true);
  assert.equal(on.options.request.windLimit, 25);
  assert.equal(on.options.request.waveLimit, 2);
  assert.deepEqual(on.options.needed.sort(), ["batch"]);
  assert.equal(on.options.request.minWavePeriodS, 4);
  assert.deepEqual(on.options.ignored, []);
  assert.ok(on.options.gaps.some(g => g.kind === "partial-engine" && /example polar/.test(g.message)));
  assert.ok(!on.options.gaps.some(g => g.kind === "needs-engine"));

  const some = toEngineOptions(base({ weather: true, ensemble: false, currents: true, turns: false, mode: "fallback", minSailingKn: "3" }), { now: NOW });
  assert.ok(some.ok);
  assert.deepEqual(some.options.request.propulsion, { kind: "fallback", minSailingKn: 3 });
  assert.equal(some.options.request.allowTurns, false);
  assert.ok(some.options.needed.includes("motorKn"));

  const withMotor = toEngineOptions(base({ weather: true, mode: "fallback", minSailingKn: "3" }), { now: NOW, motorKn: 6 });
  assert.ok(withMotor.ok);
  assert.deepEqual(withMotor.options.request.propulsion, { kind: "fallback", minSailingKn: 3, motorKn: 6 });
  assert.ok(!withMotor.options.needed.includes("motorKn"));

  const motor = toEngineOptions(base({ weather: true, turns: true, mode: "motor" }), { now: NOW });
  assert.ok(motor.ok);
  assert.deepEqual(motor.options.request.propulsion, { kind: "fixed" });
  assert.equal(motor.options.request.allowTurns, false);
  assert.ok(motor.options.ignored.map(i => i.field).includes("tacks and gybes"));

  const stray = toEngineOptions(base({ mode: "sail", minSailingKn: "4", weather: true }), { now: NOW });
  assert.ok(stray.ok && stray.options.ignored.some(i => i.field === "minimum sailing speed"));

  const night = toEngineOptions(base({
    weather: true, noNightSailing: true, noNightArrival: true, maxWindKn: "30", maxWaveM: "1.5", minWavePeriodS: "5",
  }), { now: NOW });
  assert.ok(night.ok);
  assert.equal(night.options.request.windLimit, 30);
  assert.equal(night.options.request.waveLimit, 1.5);
  assert.equal(night.options.request.minWavePeriodS, 5);
  assert.equal(night.options.request.noNightSailing, true);
  assert.equal(night.options.request.noNightArrival, true);
  const draft = toScheduleRequest(night.options, { motorKn: 5, batch: [{} as Forecast] });
  assert.ok(draft);
  assert.equal(draft.minWavePeriodS, 5);
  assert.equal(draft.noNightSailing, true);
  assert.equal(draft.noNightArrival, true);
});

test("mapping: invalid settings give errors and no engine options", () => {
  const bad = toEngineOptions(base({ mode: "fallback", minSailingKn: "" , local: "2020-01-01T00:00" }), { now: NOW });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.time && bad.errors.minSailingKn);
});

test("mapping never fetches, and a completed draft type-checks as ScheduleRequest", async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error("no network in step 2"); }) as typeof fetch;
  try {
    const m = toEngineOptions(base({
      local: "2026-12-15T08:17", weather: true, ensemble: true, currents: true, turns: false,
      mode: "fallback", minSailingKn: "3",
    }), { now: NOW });
    assert.ok(m.ok);
    assert.deepEqual(m.options.request.departure, { utc: "2026-12-15T08:17:00Z" });
    const batch = [{} as Forecast];
    const request = toScheduleRequest(m.options, { motorKn: 5, windLimit: 25, waveLimit: 2, batch });
    assert.ok(request);
    const typed: ScheduleRequest = request;
    assert.equal(typed.weather, "forecast");
    if (typed.weather === "forecast") {
      assert.deepEqual(typed.propulsion, { kind: "fallback", motorKn: 5, minSailingKn: 3 });
      assert.equal(typed.allowTurns, false);
      assert.equal(typed.currents, true);
    }
    const off = toEngineOptions(base({ local: "2026-12-15T08:17", weather: false, mode: "motor" }), { now: NOW });
    assert.ok(off.ok);
    const timed = toScheduleRequest(off.options, { speed: 5 });
    assert.ok(timed);
    assert.equal(timed.weather, "off");
    if (timed.weather === "off") assert.equal(timed.speed, 5);
  } finally { globalThis.fetch = real; }
  assert.equal(calls, 0);
});

test("the support table covers every option once and marks remaining gaps plainly", () => {
  const rows = Object.values(engineSupport);
  assert.equal(rows.length, 16);
  assert.deepEqual(Object.entries(engineSupport).filter(([, r]) => r.status === "missing").map(([k]) => k).sort(), []);
  assert.deepEqual(Object.entries(engineSupport).filter(([, r]) => r.status === "partial").map(([k]) => k).sort(), ["fallback", "sail"]);
  for (const r of rows.filter(r => r.status !== "supported")) assert.ok(r.short.length > 10, r.option + " needs a plain note");
  assert.equal(engineSupport.minSpeed.status, "supported");
  assert.equal(engineSupport.maxWind.status, "supported");
  assert.equal(engineSupport.maxWave.status, "supported");
  assert.equal(engineSupport.minPeriod.status, "supported");
  assert.equal(engineSupport.noNightSail.status, "supported");
  assert.equal(engineSupport.noNightArrive.status, "supported");
  assert.equal(engineSupport.weather.status, "supported");
  assert.equal(engineSupport.depart.status, "supported");
  assert.equal(engineSupport.arrive.status, "supported");
  assert.match(describeSettings(base({
    local: "2026-12-15T14:00", zone: "Europe/Helsinki", mode: "fallback", minSailingKn: "3",
    weather: true, ensemble: false, currents: true, turns: false,
  })),
    /Depart 2026-12-15 14:00 Europe\/Helsinki \(UTC\+02:00\) = 2026-12-15 12:00 UTC · Weather routing on, ocean currents · Sailing with motoring fallback below 3 kn · max wind 25 kn, max waves 2 m, min period 4 s/);
});

test("hard safety limits validate and map onto windLimit and waveLimit", () => {
  assert.match(validateSettings(base({ maxWindKn: "" }), NOW).maxWindKn!, /maximum wind/);
  assert.match(validateSettings(base({ maxWaveM: "0" }), NOW).maxWaveM!, /maximum waves/);
  assert.match(validateSettings(base({ minWavePeriodS: "99" }), NOW).minWavePeriodS!, /minimum wave period/);
  const mapped = toEngineOptions(base({ weather: true, maxWindKn: "18", maxWaveM: "1.2" }), { now: NOW });
  assert.ok(mapped.ok);
  assert.equal(mapped.options.request.windLimit, 18);
  assert.equal(mapped.options.request.waveLimit, 1.2);
});
