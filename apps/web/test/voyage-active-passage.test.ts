import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { hour, type Forecast } from "../src/ionian-forecast.ts";
import { defaultSettings } from "../src/voyage-wizard-settings.ts";
import { activeOf, current, decode, executionKey, executionStore, openConcerns, type Evidence, type Execution } from "../src/voyage-active-passage.ts";
import { emptyTracker, milesBetween, plannedTime, practise, step, type Fix } from "../src/voyage-passage-progress.ts";
import { checkForecast } from "../src/voyage-passage-check.ts";
import { activeSpans, debrief, measure } from "../src/voyage-passage-debrief.ts";
import { passageRuntime, progressKey } from "../src/voyage-passage-runtime.ts";
import { activePassagePanel } from "../src/voyage-active-passage-view.ts";
import { savedPassagesView } from "../src/voyage-saved-passages-view.ts";
import { libraryKey, passageStore, type Passage } from "../src/voyage-saved-passages.ts";
import { createWatchkeeperBridge, instantFromLive, renderWatchkeeper, watchStatus } from "../src/watchkeeper-view.ts";
import { DEFAULT_AIS_LIMITS } from "../src/ais.ts";

const at = Date.parse("2026-12-29T00:00:00.000Z"), minute = 60000;
// North along 20°E: 10 NM, then 10 NM more, one leg every two hours at 5 kn.
const track = [[39, 20], [39 + 10 / 60, 20], [39 + 20 / 60, 20]].map(([latitude, longitude]) => ({ latitude, longitude }));
const plan = (patch: Partial<Passage> = {}): Passage => ({
  calculated: at, coordinates: "WGS84 degrees", waypoints: track, track, departure: at + hour, arrival: at + 5 * hour,
  legs: [{ start: at + hour, end: at + 3 * hour, windKn: 10, waveM: 1 }, { start: at + 3 * hour, end: at + 5 * hour, windKn: 12, waveM: 1 }],
  option: "a", label: "Direct", mode: "forecast", settings: defaultSettings(at, "UTC"), source: "Weather routing", assumptions: "Trip limits", polar: "Example polar",
  forecast: { source: "cached", retrieved: at, expires: at + 6 * hour }, horizon: at + 100 * hour, evidence: ["Gust Unknown · no supported sample"], ...patch });
const evidence: Evidence = { position: null, offRouteNm: null, forecast: "Expired", issues: ["No current position."], sail: "Unknown" };

async function setup(passages: Record<string, Passage> = { One: plan(), Two: plan() }) {
  const values = new Map<string, string>();
  const clock = { now: at + hour, deny: false };
  const storage = { getItem: (k: string) => values.get(k) ?? null, setItem(k: string, v: string) { if (clock.deny) throw Error("quota"); values.set(k, v); } };
  let n = 0;
  const id = () => "id-" + ++n;
  const library = passageStore(() => storage, async run => run(), () => clock.now, id);
  library.browse();
  for (const [name, passage] of Object.entries(passages)) await library.change({ name, passage });
  const plans = () => passageStore(() => storage, async run => run(), () => clock.now).browse();
  const store = executionStore(() => storage, async run => run(), plans, () => clock.now, id);
  const runtime = passageRuntime({ store, plans, now: () => clock.now, storage: () => storage });
  const start = (index = 0, extra = {}) => {
    const p = plans()[index];
    return store.change(store.raw(), { type: "start", planId: p.planId, revisionId: p.revisions[0].revisionId, started: clock.now, evidence, ...extra });
  };
  return { values, clock, storage, library, plans, store, runtime, start };
}
const target = (e: Execution) => ({ executionId: e.executionId, base: current(e).revisionId });
const fixAt = (nm: number, time: number, east = 0): Fix => ({ latitude: 39 + nm / 60, longitude: 20 + east / 60 / Math.cos(39.2 * Math.PI / 180), at: time });

