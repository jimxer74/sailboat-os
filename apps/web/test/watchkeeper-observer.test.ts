import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_AIS_LIMITS } from "../src/ais.ts";
import type { EvidenceInstant } from "../src/watchkeeper-evidence.ts";
import {
  advanceConcern,
  createObserver,
  emptyConcern,
  expire,
  observe,
  observeGuarded,
  runObserver,
  type ConcernInput,
  type Observation,
  type ObserverState,
} from "../src/watchkeeper-observer.ts";
import { compareWithReference, referenceCpa } from "../src/watchkeeper-reference.ts";
import { contactsAt, LOG_EPOCH_MS, LOOP_S, sampleAt } from "../../../services/fake-boat/src/scenario.ts";

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const R = 6_371_000;
const BASE = { latitude: 38.9, longitude: 20.5 };
const T0 = LOG_EPOCH_MS;

function at(northM: number, eastM: number) {
  return {
    latitude: BASE.latitude + northM / R / DEG,
    longitude: BASE.longitude + eastM / (R * Math.cos(BASE.latitude * DEG)) / DEG,
  };
}

function anchorageInstant(t: number): EvidenceInstant {
  const sample = sampleAt(t);
  const nowMs = T0 + t * 1000;
  return {
    nowMs,
    aisLimits: { ...DEFAULT_AIS_LIMITS },
    ownFixMaxAgeMs: 15_000,
    own: {
      latitude: sample.latitude,
      longitude: sample.longitude,
      cogRad: sample.cogRad,
      sogMps: sample.sogMps,
      headingRad: sample.headingRad,
      observedAtMs: nowMs,
    },
    wind: { speedTrueMps: sample.twsMps, angleTrueWaterRad: sample.twaRad, observedAtMs: nowMs },
    contacts: contactsAt(t).map((contact) => ({ ...contact, observedAtMs: nowMs })),
  };
}

function anchorageFixture(origin: "simulated" | "observed" = "simulated") {
  const instants: EvidenceInstant[] = [];
  for (let t = 0; t <= LOOP_S; t += 10) instants.push(anchorageInstant(t));
  return { schema: 1 as const, origin, id: "anchorage-observer", instants };
}

/** Own ship north at 6 kn. The target runs parallel 1 NM to starboard, then at 180 s turns west at 8 kn. */
function crossingInstant(t: number): EvidenceInstant {
  const nowMs = T0 + t * 1000;
  const ownNorth = 6 * KN * t;
  const turned = t > 180;
  const targetNorth = 6 * KN * Math.min(t, 180);
  const targetEast = 1852 - (turned ? 8 * KN * (t - 180) : 0);
  return {
    nowMs,
    aisLimits: { ...DEFAULT_AIS_LIMITS },
    ownFixMaxAgeMs: 15_000,
    own: { ...at(ownNorth, 0), cogRad: 0, sogMps: 6 * KN, headingRad: 0, observedAtMs: nowMs },
    wind: { speedTrueMps: 8, angleTrueWaterRad: 60 * DEG, observedAtMs: nowMs },
    contacts: [
      {
        id: "vessels.urn:mrn:imo:mmsi:239000001",
        name: "Crossing",
        mmsi: "239000001",
        ...at(targetNorth, targetEast),
        cogRad: turned ? 270 * DEG : 0,
        sogMps: turned ? 8 * KN : 6 * KN,
        observedAtMs: nowMs,
      },
    ],
  };
}

const CROSSING_ID = "vessels.urn:mrn:imo:mmsi:239000001";

function crossingFixture(untilS = 600) {
  const instants: EvidenceInstant[] = [];
  for (let t = 0; t <= untilS; t += 30) instants.push(crossingInstant(t));
  return { schema: 1 as const, origin: "simulated" as const, id: "crossing-turn", instants };
}

/** The illustrative playback: wind rises from 17 to about 23 knots and veers 16 degrees, one instant a minute. */
const WIND_KN = [17, 17, 18, 20, 21.5, 23, 23.5, 23.5];
const TWA_DEG = [60, 60, 62, 66, 71, 76, 76, 76];

