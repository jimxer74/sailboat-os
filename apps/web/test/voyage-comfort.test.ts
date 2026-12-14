import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { accumulate, emptyStretch, exampleComfort, seaState } from "../src/voyage-comfort.ts";
import { planTrip } from "../src/voyage-planner.ts";
import { plannerView } from "../src/voyage-planner-view.ts";

const sea = { wave: 1, period: 5, waveFrom: 0, windFrom: 350, wind: 12 };
const trip = { earliest: 6, latest: 12, speed: 5, arriveBy: 23, windLimit: 25, waveLimit: 2 };

test("head seas increase encounter frequency, beam seas preserve it and following seas reduce it", () => {
  const sample = (heading: number) => seaState(sea, heading, 5, undefined, exampleComfort);
  assert.ok(Math.abs(sample(0).steepness - 2.562) < .01);
  assert.equal(sample(90).frequency, .2);
  assert.ok(sample(0).frequency > .25 && sample(180).frequency < .2);
  assert.deepEqual(sample(0).reasons, ["Frequent encounters"]);
  assert.deepEqual(sample(180).reasons, []);
  const short = seaState({ ...sea, period: 3 }, 90, 5, undefined, exampleComfort);
  assert.deepEqual(short.reasons, ["Steep waves", "Frequent encounters"]);
});

test("opposition uses projected current and remains independent of the wave height gate", () => {
  const sample = (speed: number) => seaState({ ...sea, wave: .1, period: 2 }, 0, 5,
    { toward: 10, speed }, exampleComfort);
  assert.deepEqual(sample(.5).reasons, []);
  assert.deepEqual(sample(.6).reasons, ["Wind against current"]);
  assert.equal(seaState({ ...sea, wave: 0 }, 0, 5, undefined, exampleComfort).frequency, 0);
});

test("continuous intervals merge across legs and a break resets the run", () => {
  let state = accumulate(emptyStretch, 6, .5, true);
  state = accumulate(state, 6.5, 1, true);
  state = accumulate(state, 7.5, .25, false);
  state = accumulate(state, 7.75, 1, true);
  assert.deepEqual(state, { total: 2.5, longest: 1.5, run: 1, end: 7.5 });
  assert.equal(emptyStretch.total, 0);
});

test("the opposing current preference can change departure while wave heights remain identical", () => {
  const search = (opposing: number) => planTrip(trip, 120,
    (_r, _l, t) => ({ ...sea, wave: .2, windFrom: t < 8 ? 320 : 140 }),
    "fixed", false, () => ({ speed: 1, toward: 320 }), { ...exampleComfort, opposing });
  const result = search(.5);
  assert.equal(result.baseline.departure, 6);
  assert.equal(result.preferred.departure, 8);
  assert.equal(result.preferred.stretch.total, 0);
  assert.equal(search(2).preferred.departure, 6);
});

test("crew ranking prefers shorter stretches within the arrival window and retains the wave-only option", () => {
  const result = planTrip(trip, 120, undefined, "sail", false, undefined, exampleComfort);
  const { preferred, baseline, options } = result;
  assert.ok(preferred.stretch.longest < baseline.stretch.longest);
  assert.ok(preferred.arrival <= Math.min(...options.map(o => o.route.arrival)) + 2);
  assert.ok(options.some(o => o.route === baseline));
  assert.ok(Math.abs(preferred.legs.reduce((s, l) => s + l.comfort!.outside, 0) - preferred.stretch.total) < 1e-8);
  const all = planTrip(trip, 0, () => ({ ...sea, period: 3 }), "fixed", false, undefined, exampleComfort);
  assert.ok(Math.abs(all.preferred.stretch.longest - (all.preferred.arrival - all.preferred.departure)) < 1e-8);
  assert.equal(planTrip({ ...trip, waveLimit: .3 }, 120, () => sea, "fixed", false, undefined, exampleComfort).options.length, 0);
  assert.throws(() => planTrip(trip, 0, undefined, "fixed", false, undefined, { ...exampleComfort, seconds: 0 }));
});

test("crew controls show the comparison, disclose omitted currents and restore default ranking", () => {
  const { document, Event } = parseHTML("<html></html>");
  const view = plannerView(document);
  const toggle = view.querySelector<HTMLInputElement>('[name="crew-enabled"]')!;
  const results = view.querySelector(".planner-results")!;
  const original = results.textContent;
  toggle.checked = true;
  toggle.dispatchEvent(new Event("change"));
  assert.match(view.textContent!, /Current opposition unchecked/);
  assert.match(results.textContent!, /Longest stretch outside preferences/);
  assert.match(results.textContent!, /Shortest encounter period/);
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  assert.equal(results.textContent, original);
});