test("nothing starts a passage except an explicit start, and the record survives restart and library changes", async () => {
  const s = await setup();
  assert.equal(s.values.has(executionKey), false);
  const [one] = s.plans();
  let { data } = await s.store.change(null, { type: "next", choice: { planId: one.planId, revisionId: one.revisions[0].revisionId } });
  assert.equal(activeOf(data), undefined);
  ({ data } = await s.start());
  const e = activeOf(data)!;
  assert.equal(data.next, null);
  assert.deepEqual(e.revisions[0].passage, plan());
  assert.deepEqual(e.events[0].evidence, evidence);
  // Archiving the plan does not touch the running copy. A restart reads the same one.
  s.library.browse();
  await s.library.change({ planId: one.planId });
  assert.deepEqual(activeOf(decode(s.values.get(executionKey)!)), e);
  await assert.rejects(s.start(0, { previous: { executionId: e.executionId, to: "abandoned", reason: "" } }), /archived/);
  assert.equal(activeOf(s.store.read().data)!.executionId, e.executionId);
});

test("switching is one change, a suspended passage never resumes by itself, and links are kept", async () => {
  const s = await setup();
  const first = activeOf((await s.start()).data)!;
  await assert.rejects(s.start(1), /Choose what happens/);
  let { data } = await s.start(1, { previous: { executionId: first.executionId, to: "suspended", reason: "Weather" } });
  const second = activeOf(data)!;
  assert.equal(data.executions[0].state, "suspended");
  await assert.rejects(s.store.change(s.store.raw(), { type: "resume", ...target(first), reason: "", evidence }), /Another passage is active/);
  s.clock.now += hour;
  ({ data } = await s.store.change(s.store.raw(), { type: "complete", ...target(second), reason: "Arrived" }));
  assert.equal(activeOf(data), undefined);
  assert.equal(data.executions[1].outcome, "Arrived");
  ({ data } = await s.store.change(s.store.raw(), { type: "resume", ...target(first), reason: "", evidence }));
  assert.equal(activeOf(data)!.executionId, first.executionId);
  ({ data } = await s.start(1, { previous: { executionId: first.executionId, to: "abandoned", reason: "Diverted" } }));
  const third = activeOf(data)!;
  assert.equal(third.replaces, first.executionId);
  assert.equal(data.executions[0].replacedBy, third.executionId);
  // Finished records accept nothing more, and only they can be deleted.
  await assert.rejects(s.store.change(s.store.raw(), { type: "abandon", ...target(first), reason: "" }), /Review it again/);
  await assert.rejects(s.store.change(s.store.raw(), { type: "remove", executionId: third.executionId }), /finished/);
});

test("stale tabs, denied storage, damaged records and bad times change nothing", async () => {
  const s = await setup();
  await assert.rejects(s.start(0, { started: s.clock.now + hour }), /not in the future/);
  await assert.rejects(s.start(0, { started: NaN }), /start time/);
  await assert.rejects(s.start(0, { revisionId: "gone" }), /no longer in the library/);
  const seen = s.store.raw();
  await s.start();
  const raw = s.store.raw()!, e = activeOf(decode(raw))!;
  await assert.rejects(s.store.change(seen, { type: "next", choice: null }), /Review it again/);
  s.clock.deny = true;
  await assert.rejects(s.store.change(raw, { type: "complete", ...target(e), reason: "" }), /Not saved/);
  s.clock.deny = false;
  assert.equal(s.store.raw(), raw);
  const forged = [ "{", raw.replace('"version":1', '"version":2'), raw.replace('"state":"active"', '"state":"suspended"'),
    raw.replace('"latitude":39,', '"latitude":99,'), "x".repeat(2_000_001) ];
  for (const bad of forged) {
    s.values.set(executionKey, bad);
    assert.throws(() => s.store.read(), /damaged/);
    await assert.rejects(s.store.change(bad, { type: "next", choice: null }), /damaged/);
    assert.equal(s.values.get(executionKey), bad);
    s.runtime.observe(null, true);
    assert.equal(s.runtime.brief().state, "unreadable");
  }
});

