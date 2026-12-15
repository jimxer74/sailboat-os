import { explainWindow } from "../src/voyage-recommendation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { hour } from "../src/ionian-forecast.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { compareDepartures } from "../src/voyage-window.ts";
import { samplingPoints } from "../src/voyage-weather.ts";

const now = Date.UTC(2026, 11, 31, 23);
const time = (minutes: number) => ({ utc: new Date(now + minutes * 60000).toISOString() });
const grid = corridor({ latitude: 38.93, longitude: 20.68 }, { latitude: 38.98, longitude: 20.63 });
async function fixture(waves = [1.8, .4, .4, .4, .4], winds = [10, 10, 10, 10, 10]) {
  const values = (series: number[]) => new Map(series.map((v, i) => [now + hour * i, v]));
  const constant = (v: number) => values(waves.map(() => v));
  const batch = samplingPoints((await grid).position).map(p => ({
    retrieved: now, wind: { ...p, values: values(winds), direction: constant(110) },
    waves: { ...p, values: values(waves), direction: constant(180), period: constant(6) },
  }));
  return { weather: "forecast" as const, now, batch, propulsion: { kind: "fixed" as const, motorKn: 5 },
    window: { earliest: time(0), latest: time(127) }, stepMinutes: 60, windLimit: 25, waveLimit: 2,
    comfort: { height: 1, seconds: 4, steepness: 2, opposing: .5 } };
}

test("waiting for calmer seas competes against absolute arrival across year-end", async () => {
  const input = await fixture();
  const out = await compareDepartures(await grid, { ...input, extraMinutes: 65 });
  assert.ok(out.status === "compared");
  assert.deepEqual(out.slots.map(s => s.departureUtc), [0, 60, 120, 127].map(m => time(m).utc));
  assert.equal(out.earliest.departureUtc, time(0).utc);
  assert.equal(out.preferred.departureUtc, time(60).utc);
  assert.ok(out.preferred.delta.longestOutsideHours! < 0);
  assert.ok(out.preferred.delta.exposure < 0);
  assert.ok(out.preferred.delta.arrivalMinutes > 0);
  assert.ok(out.options.filter(o => o.waitMinutes >= 120).every(o =>
    !o.withinAllowance && o.uncertainty.stress.withinAllowance === 0));
  const strict = await compareDepartures(await grid, input);
  assert.ok(strict.status === "compared");
  assert.equal(strict.preferred.departureUtc, time(0).utc);
  assert.equal(strict.gentlest.departureUtc, time(60).utc);
});

test("a later sailing departure can shorten time underway without arriving first", async () => {
  const input = await fixture([.3,.3,.3,.3,.3], [5,5,15,15,15]);
  const polar = { winds: [5,15], rows: [0,180].map(angle => ({ angle, speeds: [4,8] })) };
  const out = await compareDepartures(await grid, { ...input, propulsion: { kind: "sail", polar } });
  assert.ok(out.status === "compared");
  assert.equal(out.earliest.waitMinutes, 0);
  assert.ok(out.fastest.delta.underwayMinutes < 0 && out.fastest.delta.arrivalMinutes > 0);
});

test("waiting can improve stress results without changing the primary recommendation", async () => {
  const input = await fixture([.4,.4,.4,.4,.4], [23,10,10,10,10]);
  const out = await compareDepartures(await grid, { ...input, extraMinutes: 65 });
  assert.ok(out.status === "compared");
  assert.equal(out.preferred.waitMinutes, 0);
  assert.equal(out.robustAlternative?.waitMinutes, 60);
  assert.equal(out.robustAlternative.uncertainty.stress.met, 6);
});

test("weather violations, missing hours and exhausted forecasts stay distinct", async () => {
  const input = await fixture([3,.4,.4,.4,.4]);
  for (const f of input.batch) f.wind.values.delete(now + 3 * hour);
  const out = await compareDepartures(await grid, { ...input, window: { earliest: time(0), latest: time(240) } });
  assert.ok(out.status === "compared");
  assert.deepEqual(out.slots.map(s => s.status), ["no-passage","available","forecast-gap","forecast-gap","beyond-forecast"]);
  assert.ok(out.slots[0].reasons?.includes("waves"));
  assert.equal(out.baseline.waitMinutes, 60);
  const none = await compareDepartures(await grid, { ...input, waveLimit: .1 });
  assert.equal(none.status, "unavailable");
});