function windInstant(i: number, patch: Partial<EvidenceInstant["own"]> = {}): EvidenceInstant {
  const nowMs = T0 + i * 60_000;
  return {
    nowMs,
    aisLimits: { ...DEFAULT_AIS_LIMITS },
    ownFixMaxAgeMs: 15_000,
    own: { ...at(0, 0), cogRad: 0, sogMps: 6 * KN, headingRad: 10 * DEG, observedAtMs: nowMs, ...patch },
    wind: { speedTrueMps: WIND_KN[i] * KN, angleTrueWaterRad: TWA_DEG[i] * DEG, observedAtMs: nowMs },
    contacts: [],
  };
}

function run(instants: EvidenceInstant[], state: ObserverState) {
  const out: Observation[] = [];
  for (const instant of instants) {
    const step = observe(state, instant);
    state = step.state;
    out.push(step.observation);
  }
  return { state, out };
}

function allEvents(observations: Observation[]) {
  return observations.flatMap((item) => item.events);
}

function keysOf(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    found.push(key);
    keysOf(child, found);
  }
  return found;
}

const forbidden = /command|acknowledge|threshold|steer|autopilot|cpaWarnNm|cpaAlarmNm|tcpaWarnS|tcpaAlarmS|staleAfterS|dropAfterS/i;

test("observing the fake-boat anchorage twice gives identical observations", () => {
  const fixture = anchorageFixture();
  const first = runObserver(fixture);
  assert.equal(first.length, LOOP_S / 10 + 1);
  assert.deepEqual(first, runObserver(fixture));
  for (const observation of first) {
    assert.equal(observation.origin, "simulated");
    assert.deepEqual(
      observation.sources.map((item) => [item.source, item.quality]),
      [["own-fix", "valid"], ["own-motion", "valid"], ["heading", "valid"], ["wind", "valid"], ["ais", "valid"]],
    );
    assert.equal(observation.degraded, false);
    assert.equal(observation.contacts.length, 5);
    assert.deepEqual(observation.gaps, []);
    assert.ok(observation.contacts.every((contact) => contact.quality === "valid"));
  }
});

test("an observed anchorage stays distinguishable from the simulated one", () => {
  const simulated = runObserver(anchorageFixture("simulated"));
  const observed = runObserver(anchorageFixture("observed"));
  assert.notDeepEqual(observed, simulated);
  assert.ok(observed.every((item) => item.origin === "observed"));
  assert.deepEqual(observed.map((item) => item.contacts), simulated.map((item) => item.contacts));
  for (const event of allEvents(observed)) {
    if (event.type === "concern-opened") assert.equal(event.evidence.origin, "observed");
  }
});

test("a target that turns toward own ship opens closing and course-change concerns once, then clears them", () => {
  const observations = runObserver(crossingFixture());
  const concernEvents = allEvents(observations)
    .filter((event) => event.type !== "source-changed")
    .map((event) => [event.atMs - T0, event.type, event.type === "concern-closed" ? event.reason : event.kind, event.key]);
  assert.deepEqual(concernEvents, [
    [240_000, "concern-opened", "contact-closing", `contact-closing:${CROSSING_ID}`],
    [240_000, "concern-opened", "contact-course-change", `contact-course-change:${CROSSING_ID}`],
    [510_000, "concern-closed", "cleared", `contact-closing:${CROSSING_ID}`],
    [540_000, "concern-closed", "cleared", `contact-course-change:${CROSSING_ID}`],
  ]);
  const opened = allEvents(observations).find((event) => event.type === "concern-opened" && event.kind === "contact-closing");
  assert.ok(opened && opened.type === "concern-opened");
  assert.equal(opened.evidence.unit, "m");
  // Ties keep the earliest sample in the window, so the parallel leg's first instant is the reference point.
  assert.equal(opened.evidence.fromMs, T0);
  assert.ok(Math.abs(opened.evidence.from - 1852) < 2);
  assert.ok(Math.abs(opened.evidence.to - 1111) < 10);
  // No event repeats while the concern stays open.
  const openWhile = observations.filter((item) => item.nowMs > T0 + 240_000 && item.nowMs < T0 + 510_000);
  assert.ok(openWhile.length > 0);
  assert.ok(openWhile.every((item) => item.events.length === 0 && item.open.length === 2));
});