test("a proposed revision replaces the plan only when accepted, once, and against the plan it was compared with", async () => {
  const s = await setup();
  const e = activeOf((await s.start()).data)!, { planId } = current(e);
  s.library.browse();
  await s.library.change({ planId, passage: plan({ arrival: at + 6 * hour, legs: [plan().legs[0], { ...plan().legs[1], end: at + 6 * hour }] }) });
  await s.library.change({ planId, passage: plan() });
  assert.equal(current(activeOf(s.store.read().data)!).number, 1);
  const [, second, third] = s.plans()[0].revisions;
  let { data } = await s.store.change(s.store.raw(), { type: "accept", ...target(e), revisionId: third.revisionId, evidence, reason: "" });
  const now = activeOf(data)!;
  assert.deepEqual(now.revisions.map(r => r.number), [1, 3]);
  assert.deepEqual(now.revisions[0], e.revisions[0]);
  await assert.rejects(s.store.change(s.store.raw(), { type: "accept", ...target(e), revisionId: second.revisionId, evidence, reason: "" }), /Review it again/);
  await assert.rejects(s.store.change(s.store.raw(), { type: "accept", ...target(now), revisionId: second.revisionId, evidence, reason: "" }), /Review it again/);
  s.library.browse();
  await s.library.change({ planId, passage: plan() });
  const fourth = s.plans()[0].revisions[3].revisionId;
  ({ data } = await s.store.change(s.store.raw(), { type: "decline", ...target(now), revisionId: fourth, reason: "" }));
  assert.equal(current(activeOf(data)!).number, 3);
  await assert.rejects(s.store.change(s.store.raw(), { type: "accept", ...target(now), revisionId: fourth, evidence, reason: "" }), /Review it again/);
});

test("progress: planned, late, stale, off the track, jumps and gaps", () => {
  const p = plan();
  assert.ok(Math.abs(milesBetween(track[0], track[2]) - 20) < .01);
  assert.equal(plannedTime(p, 10), at + 3 * hour);
  let tracker = emptyTracker();
  const go = (nm: number, time: number, east = 0, now = time) => {
    const r = step(p, tracker, fixAt(nm, time, east), now);
    tracker = r.tracker;
    return r.progress;
  };
  let g = go(0, at + 2 * hour);
  assert.equal(g.delayMs, hour);
  assert.equal(g.eta, at + 6 * hour);
  assert.equal(g.speedKn, null);
  for (let m = 5; m <= 60; m += 5) g = go(m / 60 * 4, at + 2 * hour + m * minute);
  assert.ok(Math.abs(g.speedKn! - 4) < .01);
  assert.ok(Math.abs(g.speedEta! - (at + 3 * hour + 4 * hour)) < minute);
  assert.equal(g.passed, 0);
  const before = tracker;
  assert.equal(step(p, tracker, null, at + 3 * hour).progress.status, "no-fix");
  assert.equal(go(4, at + 3 * hour, 0, at + 3 * hour + 2 * minute).status, "no-fix");
  g = go(4, at + 3 * hour + minute, 1.5);
  assert.equal(g.status, "off-route");
  assert.equal(g.eta, null);
  assert.equal(go(15, at + 3 * hour + 2 * minute).status, "ambiguous");
  assert.equal(tracker, before);
  // After a gap the match is accepted, but the waypoint passed meanwhile waits for the skipper.
  g = go(12, at + 5 * hour);
  assert.equal(g.status, "on-route");
  assert.equal(g.passed, 0);
  assert.equal(g.toConfirm, 1);
  g = go(12.2, at + 5 * hour + 3 * minute);
  assert.equal(g.toConfirm, 1);
  tracker = { ...tracker, passed: 1 };
  g = go(12.4, at + 5 * hour + 6 * minute);
  assert.equal(g.toConfirm, null);
  // A small backward drift never un-passes a waypoint.
  assert.equal(go(12.3, at + 5 * hour + 7 * minute).passed, 1);
});

