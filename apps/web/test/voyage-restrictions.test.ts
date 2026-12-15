import { highlights } from "../src/voyage-options.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { planPassage, ScheduleError } from "../src/voyage-schedule.ts";
import { planWithAdvisories } from "../src/voyage-advisory.ts";
import { daylight, daylightLeg } from "../src/voyage-restrictions.ts";
import { compareDepartures } from "../src/voyage-window.ts";
import { samplingPoints } from "../src/voyage-weather.ts";

const now = Date.UTC(2026, 11, 15);
const at = (hours: number) => ({ utc: new Date(now + hours * hour).toISOString() });
const a = { latitude: 38.93, longitude: 20.68 };
const grid = corridor(a, { latitude: 38.98, longitude: 20.63 });
async function forecast(height: number, period: number) {
  const values = (v: number) => new Map(Array.from({ length: 48 }, (_, i) => [now + hour * i, v]));
  const batch = samplingPoints((await grid).position).map(p => ({
    retrieved: now, wind: { ...p, values: values(12), direction: values(270) },
    waves: { ...p, values: values(height), period: values(period), direction: values(300) },
  }));
  return { now, weather: "forecast" as const, windLimit: 25, waveLimit: 2, minWavePeriodS: 4, batch,
    propulsion: { kind: "fixed" as const, motorKn: 5 } };
}

test("period minimum applies at the height limit, including in replay and advisory searches", async () => {
  const departure = at(10);
  for (const [h, p] of [[1.99, 2], [2, 4]]) {
    const out = await planPassage(await grid, { ...await forecast(h, p), departure });
    assert.ok(out.weatherUsed);
  }
  const short = { ...await forecast(2, 3.99), departure };
  await assert.rejects(planPassage(await grid, short), e => e instanceof ScheduleError && !!e.reasons?.includes("period"));
  const estimate = await planWithAdvisories(await grid, short);
  assert.ok("advisory" in estimate && estimate.advisory === "estimate" && estimate.violations.includes("period"));
  const out = await planPassage(await grid, { ...await forecast(1.5, 3), departure });
  assert.ok(out.weatherUsed);
  assert.ok(out.assess()[0].uncertainty.stress.issues.some(i => i.reason === "period"));
});

test("sun position follows UTC and longitude and catches darkness between daylight endpoints", () => {
  assert.ok(daylight(a, now + 10 * hour));
  assert.ok(!daylight(a, now + 22 * hour));
  assert.ok(!daylight({ latitude: 0, longitude: -160 }, now + 10 * hour));
  assert.ok(!daylightLeg(a, a, now + 10 * hour, now + 34 * hour));
  assert.ok(daylight({ latitude: 75, longitude: 0 }, Date.UTC(2028, 5, 21)));
  assert.ok(!daylight({ latitude: 75, longitude: 0 }, now + 12 * hour));
});

test("arrival-only allows a predawn departure, no night sailing rules it out even under motor", async () => {
  const request = { ...await forecast(.5, 6), departure: at(5.5) };
  for (const input of [request, { weather: "off" as const, speed: 5, now, departure: request.departure }]) {
    const arrival = await planPassage(await grid, { ...input, noNightArrival: true });
    assert.ok(daylight((await grid).route.at(-1)!.position, Date.parse(arrival.arrivalUtc)));
    await assert.rejects(planPassage(await grid, { ...input, noNightSailing: true }), { code: "no-passage" });
    await assert.rejects(planPassage(await grid, { ...input, departure: at(15), noNightArrival: true }), { code: "no-passage" });
  }
});

test("a window finds compliant daylight after short-period waves and keeps exact and window labels consistent", async () => {
  const input = { ...await forecast(2, 4), noNightArrival: true, noNightSailing: true };
  for (const f of input.batch) f.waves.period.set(now + 7 * hour, 3);
  const out = await compareDepartures(await grid, { ...input, window: { earliest: at(4), latest: at(16) }, stepMinutes: 60 });
  assert.ok(out.status === "compared");
  assert.ok(out.slots[0].reasons?.includes("night"));
  assert.ok(out.slots[3].reasons?.includes("period"));
  assert.equal(out.feasibleWindows[0].firstUtc, at(8).utc);
  assert.ok(out.slots.at(-1)?.reasons?.includes("night"));
  const exact = await planPassage(await grid, { ...input, departure: at(8) });
  assert.ok(exact.weatherUsed);
  const single = await compareDepartures(await grid, { ...input, window: { earliest: at(8), latest: at(8) } });
  assert.ok(single.status === "compared");
  assert.deepEqual(exact.highlights().map(h => h.labels), single.highlights.map(h => h.labels));
  assert.ok(out.highlights[0].labels.includes("Recommended"));
});

test("coarse midnight samples trigger an additional daylight search inside the window", async () => {
  const out = await compareDepartures(await grid, { ...await forecast(.5, 6), noNightSailing: true,
    window: { earliest: at(0), latest: at(24) }, stepMinutes: 1440 });
  assert.ok(out.status === "compared");
  assert.deepEqual(out.slots.map(s => s.status), ["no-passage", "available", "no-passage"]);
  assert.ok(daylight(a, Date.parse(out.preferred.departureUtc)));
});

test("group shared winners and suppress trivial motor savings without dropping the full list", async () => {
  const result = await planPassage(await grid, { ...await forecast(.5, 6), departure: at(8) });
  assert.ok(result.weatherUsed);
  const base = { departureUtc: at(8).utc, arrivalUtc: at(9).utc, route: { ...result.route, motorHours: 1 } };
  const small = { ...base, route: { ...base.route, motorHours: .95 } };
  const later = { ...base, departureUtc: at(10).utc, arrivalUtc: at(11).utc,
    route: { ...base.route, motorHours: .5, peakWind: 8, headwind: 0 } };
  const first = highlights([base, small], base, undefined, true, at(10).utc);
  assert.equal(first.length, 1);
  const shared = { ...small, arrivalUtc: at(8.95).utc, route: { ...small.route, turns: 0 } };
  const bendy = { ...base, route: { ...base.route, turns: 3 } };
  const grouped = highlights([bendy, shared], bendy, undefined, true, at(10).utc);
  assert.ok(grouped[1].labels.includes("Earliest arrival"));
  assert.ok(grouped[1].labels.includes("Easiest"));
  const picks = highlights([base, small, later], base, undefined, true, at(10).utc);
  assert.equal(picks.length, 2);
  assert.ok(picks[1].labels.includes("Less motoring"));
  assert.ok(picks[1].labels.includes("Alternative weather window"));
  assert.equal(picks[1].withinAllowance, false);
  assert.equal(picks[1].delta.motorMinutes, -30);
});