test("every crossing instant agrees with the independent CPA reference", () => {
  const fixture = crossingFixture();
  const observations = runObserver(fixture);
  observations.forEach((observation, index) => {
    const instant = fixture.instants[index];
    const [contact] = instant.contacts;
    const view = observation.contacts[0];
    const reference = referenceCpa(
      { latitude: instant.own.latitude!, longitude: instant.own.longitude!, cogRad: instant.own.cogRad!, sogMps: instant.own.sogMps! },
      { latitude: contact.latitude!, longitude: contact.longitude!, cogRad: contact.cogRad!, sogMps: contact.sogMps! },
    );
    const comparison = compareWithReference(view, reference);
    assert.equal(comparison.agrees, true, `t=${(observation.nowMs - T0) / 1000}: ${JSON.stringify(comparison)}`);
  });
});

test("the illustrative wind rise and shift become developing concerns with provenance", () => {
  const { state, out } = run(WIND_KN.slice(0, 7).map((_, i) => windInstant(i)), createObserver({ origin: "simulated", id: "wind" }));
  const opened = allEvents(out).filter((event) => event.type === "concern-opened");
  assert.deepEqual(opened.map((event) => [event.atMs - T0, event.type === "concern-opened" && event.kind]), [
    [360_000, "wind-rising"],
    [360_000, "wind-shift"],
  ]);
  const rising = out[6].open.find((item) => item.kind === "wind-rising")!;
  assert.equal(rising.evidence.unit, "mps");
  assert.equal(rising.evidence.fromMs, T0 + 60_000);
  assert.ok(Math.abs(rising.evidence.to / KN - 23.5) < 1e-9);
  const shift = out[6].open.find((item) => item.kind === "wind-shift")!;
  assert.ok(Math.abs(Math.abs(shift.evidence.to - shift.evidence.from) / DEG - 16) < 1e-9);
  // Silence is not clear water: with no AIS report the source is missing and the watch is degraded.
  assert.equal(out[6].sources.find((item) => item.source === "ais")?.quality, "missing");
  assert.equal(out[6].degraded, true);

  // Heading drops out: the shift can no longer be judged and closes at once; the rise stays open.
  const noHeading = observe(state, windInstant(7, { headingRad: null }));
  assert.deepEqual(
    noHeading.observation.events.filter((event) => event.type === "concern-closed").map((event) => event.type === "concern-closed" && [event.kind, event.reason]),
    [["wind-shift", "input-missing"]],
  );
  assert.ok(noHeading.observation.withheld.some((item) => item.kind === "wind-shift" && item.reason === "heading-missing"));
  assert.deepEqual(noHeading.observation.open.map((item) => item.kind), ["wind-rising"]);

  // The wind feed stops: 25 s later the reading is past the shared 20 s stream limit, so it is stale, the rise closes and the loss is visible.
  const stopped = expire(noHeading.state, T0 + 7 * 60_000 + 25_000);
  const events = stopped.observation.events.map((event) =>
    event.type === "source-changed" ? [event.source, event.from, event.to] : [event.kind, event.type === "concern-closed" ? event.reason : "opened"],
  );
  assert.deepEqual(events, [
    ["own-fix", "valid", "stale"],
    ["own-motion", "valid", "stale"],
    ["wind", "valid", "stale"],
    ["wind-rising", "input-stale"],
  ]);
  assert.deepEqual(stopped.observation.open, []);
  assert.equal(stopped.observation.sources.find((item) => item.source === "wind")?.quality, "stale");
});