test("a track that crosses itself is ambiguous without continuous tracking, and follows the known branch with it", () => {
  const cross = [[39, 20], [39.2, 20], [39.2, 20.1], [39.1, 20.1], [39.1, 19.9]].map(([latitude, longitude]) => ({ latitude, longitude }));
  const legs = cross.slice(1).map((_, i) => ({ start: at + i * hour + hour, end: at + i * hour + 2 * hour, windKn: 10, waveM: 1 }));
  const p = plan({ track: cross, waypoints: [cross[0], cross[4]], legs });
  const here = { latitude: 39.1, longitude: 20, at: at + 2 * hour };
  assert.equal(step(p, emptyTracker(), here, here.at).progress.status, "ambiguous");
  const known = step(p, { last: { alongNm: 5.8, at: here.at - 5 * minute }, passed: 0, samples: [] }, here, here.at).progress;
  assert.ok(Math.abs(known.alongNm! - 6) < .05);
});

test("practice replays run the real rules and are never stored", async () => {
  const p = plan(), run = (kind: "plan" | "slow" | "off" | "gap", percent: number) => practise(p, at + hour, { kind, percent }).progress;
  assert.equal(run("plan", 0).status, "on-route");
  assert.ok(Math.abs(run("plan", 75).delayMs!) < 5000);
  assert.equal(run("plan", 75).passed, 1);
  assert.equal(run("plan", 100).nearArrival, true);
  assert.ok(run("slow", 50).delayMs! > 30 * minute);
  assert.equal(run("off", 50).status, "off-route");
  assert.equal(run("gap", 50).status, "no-fix");
  assert.equal(run("gap", 70).toConfirm, 1);
  const s = await setup();
  await s.start();
  s.runtime.observe(null, true);
  const before = JSON.stringify([...s.values]);
  s.runtime.practise({ kind: "plan", percent: 40 });
  assert.match(s.runtime.brief().attention[0], /Practice/);
  assert.equal(JSON.stringify([...s.values]), before);
});

test("tracking persists across a restart, ignores positions before the start and is off unless data is simulated", async () => {
  const s = await setup();
  s.runtime.observe(fixAt(0, s.clock.now - 1000), true);
  await s.start();
  s.runtime.observe(fixAt(0, s.clock.now - 1000), true);
  assert.equal(s.runtime.view().progress!.status, "no-fix");
  for (let m = 1; m <= 130; m += 3) {
    s.clock.now = at + hour + m * minute;
    s.runtime.observe(fixAt(m / 12, s.clock.now), true);
  }
  assert.equal(s.runtime.view().progress!.passed, 1);
  assert.ok(s.values.has(progressKey));
  const again = passageRuntime({ store: s.store, plans: s.plans, now: () => s.clock.now, storage: () => s.storage });
  s.clock.now += minute;
  again.observe(fixAt(131 / 12, s.clock.now), true);
  assert.equal(again.view().progress!.passed, 1);
  for (const unknown of [false, null]) {
    again.observe(fixAt(11, s.clock.now), unknown);
    assert.equal(again.view().state, "off");
    assert.equal(again.brief().rows.length, 0);
  }
});

function forecasts(windKn: number | ((t: number) => number | null), waveM = 1, retrieved = at + hour): Forecast[] {
  const times = Array.from({ length: 48 }, (_, i) => at + i * hour), map = (f: (t: number) => number | null) => new Map(times.map(t => [t, f(t)]));
  return track.map(p => ({ retrieved, wind: { ...p, values: map(typeof windKn === "number" ? () => windKn : windKn), direction: map(() => 90) },
    waves: { ...p, values: map(() => waveM), direction: map(() => 90), period: map(() => 7) } })) as unknown as Forecast[];
}