test("deadline, bounds, stale data and cancellation are enforced", async () => {
  const input = await fixture();
  const out = await compareDepartures(await grid, { ...input, arrival: time(90) });
  assert.deepEqual(out.slots.map(s => s.status), ["available","no-passage","deadline","deadline"]);
  await assert.rejects(compareDepartures(await grid, { ...input, stepMinutes: 1 }), { code: "invalid-time" });
  await assert.rejects(compareDepartures(await grid, { ...input, now: now + 6 * hour }), { code: "missing-forecast" });
  const control = new AbortController();
  await assert.rejects(compareDepartures(await grid, { ...input, signal: control.signal,
    onProgress(done, total) { assert.equal(done, 1); assert.equal(total, 4); control.abort(); } }), { name: "AbortError" });
});

test("the default sweep compares later days and retains the exact end of a partial window", async () => {
  const input = await fixture(Array.from({ length: 72 }, (_, i) => i < 48 ? 2.5 : .5), Array(72).fill(10));
  const out = await compareDepartures(await grid, { ...input, stepMinutes: undefined,
    window: { earliest: time(17), latest: time(60 * 60 + 12) } });
  assert.ok(out.status === "compared");
  assert.equal(out.slots.length, 13);
  assert.equal(out.slots.at(-1)?.departureUtc, time(3612).utc);
  assert.ok(out.baseline.waitMinutes > 46 * 60);
  assert.equal(out.baseline.delta.arrivalMinutes, 0);
});

test("the brief explains the wait, maps the chosen track and groups equivalent alternatives", async () => {
  const result = await compareDepartures(await grid, { ...await fixture(), extraMinutes: 65 });
  const advice = explainWindow(result, "crew", now);
  assert.ok(advice.status === "recommended");
  assert.equal(advice.pick.departureUtc, time(60).utc);
  assert.equal(advice.pick.positions.length, advice.pick.route.legs.length + 1);
  assert.deepEqual(advice.pick.positions.at(-1), (await grid).route.at(-1)?.position);
  assert.match(advice.why.join(" "), /leaves 60 min later/);
  const first = advice.alternatives.find(a => a.roles.includes("Crew choice at first feasible departure"))!;
  const earliest = advice.alternatives.find(a => a.roles.includes("Earliest arrival"))!;
  assert.ok(earliest.roles.includes("Shortest time underway"));
  assert.equal(first.departureUtc, earliest.departureUtc);
  assert.notDeepEqual(first.positions, earliest.positions);
  assert.equal(first.delta.departureMinutes, -60);
  assert.ok(first.delta.longestOutsideMinutes! > 0);
  assert.ok(advice.replan.some(s => s.includes("25 kn") && s.includes("2 m")));
  assert.equal(explainWindow(result, "crew", now + 6 * hour).status, "refresh");
  const strict = explainWindow(await compareDepartures(await grid, await fixture()), "crew", now);
  assert.ok(strict.status === "recommended");
  assert.ok(strict.alternatives.some(o => o.roles.includes("Gentlest") && !o.withinAllowance));
  assert.match(strict.why.join(" "), /gentlest option arrives after/);
});

test("robustness is an explicit choice and does not change the original ranking", async () => {
  const input = await fixture([.4,.4,.4,.4,.4], [23,10,10,10,10]);
  const result = await compareDepartures(await grid, { ...input, extraMinutes: 65 });
  const robust = explainWindow(result, "robust", now);
  const crew = explainWindow(result, "crew", now);
  assert.ok(robust.status === "recommended" && crew.status === "recommended");
  assert.equal(robust.pick.departureUtc, time(60).utc);
  assert.equal(crew.pick.departureUtc, time(0).utc);
  assert.match(crew.warnings.join(" "), /Wind limit on leg/);
  assert.match(robust.why.join(" "), /5 of 6/);
  assert.match(robust.checks.join(" "), /6 of 6/);
});

test("no advice when all departures lack weather or exceed limits", async () => {
  const input = await fixture();
  for (const f of input.batch) f.wind.values.delete(now + hour);
  const result = await compareDepartures(await grid, { ...input, waveLimit: .1 });
  const none = explainWindow(result, "crew", now);
  assert.equal(none.status, "unavailable");
  assert.ok(none.preview);
  assert.ok(!("pick" in none));
});