test("a stopped feed ages contacts to stale and then drops them, without inventing clear water", () => {
  let state = run(crossingFixture(300).instants, createObserver({ origin: "simulated", id: "loss" })).state;
  const last = T0 + 300_000;
  const fixStale = expire(state, last + 20_000);
  assert.deepEqual(
    fixStale.observation.events.filter((event) => event.type === "concern-closed").map((event) => event.type === "concern-closed" && [event.kind, event.reason]),
    [["contact-closing", "input-stale"]],
  );
  assert.ok(fixStale.observation.withheld.some((item) => item.kind === "contact-closing" && item.reason === "own-fix-stale"));
  state = fixStale.state;
  const contactStale = expire(state, last + 200_000);
  assert.deepEqual(
    contactStale.observation.events.filter((event) => event.type !== "source-changed").map((event) => event.type === "concern-closed" && [event.kind, event.reason]),
    [["contact-course-change", "input-stale"]],
  );
  assert.equal(contactStale.observation.contacts[0].quality, "stale");
  assert.equal(contactStale.observation.contacts[0].approach, "none");
  assert.equal(contactStale.observation.sources.find((item) => item.source === "ais")?.quality, "stale");
  const dropped = expire(contactStale.state, last + 700_000);
  assert.deepEqual(dropped.observation.contacts, []);
  assert.deepEqual(dropped.observation.gaps.filter((gap) => gap.code === "contact-dropped").map((gap) => gap.subject), [CROSSING_ID]);
  assert.equal(dropped.observation.sources.find((item) => item.source === "ais")?.quality, "missing");
  assert.equal(dropped.observation.degraded, true);
  assert.ok(dropped.observation.events.some((event) => event.type === "source-changed" && event.source === "ais" && event.to === "missing"));
});

test("hysteresis: flapping input never opens, and an open concern needs two clear instants to close", () => {
  const config = { enterSamples: 2, exitSamples: 2, cooldownMs: 100_000 };
  const evidence = { origin: "simulated" as const, unit: "m" as const, fromMs: 0, toMs: 0, from: 1, to: 0, samples: 2 };
  const holds: ConcernInput = { available: true, holds: true, evidence };
  const clear: ConcernInput = { available: true, holds: false, evidence };
  const drive = (inputs: ConcernInput[], startMs = 0, concern = emptyConcern("contact-closing", "x")) => {
    const events: [number, string][] = [];
    inputs.forEach((input, index) => {
      const nowMs = startMs + index * 30_000;
      const result = advanceConcern(concern, input, nowMs, config, "k");
      concern = result.concern;
      if (result.event) events.push([nowMs, result.event.type === "concern-closed" ? `closed:${result.event.reason}` : "opened"]);
    });
    return { events, concern };
  };
  assert.deepEqual(drive([holds, clear, holds, clear, holds, clear]).events, []);
  assert.deepEqual(drive([holds, holds, holds, holds, clear, holds, clear, clear]).events, [
    [30_000, "opened"],
    [210_000, "closed:cleared"],
  ]);
  // Cooldown: closed at 60 s, holding again from 90 s, cannot reopen before 160 s, so it reopens at 180 s.
  const gone: ConcernInput = { available: false, reason: "input-stale" };
  assert.deepEqual(drive([holds, holds, gone, holds, holds, holds, holds, holds]).events, [
    [30_000, "opened"],
    [60_000, "closed:input-stale"],
    [180_000, "opened"],
  ]);
});

test("unavailable input closes immediately, even mid-hysteresis", () => {
  let concern = emptyConcern("wind-rising", "wind");
  const evidence = { origin: "simulated" as const, unit: "mps" as const, fromMs: 0, toMs: 0, from: 0, to: 3, samples: 2 };
  const config = { enterSamples: 2, exitSamples: 3, cooldownMs: 0 };
  concern = advanceConcern(concern, { available: true, holds: true, evidence }, 0, config, "k").concern;
  concern = advanceConcern(concern, { available: true, holds: true, evidence }, 1, config, "k").concern;
  assert.equal(concern.open, true);
  concern = advanceConcern(concern, { available: true, holds: false, evidence }, 2, config, "k").concern;
  assert.equal(concern.open, true);
  const result = advanceConcern(concern, { available: false, reason: "input-missing" }, 3, config, "k");
  assert.equal(result.concern.open, false);
  assert.equal(result.event?.type === "concern-closed" && result.event.reason, "input-missing");
});