test("forecast check: unchanged, rougher, over a limit, gaps, expiry and older data", () => {
  const p = plan(), now = at + 2 * hour, run = (f: Forecast[], delay = 0, from = now) => checkForecast(p, f, delay, from, now);
  assert.equal(run(forecasts(12)).check.status, "review"); // first leg planned at 10 kn
  assert.equal(run(forecasts(10)).check.status, "no-change");
  const over = run(forecasts(30));
  assert.equal(over.breaches[0].kind, "wind");
  // A known breach still shows when other hours are missing, and the gap is counted.
  const partial = run(forecasts(t => t >= at + 4 * hour ? null : 30));
  assert.equal(partial.check.status, "review");
  assert.equal(partial.check.unknownLegs, 1);
  const gap = run(forecasts(t => t >= at + 4 * hour ? null : 9));
  assert.equal(gap.check.status, "not-assessed");
  assert.equal(run(forecasts(() => null)).check.windKn, null);
  assert.match(run(forecasts(10, 1, at - 5 * hour)).check.summary, /expired/i);
  assert.match(run(forecasts(10, 1, at - hour)).check.summary, /older/);
  assert.equal(run([]).check.status, "not-assessed");
  assert.match(run(forecasts(10), 0, at + 9 * hour).check.summary, /No part/);
  // Running late moves the same track into later weather.
  assert.equal(run(forecasts(t => t >= at + 8 * hour ? 40 : 10), 4 * hour).breaches[0].kind, "wind");
});

test("limits left in the fields do not count when the plan had weather off", () => {
  const off = plan({ settings: { ...defaultSettings(at, "UTC"), weather: false } });
  assert.deepEqual(checkForecast(off, forecasts(40), 0, at + 2 * hour, at + 2 * hour).breaches, []);
});

test("a forecast check stops reading as current when its forecast expires, the timing moves or the plan changes", async () => {
  const s = await setup({ One: plan({ settings: { ...defaultSettings(at, "UTC"), noNightSailing: true, noNightArrival: true } }) });
  const { document } = parseHTML("<html><body></body></html>");
  const view = activePassagePanel(document, { runtime: s.runtime, weather: async () => ({ forecasts: forecasts(9) }), cost: async () => null, planRest() {} });
  const e = activeOf((await s.start()).data)!;
  const row = () => s.runtime.brief().rows.find(r => r[0] === "Forecast check")![1];
  const checked = async (delayMs: number | null, status: "no-change" | "review" = "no-change") => {
    await s.store.change(s.store.raw(), { type: "check", ...target(e), breaches: [],
      check: { retrieved: at + hour, status, summary: "No material change.", windKn: 9, waveM: 1, unknownLegs: 0, delayMs } });
    s.runtime.refresh();
  };
  s.runtime.observe(null, true);
  assert.match(s.runtime.brief().rows.find(r => r[0] === "Trip limits")![1], /no night sailing · no night arrival/);
  await checked(null);
  assert.match(row(), /No material change/);
  await checked(0);
  assert.match(row(), /No longer current, progress is unknown now/);
  s.runtime.observe(fixAt(0, s.clock.now), true);
  assert.match(row(), /No material change/);
  s.clock.now += 16 * minute;
  s.runtime.observe(fixAt(0, s.clock.now), true);
  assert.match(row(), /No longer current, the timing has changed/);
  s.runtime.observe(null, true);
  // The planner result and the stored row both go at the forecast's age limit, with nothing else changing.
  await click(view.element, "Check saved forecast · 0 units");
  assert.ok(view.element.querySelector("[data-status]"));
  assert.match(view.element.textContent!, /Open-Meteo/);
  s.clock.now = at + 7 * hour - 1;
  s.runtime.refresh();
  assert.ok(view.element.querySelector("[data-status]"));
  assert.doesNotMatch(row(), /No longer current/);
  s.clock.now += 1;
  s.runtime.refresh();
  assert.equal(view.element.querySelector("[data-status]"), null);
  assert.match(view.element.textContent!, /no longer current, its forecast has expired/);
  assert.match(row(), /No longer current, its forecast has expired/);
  await checked(null, "review");
  assert.match(row(), /That check required a review/);
  assert.doesNotMatch(row(), /No material change/);
  s.runtime.practise({ kind: "plan", percent: 40 });
  assert.ok(s.runtime.brief().rows.some(r => r[0] === "Updated arrival (practice)"));
});