test("invalid values are labelled invalid and never turned into numbers or zero", () => {
  const nowMs = T0;
  const instant: EvidenceInstant = {
    ...crossingInstant(0),
    own: { ...at(0, 0), cogRad: 0, sogMps: -1, headingRad: Number.NaN, observedAtMs: nowMs },
    wind: { speedTrueMps: Number.NaN, angleTrueWaterRad: 0.5, observedAtMs: nowMs },
    contacts: [
      { ...crossingInstant(0).contacts[0], id: "bad-lat", latitude: 95 },
      { ...crossingInstant(0).contacts[0], id: "future", observedAtMs: nowMs + 60_000 },
      { ...crossingInstant(0).contacts[0], id: "no-motion", sogMps: null },
    ],
  };
  const { observation } = observe(createObserver({ origin: "simulated", id: "invalid" }), instant);
  const quality = Object.fromEntries(observation.sources.map((item) => [item.source, item.quality]));
  assert.deepEqual(quality, { "own-fix": "valid", "own-motion": "invalid", heading: "invalid", wind: "invalid", ais: "valid" });
  assert.deepEqual(observation.contacts.map((item) => [item.id, item.quality]), [
    ["bad-lat", "invalid"],
    ["future", "invalid"],
    ["no-motion", "missing"],
  ]);
  for (const contact of observation.contacts.slice(0, 2)) {
    assert.deepEqual([contact.rangeM, contact.bearingRad, contact.cpaM, contact.tcpaS, contact.sogMps, contact.cogRad], [null, null, null, null, null, null]);
    assert.equal(contact.approach, "none");
  }
  assert.equal(observation.contacts[2].sogMps, null);
  assert.equal(observation.contacts[2].cpaM, null);
  assert.ok(observation.withheld.some((item) => item.kind === "wind-rising" && item.reason === "wind-invalid"));
  assert.ok(observation.withheld.some((item) => item.kind === "contact-closing" && item.reason === "own-motion-invalid"));
  assert.deepEqual(observation.open, []);
});

test("time going backwards is rejected, and a guarded step reports failure while keeping the last state", () => {
  const start = observe(createObserver({ origin: "simulated", id: "guard" }), crossingInstant(60)).state;
  assert.throws(() => observe(start, crossingInstant(30)), /back in time/);
  const guarded = observeGuarded(start, crossingInstant(30));
  assert.equal(guarded.ok, false);
  assert.equal(guarded.state, start);
  assert.ok(!guarded.ok && /back in time/.test(guarded.failure.message));
  const recovered = observeGuarded(guarded.state, crossingInstant(90));
  assert.equal(recovered.ok, true);
  assert.throws(() => createObserver({ origin: "estimated" as "simulated", id: "x" }), /origin/);
  assert.throws(() => createObserver({ origin: "simulated", id: "x", config: { enterSamples: 0 } }), /enterSamples/);
  assert.throws(() => createObserver({ origin: "simulated", id: "x", config: { windRiseMps: Number.NaN } }), /windRiseMps/);
  assert.throws(() => expire(createObserver({ origin: "simulated", id: "x" }), T0), /no evidence/);
});

test("observe is pure: the previous state is not mutated", () => {
  const state = observe(createObserver({ origin: "simulated", id: "pure" }), crossingInstant(0)).state;
  const before = structuredClone(state);
  observe(state, crossingInstant(30));
  expire(state, T0 + 900_000);
  assert.deepEqual(state, before);
});

test("observer output carries no command, acknowledgement, steering or alarm-limit keys", () => {
  const outputs = [runObserver(anchorageFixture()), runObserver(crossingFixture()), run(WIND_KN.map((_, i) => windInstant(i)), createObserver({ origin: "simulated", id: "w" })).out];
  for (const observations of outputs) {
    assert.equal(keysOf(observations).filter((key) => forbidden.test(key)).join(","), "");
  }
});

test("the alarm engine does not depend on the watchkeeper, and the watchkeeper does not reach into the alarm engine", () => {
  const engineDir = new URL("../../../services/alarm-engine/src/", import.meta.url);
  for (const file of readdirSync(engineDir)) {
    const text = readFileSync(new URL(file, engineDir), "utf8");
    assert.doesNotMatch(text, /watchkeeper|apps\/web/i, file);
  }
  const srcDir = new URL("../src/", import.meta.url);
  for (const file of readdirSync(srcDir).filter((name) => name.startsWith("watchkeeper-"))) {
    const text = readFileSync(new URL(file, srcDir), "utf8");
    const imports = [...text.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
    // The shared data-quality package is pure (no UI, network or alarm-engine code), so it is allowed.
    for (const spec of imports) assert.match(spec, /^(\.\/(ais|watchkeeper-[a-z-]+)|@sailboat\/data-quality)$/, `${file} imports ${spec}`);
  }
});

/** Own ship north at 6 kn. The target turns west at 120 s for a steady CPA set by aheadM, and may turn away later. */
function steadyInstant(t: number, aheadM: number, awayAt = Infinity): EvidenceInstant {
  const base = crossingInstant(t);
  const west = (s: number) => 4056 - 8 * KN * (s - 120);
  const early = t <= 120;
  const north = 6 * KN * 120 + aheadM - (early ? 8 * KN * Math.cos(330 * DEG) * (120 - t) : 0);
  const east = early ? 4056 + 4 * KN * (120 - t) : t <= awayAt ? west(t) : west(awayAt) + 8 * KN * (t - awayAt);
  return { ...base, contacts: [{ ...base.contacts[0], ...at(north, east), cogRad: (early ? 330 : t <= awayAt ? 270 : 90) * DEG, sogMps: 8 * KN }] };
}
function closingLife(aheadM: number, untilS: number, awayAt?: number) {
  const instants: EvidenceInstant[] = [];
  for (let t = 0; t <= untilS; t += 30) instants.push(steadyInstant(t, aheadM, awayAt));
  const out = runObserver({ schema: 1, origin: "simulated", id: "steady", instants });
  const events = out.flatMap((o) => o.events).filter((e) => "key" in e && e.key.startsWith("contact-closing:"));
  return { out, events: events.map((e) => [e.type, (e.atMs - T0) / 1000] as const) };
}

test("a steady close approach stays a concern until the ship has passed", () => {
  const { out, events } = closingLife(3852, 1500);
  assert.deepEqual(events.map(([type]) => type), ["concern-opened", "concern-closed"], "opened once, closed once, no flapping");
  const closedAt = events[1][1];
  const contactAt = (s: number) => out.find((o) => o.nowMs === T0 + s * 1000)!.contacts[0];
  assert.ok(contactAt(closedAt).tcpaS! < 0, "closed only once past the closest point");
  assert.ok(contactAt(closedAt - 60).tcpaS! >= 0, "and without delay after it");
});

test("a steady approach outside the AIS warning limits still ends the concern", () => {
  const { out, events } = closingLife(3852 + 2600, 900);
  assert.deepEqual(events.map(([type]) => type), ["concern-opened", "concern-closed"]);
  const contact = out.at(-1)!.contacts[0];
  assert.ok(contact.tcpaS! > 0 && contact.cpaM! > DEFAULT_AIS_LIMITS.cpaWarnNm * 1852);
});

test("a ship that turns away ends the concern without delay", () => {
  const { events } = closingLife(3852, 600, 270);
  assert.deepEqual(events.at(-1), ["concern-closed", 330]);
});