test("concerns stay through gaps and revisions until a complete check clears them", async () => {
  const s = await setup({ One: plan({ legs: [{ ...plan().legs[0], windKn: 31 }, plan().legs[1]] }) });
  const e = activeOf((await s.start()).data)!;
  assert.match(openConcerns(e)[0].text, /31\.0 kn/);
  const checked = async (status: "review" | "no-change" | "not-assessed", breaches: { kind: string; text: string }[] = [], unknownLegs = 0) =>
    activeOf((await s.store.change(s.store.raw(), { type: "check", ...target(e), breaches,
      check: { retrieved: at, status, summary: "x", windKn: null, waveM: null, unknownLegs } })).data)!;
  assert.equal(openConcerns(await checked("not-assessed", [], 1)).length, 1);
  assert.equal(openConcerns(await checked("review", [{ kind: "waves", text: "High" }], 1)).length, 2);
  const after = await checked("no-change");
  assert.equal(openConcerns(after).length, 0);
  assert.equal(after.concerns.length, 2);
  s.runtime.observe(null, true);
});

test("debrief joins only neighbouring positions inside active time, and a failed recorder adds nothing", async () => {
  const s = await setup();
  let e = activeOf((await s.start()).data)!;
  const begin = s.clock.now;
  s.clock.now += hour;
  await s.store.change(s.store.raw(), { type: "suspend", ...target(e), reason: "" });
  s.clock.now += hour;
  await s.store.change(s.store.raw(), { type: "resume", ...target(e), reason: "", evidence });
  s.clock.now += hour;
  e = (await s.store.change(s.store.raw(), { type: "complete", ...target(e), reason: "" })).data.executions[0];
  assert.deepEqual(activeSpans(e), [{ from: begin, to: begin + hour }, { from: begin + 2 * hour, to: begin + 3 * hour }]);
  const bucket = (m: number, nm: number | null) => ({ t: begin + m * minute, last: nm === null ? null : fixAt(nm, 0), lastQuality: nm === null ? "missing" : "valid", max: null });
  const rows = [bucket(0, 0), bucket(10, 1), bucket(20, null), bucket(30, 3), bucket(40, 4), bucket(80, 8), bucket(130, 9), bucket(140, 10)];
  const d = measure(e, rows, [{ t: begin + minute, last: 0, lastQuality: "valid", max: 10 }, { t: begin + 90 * minute, last: 0, lastQuality: "valid", max: 99 }], 10 * minute, s.clock.now);
  assert.ok(Math.abs(d.miles! - 3) < .01);
  assert.equal(d.coveredMs, 30 * minute);
  assert.ok(Math.abs(d.maxWindKn! - 19.44) < .01);
  const empty = measure(e, [], [], minute, s.clock.now);
  assert.equal(empty.miles, null);
  assert.equal(empty.maxWindKn, null);
  await assert.rejects(debrief(e, s.clock.now, async () => { throw Error("x"); }), /did not answer/);
  let asked = "";
  await debrief(e, s.clock.now, async url => { asked ||= url; return { ok: true, json: async () => ({ buckets: [] }) }; });
  assert.match(asked, /resolution=10$/);
});

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
function click(root: Element, label: string | RegExp) {
  const b = [...root.querySelectorAll("button")].find(x => typeof label === "string" ? x.textContent === label : label.test(x.textContent!));
  assert.ok(b, "button " + label + " in " + root.textContent);
  b.click();
  return tick();
}

test("the planner panel: review, start, check, propose, accept, finish and debrief, without a download", async () => {
  const s = await setup();
  const { document } = parseHTML("<html><body></body></html>");
  const units: (number | undefined)[] = [], rest: unknown[] = [];
  const view = activePassagePanel(document, { runtime: s.runtime,
    async weather(_, n) { units.push(n); return { forecasts: forecasts(30) }; }, cost: async () => 63,
    planRest: (...args) => rest.push(args), request: async () => ({ ok: true, json: async () => ({ buckets: [] }) }) });
  const root = view.element;
  s.runtime.observe(null, true);
  assert.match(root.querySelector("summary")!.textContent!, /none/);
  const list = savedPassagesView(document, s.library, () => plan(), () => s.clock.now, { start: view.start, next: (p, i) => void view.next(p, i), changed: () => view.paint() });
  await click(list.root, "Saved passages");
  await click(list.root, "Open revision 1");
  assert.equal(s.store.raw(), null);
  await click(list.root, "Start revision 1…");
  assert.equal(s.store.raw(), null);
  assert.match(root.textContent!, /No current position/);
  await click(root, "Start passage");
  assert.match(root.textContent!, /tick the box/);
  assert.equal(s.store.raw(), null);
  root.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked = true;
  await click(root, "Start passage");
  const e = activeOf(s.store.read().data)!;
  assert.match(root.querySelector("summary")!.textContent!, /Active passage · One/);
  assert.deepEqual(units, []);
  await click(root, "Check saved forecast · 0 units");
  assert.deepEqual(units, [undefined]);
  assert.match(root.textContent!, /Review required/);
  assert.match(root.textContent!, /Unresolved · Forecast wind 30\.0 kn/);
  assert.ok([...root.querySelectorAll("button")].some(b => /63 units/.test(b.textContent!)));
  await assert.doesNotReject(click(root, "Plan the rest from here"));
  assert.equal(rest.length, 0);
  assert.match(root.textContent!, /No current position to plan from/);
  s.library.browse();
  await s.library.change({ planId: current(e).planId, passage: plan() });
  view.paint();
  await click(root, "Review and accept revision 2");
  root.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked = true;
  await click(root, "Accept revision 2");
  assert.equal(current(activeOf(s.store.read().data)!).number, 2);
  assert.match(root.textContent!, /Unresolved/);
  await click(root, "Finish");
  await click(root, "Finish passage");
  await click(root, "Get recorded figures");
  const [done] = s.store.read().data.executions;
  assert.equal(done.state, "completed");
  assert.equal(done.debrief!.miles, null);
  assert.match(root.textContent!, /Unresolved at the end/);
  assert.deepEqual(units, [undefined]);
  // Real boat data hides it all.
  s.runtime.observe(null, false);
  assert.equal(root.hidden, true);
});

test("Watchkeeper shows the passage read only and withdraws confirmations when it changes", async () => {
  const s = await setup();
  const bridge = createWatchkeeperBridge();
  const sample = (now: number) => {
    s.clock.now = now;
    s.runtime.observe(null, true);
    bridge.setPassage(s.runtime.brief());
    bridge.sample(instantFromLive({ nowMs: now, live: new Map(), contacts: [], limits: DEFAULT_AIS_LIMITS }), "simulated");
  };
  sample(s.clock.now);
  bridge.setConstraint("depthClear", true);
  sample(s.clock.now + 2000);
  assert.equal(bridge.snapshot().constraints.depthClear, true);
  await s.start();
  sample(s.clock.now + 2000);
  let shot = bridge.snapshot();
  assert.equal(shot.constraints.depthClear, null);
  assert.ok(shot.contextExpired.includes("depthClear"));
  assert.match(shot.decisionLog[0].text, /Passage changed/);
  const logged = shot.decisionLog.length;
  sample(s.clock.now + 2000);
  assert.equal(bridge.snapshot().decisionLog.length, logged);
  const { document } = parseHTML("<html><body></body></html>");
  Object.assign(globalThis, { document });
  shot = bridge.snapshot();
  const section = renderWatchkeeper(shot, s.clock.now).querySelector(".wk-passage")!;
  assert.match(section.textContent!, /One/);
  assert.match(section.textContent!, /Updated arrivalUnknown/);
  assert.equal(section.querySelector("button, input"), null);
  assert.notEqual(watchStatus(shot).level, "quiet");
  s.runtime.observe(null, false);
  bridge.setPassage(s.runtime.brief());
  assert.equal(bridge.snapshot().passage, null);
});
