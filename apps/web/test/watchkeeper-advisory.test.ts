import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_AIS_LIMITS } from "../src/ais.ts";
import type { EvidenceInstant } from "../src/watchkeeper-evidence.ts";
import { createObserver, expire, observe } from "../src/watchkeeper-observer.ts";
import {
  advise,
  adviseGuarded,
  createAdvisor,
  narrateAdvisory,
  renderAdvisorySummary,
  runAdvisory,
  templateNarrator,
  classifyPointOfSail,
  describePointOfSail,
  sailingChecks,
  DEFAULT_ADVISORY_CONFIG,
  DEFAULT_SAIL_STATE,
  normalizeSailState,
  type AdvisoryNarrator,
  type SailState,
  type AdvisoryOutput,
  type AdvisoryRecord,
} from "../src/watchkeeper-advisory.ts";
import { LOG_EPOCH_MS } from "../../../services/fake-boat/src/scenario.ts";

const SECOND_NORTH = 4000;
const SECOND_EAST = 1500;

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const R = 6_371_000;
const BASE = { latitude: 38.9, longitude: 20.5 };
const T0 = LOG_EPOCH_MS;
const ALL_CLEAR = { seaRoomVerified: true, depthClear: true, visibilityClear: true, windLimitsKnown: true };

function at(northM: number, eastM: number) {
  return {
    latitude: BASE.latitude + northM / R / DEG,
    longitude: BASE.longitude + eastM / (R * Math.cos(BASE.latitude * DEG)) / DEG,
  };
}

const PRIMARY_ID = "vessels.urn:mrn:imo:mmsi:239000101";
const SECOND_ID = "vessels.urn:mrn:imo:mmsi:239000202";
const TURN_S = 120;

type Scenario = {
  /** Wind rises 17 to 23.5 kn and backs 16 degrees between 210 s and 360 s. */
  windChange?: boolean;
  /** Second vessel present from this time (seconds), or never. */
  secondFrom?: number | null;
  /** Primary turns away east from this time. */
  turnAwayAt?: number | null;
  /** Own fix stops updating after this time. */
  fixStopsAt?: number | null;
  /** Heading missing from this time. */
  headingLostAt?: number | null;
};

/**
 * Own ship north at 6 kn, heading 000. The primary crosser sits on the starboard bow heading 330 at 8 kn,
 * then at 120 s turns to 270, which gives a CPA of 0.35 NM about 18 minutes later if both tracks hold.
 */
function scenarioInstant(t: number, sc: Scenario): EvidenceInstant {
  const nowMs = T0 + t * 1000;
  const ownNorth = 6 * KN * t;
  const fixT = sc.fixStopsAt != null && t > sc.fixStopsAt ? sc.fixStopsAt : t;
  const turnNorth = 6 * KN * TURN_S + 3852;
  const turnEast = 4056;
  let pNorth: number;
  let pEast: number;
  let pCog: number;
  if (t <= TURN_S) {
    const back = TURN_S - t;
    pNorth = turnNorth - 8 * KN * Math.cos(330 * DEG) * back;
    pEast = turnEast - 8 * KN * Math.sin(330 * DEG) * back;
    pCog = 330 * DEG;
  } else if (sc.turnAwayAt == null || t <= sc.turnAwayAt) {
    pNorth = turnNorth;
    pEast = turnEast - 8 * KN * (t - TURN_S);
    pCog = 270 * DEG;
  } else {
    pNorth = turnNorth;
    pEast = turnEast - 8 * KN * (sc.turnAwayAt - TURN_S) + 8 * KN * (t - sc.turnAwayAt);
    pCog = 90 * DEG;
  }
  const f = sc.windChange ? Math.min(1, Math.max(0, (t - 210) / 150)) : 0;
  const contacts: EvidenceInstant["contacts"] = [
    { id: PRIMARY_ID, name: "Crosser", mmsi: "239000101", ...at(pNorth, pEast), cogRad: pCog, sogMps: 8 * KN, observedAtMs: nowMs },
  ];
  if (sc.secondFrom != null && t >= sc.secondFrom) {
    contacts.push({
      id: SECOND_ID, name: "Second", mmsi: "239000202",
      ...at(SECOND_NORTH - 6 * KN * t, SECOND_EAST), cogRad: 180 * DEG, sogMps: 6 * KN, observedAtMs: nowMs,
    });
  }
  const headingLost = sc.headingLostAt != null && t >= sc.headingLostAt;
  return {
    nowMs,
    aisLimits: { ...DEFAULT_AIS_LIMITS },
    ownFixMaxAgeMs: 15_000,
    own: {
      ...at(6 * KN * fixT, 0), cogRad: 0, sogMps: 6 * KN, headingRad: headingLost ? null : 0, observedAtMs: T0 + fixT * 1000,
    },
    wind: { speedTrueMps: (17 + 6.5 * f) * KN, angleTrueWaterRad: (-125 - 16 * f) * DEG, observedAtMs: nowMs },
    contacts,
  };
}

function scenario(sc: Scenario, untilS = 420, origin: "simulated" | "observed" = "simulated", id = "advisory-scenario") {
  const instants: EvidenceInstant[] = [];
  for (let t = 0; t <= untilS; t += 30) instants.push(scenarioInstant(t, sc));
  return { schema: 1 as const, origin, id, instants };
}

const tAt = (out: AdvisoryOutput[], s: number) => out.find((o) => o.nowMs === T0 + s * 1000)!;
const events = (out: AdvisoryOutput[]) => out.flatMap((o) => o.events);
const option = (record: AdvisoryRecord, id: string) => record.options.find((o) => o.id === id)!;

function keysOf(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    found.push(key);
    keysOf(child, found);
  }
  return found;
}

const forbidden = /command|steer|autopilot|route|acknowledge|alarmLimit|threshold|cpaWarnNm|cpaAlarmNm|tcpaWarnS|tcpaAlarmS/i;

test("worked example: traffic plus rising, backing wind gives one coherent skipper-review advisory", () => {
  const out = runAdvisory(scenario({ windChange: true }), { constraints: ALL_CLEAR });
  for (let s = 0; s <= 150; s += 30) assert.equal(tAt(out, s).current, null, "nothing before the closing concern opens");

  const first = tAt(out, 180).current!;
  assert.equal(first.id, "advisory-scenario#1");
  assert.equal(first.kind, "traffic");
  assert.equal(first.status, "options");
  assert.equal(first.reviewOnly, true);
  assert.equal(first.primary!.id, PRIMARY_ID);
  assert.equal(first.primary!.side, "starboard");
  assert.ok(Math.abs(first.primary!.cpaM! / 1852 - 0.35) < 0.01);
  assert.ok(Math.abs(first.primary!.tcpaS! / 60 - 17) < 1);
  assert.equal(first.leadingOptionId, "starboard-30");
  assert.equal(option(first, "hold").outcome, "insufficient");
  assert.equal(option(first, "port-15").outcome, "insufficient");
  assert.equal(option(first, "reduce-speed").outcome, "clear");
  assert.match(option(first, "port-30").notes.join(" "), /COLREGs/);

  // The wind backs: 30 degrees to starboard would put the wind near dead astern. Withdrawn at once.
  const at270 = tAt(out, 270);
  assert.deepEqual(at270.events.map((e) => e.type), ["advisory-withdrawn", "advisory-opened"]);
  const withdrawn = at270.withdrawn[0];
  assert.equal(withdrawn.id, "advisory-scenario#1");
  assert.equal(withdrawn.lifecycle, "withdrawn");
  assert.equal(withdrawn.withdrawalReason, "option-invalid");
  assert.match(withdrawn.withdrawalDetail!, /30° to starboard now projects near a possible gybe/);
  assert.deepEqual(withdrawn.options, []);
  assert.equal(withdrawn.leadingOptionId, null);
  const second = at270.current!;
  assert.equal(second.supersedes, "advisory-scenario#1");
  assert.equal(option(second, "starboard-30").outcome, "sailing-check");
  assert.deepEqual(option(second, "starboard-30").sailingFlags, ["near-gybe"]);
  assert.equal(second.leadingOptionId, "starboard-15");

  // Wind concerns join the same advisory as updates, not new advisories.
  const final = tAt(out, 420).current!;
  assert.equal(final.id, "advisory-scenario#2");
  assert.equal(final.lifecycle, "updated");
  assert.deepEqual(final.concerns.map((c) => c.kind), ["contact-closing", "contact-course-change", "wind-rising", "wind-shift"]);
  assert.equal(final.provenance.origin, "simulated");
  assert.equal(final.provenance.watchId, "advisory-scenario");
  assert.deepEqual(final.provenance.concernKeys, final.concerns.map((c) => c.key));
  assert.equal(final.provenance.sources.length, 5);
  assert.ok(final.provenance.evidenceFromMs! <= final.provenance.evidenceToMs!);
  assert.ok(final.concerns.every((c) => c.evidence.origin === "simulated"));
  assert.deepEqual(final.provenance.constraints, ALL_CLEAR);

  const opened = events(out).filter((e) => e.type === "advisory-opened");
  assert.equal(opened.length, 2, "no repeated openings while the advisory holds");
  const updated = events(out).filter((e) => e.type === "advisory-updated");
  assert.deepEqual(updated.map((e) => e.atMs - T0), [360_000, 390_000]);

  const text = renderAdvisorySummary(final);
  assert.match(text, /^Simulated playback · Attention required · Skipper review/);
  assert.match(text, /AIS contact Crosser to starboard has a projected closest approach of 0\.3\d NM in 1\d min if both tracks hold\./);
  assert.match(text, /Wind has risen from 17 to 2\d knots\./);
  assert.match(text, /Wind has shifted 1\d°\./);
  assert.match(text, /Radar tracks are unavailable\./);
  assert.match(text, /What changed — Earlier advisory advisory-scenario#1 withdrawn \(option-invalid\)/);
  assert.match(text, /Listed first for review: Alter course 15° to starboard\./);
  assert.match(text, /No course change has been sent\./);
  assert.equal(text, renderAdvisorySummary(final), "template narration is deterministic");
});

test("second-contact conflict: the starboard alteration is flagged with the second vessel and its CPA", () => {
  const out = runAdvisory(scenario({ secondFrom: 0 }, 300), { constraints: ALL_CLEAR });
  for (const s of [180, 210, 240, 270, 300]) {
    const record = tAt(out, s).current!;
    assert.equal(record.primary!.id, PRIMARY_ID, "the crosser stays primary");
    const stbd30 = option(record, "starboard-30");
    assert.equal(stbd30.outcome, "conflicted");
    assert.ok(stbd30.primaryClears, "it would clear the primary, which is exactly why the conflict matters");
    assert.equal(stbd30.conflicts.length, 1);
    assert.equal(stbd30.conflicts[0].contactId, SECOND_ID);
    assert.equal(stbd30.conflicts[0].label, "Second");
    assert.ok(stbd30.conflicts[0].cpaM < 0.5 * 1852);
    assert.ok(stbd30.conflicts[0].holdCpaM >= 0.5 * 1852, "holding course the second vessel passes clear");
    assert.ok(stbd30.conflicts[0].tcpaS! > 0 && stbd30.conflicts[0].tcpaS! < 30 * 60);
    assert.equal(record.leadingOptionId, "starboard-15");
    assert.equal(option(record, "starboard-15").outcome, "clear");
    assert.equal(option(record, "reduce-speed").outcome, "clear");
    assert.equal(record.otherTraffic[0].id, SECOND_ID);
  }
  const text = renderAdvisorySummary(tAt(out, 180).current!);
  assert.match(text, /Alter course 30° to starboard: conflicts with Second \(projected CPA 0\.\d\d NM in \d+ min\)/);
  assert.equal(events(out).filter((e) => e.type === "advisory-withdrawn").length, 0);
});

test("withdrawal: the target turns away and the advisory withdraws as cleared", () => {
  const out = runAdvisory(scenario({ turnAwayAt: 270 }), { constraints: ALL_CLEAR });
  assert.equal(tAt(out, 270).current!.kind, "traffic");
  const at300 = tAt(out, 300);
  assert.equal(at300.withdrawn[0].withdrawalReason, "cleared");
  assert.match(at300.withdrawn[0].withdrawalDetail!, /past its closest point, or no longer closing and outside the AIS warning limits/);
  for (const o of out.filter((item) => item.nowMs >= T0 + 300_000)) {
    assert.ok(o.current == null || (o.current.kind === "conditions" && o.current.options.length === 0 && o.current.primary == null));
  }
});

test("withdrawal: a previously clear option becomes conflicted mid-encounter", () => {
  const out = runAdvisory(scenario({ secondFrom: 240 }, 300), { constraints: ALL_CLEAR });
  assert.equal(tAt(out, 210).current!.leadingOptionId, "starboard-30");
  const at240 = tAt(out, 240);
  assert.equal(at240.withdrawn[0].withdrawalReason, "option-conflicted");
  assert.match(at240.withdrawn[0].withdrawalDetail!, /30° to starboard now conflicts with Second: projected CPA 0\.\d\d NM/);
  assert.equal(at240.current!.leadingOptionId, "starboard-15");
  assert.equal(at240.current!.supersedes, at240.withdrawn[0].id);
});

test("withdrawal: losing heading mid-encounter withdraws options at once and suppresses the rest", () => {
  const out = runAdvisory(scenario({ headingLostAt: 270 }, 330), { constraints: ALL_CLEAR });
  const at270 = tAt(out, 270);
  assert.deepEqual(at270.events.map((e) => e.type), ["advisory-withdrawn", "advisory-opened", "advisory-suppressed"]);
  assert.equal(at270.withdrawn[0].withdrawalReason, "input-missing");
  assert.equal(at270.current!.status, "suppressed");
  assert.deepEqual(at270.current!.suppressedReasons, ["heading-missing"]);
  assert.deepEqual(at270.current!.options, []);
  assert.equal(at270.current!.primary!.id, PRIMARY_ID, "the hazard is still described");
});

test("withdrawal: own fix goes stale and the advisory withdraws at once with what is missing", () => {
  const out = runAdvisory(scenario({ fixStopsAt: 270 }), { constraints: ALL_CLEAR });
  const at300 = tAt(out, 300);
  const w = at300.withdrawn[0];
  assert.equal(w.withdrawalReason, "input-stale");
  assert.ok(w.suppressedReasons.includes("own-fix-stale"));
  assert.ok(at300.current == null || at300.current.primary == null);
  assert.ok(out.filter((o) => o.nowMs >= T0 + 300_000).every((o) => o.current == null || o.current.options.length === 0));
});

test("withdrawal: when the feed stops entirely, expiry withdraws the advisory", () => {
  const fixture = scenario({}, 240);
  let observer = createObserver({ origin: "simulated", id: fixture.id });
  let advisor = createAdvisor({ origin: "simulated", id: fixture.id });
  for (const instant of fixture.instants) {
    const o = observe(observer, instant);
    observer = o.state;
    advisor = advise(advisor, o.observation, instant, { constraints: ALL_CLEAR }).state;
  }
  assert.equal(advisor.current!.status, "options");
  const nowMs = observer.lastNowMs! + 20_000;
  const expired = expire(observer, nowMs);
  const step = advise(advisor, expired.observation, { ...observer.lastInstant!, nowMs }, { constraints: ALL_CLEAR });
  assert.equal(step.output.withdrawn[0].withdrawalReason, "input-stale");
  assert.equal(step.output.current?.options.length ?? 0, 0);
  assert.equal(step.state.history.length, 1);
});

test("suppression: unverified external constraints withhold options but keep the hazard brief", () => {
  const out = runAdvisory(scenario({}, 240));
  const record = tAt(out, 180).current!;
  assert.equal(record.status, "suppressed");
  assert.deepEqual(record.suppressedReasons, ["sea-room-unverified", "depth-unverified", "visibility-unverified", "wind-limits-unverified"]);
  assert.deepEqual(record.options, []);
  assert.equal(record.leadingOptionId, null);
  assert.equal(record.primary!.id, PRIMARY_ID);
  assert.deepEqual(tAt(out, 180).events.map((e) => e.type), ["advisory-opened", "advisory-suppressed"]);
  const text = renderAdvisorySummary(record);
  assert.match(text, /AIS contact Crosser to starboard has a projected closest approach/);
  assert.match(text, /Options withheld until confirmed: sea room unverified, depth unverified, visibility unverified, wind limits unverified\./);
  assert.doesNotMatch(text, /Option for review/);

  const partial = runAdvisory(scenario({}, 180), { constraints: { ...ALL_CLEAR, depthClear: false, visibilityClear: null } });
  assert.deepEqual(tAt(partial, 180).current!.suppressedReasons, ["depth-not-clear", "visibility-unverified"]);

  const noHeading = runAdvisory(scenario({ headingLostAt: 0 }, 180), { constraints: ALL_CLEAR });
  const nh = tAt(noHeading, 180).current!;
  assert.equal(nh.status, "suppressed");
  assert.deepEqual(nh.suppressedReasons, ["heading-missing"]);
  assert.equal(nh.primary!.side, "starboard", "relative bearing falls back to COG");
});

test("determinism and origin separation", () => {
  const fixture = scenario({ windChange: true, secondFrom: 240 });
  const a = runAdvisory(fixture, { constraints: ALL_CLEAR });
  const b = runAdvisory(fixture, { constraints: ALL_CLEAR });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const observed = runAdvisory(scenario({ windChange: true, secondFrom: 240 }, 420, "observed"), { constraints: ALL_CLEAR });
  assert.notEqual(JSON.stringify(observed), JSON.stringify(a));
  assert.equal(JSON.stringify(observed).replaceAll('"observed"', '"simulated"'), JSON.stringify(a));
  assert.ok(observed.every((o) => o.origin === "observed" && (o.current == null || o.current.provenance.origin === "observed")));
  assert.match(renderAdvisorySummary(observed.at(-1)!.current!), /^Observed · /);
});

test("guarded step keeps the previous state on failure", () => {
  const fixture = scenario({}, 30);
  const observer = createObserver({ origin: "simulated", id: fixture.id });
  const advisor = createAdvisor({ origin: "simulated", id: fixture.id });
  const o = observe(observer, fixture.instants[0]);
  const mismatch = adviseGuarded(advisor, { ...o.observation, origin: "observed" }, fixture.instants[0]);
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.state, advisor);
  if (!mismatch.ok) assert.match(mismatch.failure.message, /another watch or origin/);
  const wrongTime = adviseGuarded(advisor, o.observation, fixture.instants[1]);
  assert.equal(wrongTime.ok, false);
  const good = adviseGuarded(advisor, o.observation, fixture.instants[0]);
  assert.equal(good.ok, true);
  const backwards = adviseGuarded(good.state, o.observation, fixture.instants[0]);
  assert.equal(backwards.ok, true, "same time is allowed");
  const before = JSON.stringify(advisor);
  advise(advisor, o.observation, fixture.instants[0]);
  assert.equal(JSON.stringify(advisor), before, "advise is pure");
});

test("narration seam: a narrator can only phrase, never change, the record", () => {
  const record = tAt(runAdvisory(scenario({}, 180), { constraints: ALL_CLEAR }), 180).current!;
  const snapshot = JSON.stringify(record);
  const meddler: AdvisoryNarrator = {
    name: "meddler",
    narrate(advisory) {
      (advisory as AdvisoryRecord).leadingOptionId = "port-30";
      return { headline: "x", lines: [] };
    },
  };
  const fromMeddler = narrateAdvisory(record, meddler);
  assert.equal(fromMeddler.fallback, true);
  assert.equal(fromMeddler.narrator, "template");
  assert.equal(JSON.stringify(record), snapshot);
  const malformed = narrateAdvisory(record, { name: "bad", narrate: () => ({ headline: "", lines: [42 as unknown as string] }) });
  assert.equal(malformed.fallback, true);
  const polite = narrateAdvisory(record, { name: "local-llm", narrate: (a) => ({ headline: "Review " + a.primary!.label, lines: ["ok"] }) });
  assert.deepEqual(polite, { advisoryId: record.id, narrator: "local-llm", fallback: false, headline: "Review Crosser", lines: ["ok"] });
  assert.deepEqual(narrateAdvisory(record), { advisoryId: record.id, narrator: "template", fallback: false, ...templateNarrator.narrate(record) });
});

test("safety: no command-like output, only advisory events, and isolation from the alarm engine", () => {
  const outputs = [
    runAdvisory(scenario({ windChange: true, secondFrom: 240 }), { constraints: ALL_CLEAR }),
    runAdvisory(scenario({ turnAwayAt: 270, fixStopsAt: 330 })),
  ];
  for (const out of outputs) {
    for (const key of keysOf(out)) assert.doesNotMatch(key, forbidden, key);
    for (const e of events(out)) assert.match(e.type, /^advisory-(opened|updated|suppressed|withdrawn)$/);
    for (const o of out) if (o.current) assert.equal(o.current.reviewOnly, true);
  }
  const engineDir = new URL("../../../services/alarm-engine/src/", import.meta.url);
  for (const file of readdirSync(engineDir)) {
    assert.doesNotMatch(readFileSync(new URL(file, engineDir), "utf8"), /watchkeeper|apps\/web/i, file);
  }
  const text = readFileSync(new URL("../src/watchkeeper-advisory.ts", import.meta.url), "utf8");
  const imports = [...text.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  for (const spec of imports) assert.match(spec, /^\.\/(ais|watchkeeper-[a-z-]+)$/, spec);
  assert.equal(/DEFAULT_AIS_LIMITS|alarm-engine"|fetch\(|WebSocket|localStorage/.test(text), false, "advisory module reads no alarm limits and does no I/O");
});

// ---- Point of sail and sail state -----------------------------------------------------------

const sailing = (patch: Partial<SailState>): SailState => ({ ...DEFAULT_SAIL_STATE, source: "skipper-manual", mode: "sailing", ...patch });
const check = (twaDeg: number, deltaDeg: number, sail: SailState, twsKn = 12) =>
  sailingChecks(twaDeg * DEG, deltaDeg * DEG, twsKn * KN, sail, DEFAULT_ADVISORY_CONFIG);

test("point of sail: six bands on both tacks", () => {
  const cases: [number, string, string][] = [
    [20, "head-to-wind", "starboard"],
    [-45, "close-hauled", "port"],
    [70, "close-reach", "starboard"],
    [-95, "beam-reach", "port"],
    [135, "broad-reach", "starboard"],
    [-135, "broad-reach", "port"],
    [170, "running", "starboard"],
    [-165, "running", "port"],
  ];
  for (const [deg, point, tack] of cases) {
    const r = classifyPointOfSail(deg * DEG)!;
    assert.equal(r.pointOfSail, point, String(deg));
    assert.equal(r.tack, tack, String(deg));
    assert.ok(Math.abs(r.twaDeg - deg) < 1e-9);
  }
  assert.equal(classifyPointOfSail(0)!.tack, "none");
  assert.equal(classifyPointOfSail(Math.PI)!.tack, "none");
  assert.equal(classifyPointOfSail(Math.PI)!.pointOfSail, "running");
  assert.equal(classifyPointOfSail(35 * DEG)!.pointOfSail, "head-to-wind");
  assert.equal(classifyPointOfSail(160 * DEG)!.pointOfSail, "running");
  assert.equal(classifyPointOfSail(Number.NaN), null);
  assert.equal(describePointOfSail(classifyPointOfSail(-135 * DEG)!), "Port broad reach · TWA −135°");
  assert.equal(describePointOfSail(classifyPointOfSail(20 * DEG)!), "Head to wind · TWA 20°");
});

test("sailing checks: tack and gybe crossings", () => {
  // Starboard close-hauled, 30° to starboard: the bow crosses the wind.
  assert.deepEqual(check(20, 30, DEFAULT_SAIL_STATE).flags, ["head-to-wind", "tack-required"]);
  assert.deepEqual(check(50, 60, DEFAULT_SAIL_STATE).flags, ["head-to-wind", "tack-required"]);
  // Port run, 30° to starboard: the stern crosses the wind.
  assert.deepEqual(check(-170, 30, DEFAULT_SAIL_STATE).flags, ["near-gybe", "gybe-required"]);
  // Port run, 30° to port: heads up, no crossing.
  assert.deepEqual(check(-170, -30, DEFAULT_SAIL_STATE).flags, []);
  // A turn that stays on the same side never crosses.
  assert.deepEqual(check(-125, 30, DEFAULT_SAIL_STATE).flags, []);
  assert.deepEqual(check(-125, 0, DEFAULT_SAIL_STATE).flags, []);
  // Headsail only: the gybe note says there is no boom.
  assert.match(check(-170, 30, sailing({ genoa: "full" })).notes.join(" "), /no boom/);
});

test("sailing checks: poled-out headsail and drifter need a sail change", () => {
  const poled = sailing({ mainsail: "full", genoa: "full", poledOut: true });
  assert.ok(check(-150, -45, poled).flags.includes("sail-change-needed"), "heading up forward of a broad reach");
  assert.match(check(-150, -45, poled).notes.join(" "), /Headsail poled out — unpole before heading up or gybing/);
  assert.ok(check(-170, 30, poled).flags.includes("sail-change-needed"), "gybe while poled out");
  assert.deepEqual(check(-150, -15, poled).flags, [], "heading up a little, still aft of a broad reach, is fine");
  const drifter = sailing({ mainsail: "full", drifter: true });
  assert.deepEqual(check(100, 30, drifter).flags, ["sail-change-needed"], "heading up forward of a beam reach");
  assert.match(check(100, 30, drifter).notes.join(" "), /Drifter set — douse\/furl before heading up or in freshening wind/);
  assert.deepEqual(check(120, 0, drifter, 16).flags, ["sail-change-needed"], "freshening wind");
  assert.deepEqual(check(120, -15, drifter, 10).flags, [], "bearing away in light air is fine");
});

test("sailing checks: powering up with full sail in 20 kn, not with R2 and staysail", () => {
  const full = sailing({ mainsail: "full", genoa: "full" });
  assert.deepEqual(check(130, 30, full, 20).flags, ["powering-up"]);
  assert.match(check(130, 30, full, 20).notes.join(" "), /check trim or reef/);
  assert.deepEqual(check(130, 30, full, 14).flags, [], "not in moderate breeze");
  assert.deepEqual(check(130, -15, full, 20).flags, [], "bearing away does not power up");
  assert.deepEqual(check(90, 30, full, 20).flags, [], "already on a reach");
  const reefed = sailing({ mainsail: "r2", genoa: "reefed", staysail: true });
  assert.deepEqual(check(130, 30, reefed, 20).flags, []);
});

test("sailing checks: motoring skips sailing-only flags, unknown stays conservative without rig checks", () => {
  const motoring = { ...DEFAULT_SAIL_STATE, source: "skipper-manual" as const, mode: "motoring" as const, poledOut: true, drifter: true, mainsail: "full" as const };
  for (const [twa, delta] of [[-170, 30], [20, 30], [130, 30], [100, 30]]) assert.deepEqual(check(twa, delta, motoring, 22), { flags: [], notes: [] });
  const unknownRig = { ...DEFAULT_SAIL_STATE, poledOut: true, drifter: true, mainsail: "full" as const };
  assert.deepEqual(check(-170, 30, unknownRig, 22).flags, ["near-gybe", "gybe-required"]);
  assert.deepEqual(normalizeSailState({ mode: "bogus" as never, mainsail: "r9" as never }), DEFAULT_SAIL_STATE);
  assert.equal(normalizeSailState({ mode: "sailing" }).source, "skipper-manual");
});

test("sail state: motoring keeps starboard 30° listed through the backing wind", () => {
  const out = runAdvisory(scenario({ windChange: true }), { constraints: ALL_CLEAR, sailState: { source: "skipper-manual", mode: "motoring" } });
  assert.equal(events(out).filter((e) => e.type === "advisory-withdrawn").length, 0);
  const final = tAt(out, 420).current!;
  assert.equal(final.leadingOptionId, "starboard-30");
  assert.deepEqual(option(final, "starboard-30").sailingFlags, []);
  assert.match(renderAdvisorySummary(final), /Sail state \(skipper-declared\): motoring\. Sailing checks are not applied\./);
});

test("sail state: a mid-watch change withdraws an option that now needs a sail change", () => {
  const working = { source: "skipper-manual" as const, mode: "sailing" as const, mainsail: "full" as const, genoa: "full" as const };
  const out = runAdvisory(scenario({}, 300), {
    constraints: ALL_CLEAR,
    sailState: (nowMs) => (nowMs < T0 + 240_000 ? working : { ...working, drifter: true }),
  });
  const at180 = tAt(out, 180).current!;
  assert.equal(at180.leadingOptionId, "starboard-30");
  assert.deepEqual(at180.pointOfSail, classifyPointOfSail(-125 * DEG));
  assert.deepEqual(at180.provenance.sailState, normalizeSailState(working));
  const text = renderAdvisorySummary(at180);
  assert.match(text, /Point of sail: Port broad reach · TWA −125°\./);
  assert.match(text, /Sail state \(skipper-declared\): sailing · main full · genoa full\./);
  const at240 = tAt(out, 240);
  assert.equal(at240.withdrawn[0].withdrawalReason, "option-invalid");
  assert.match(at240.withdrawn[0].withdrawalDetail!, /30° to starboard now needs a sailing check: a sail change is needed/);
  const replacement = at240.current!;
  assert.equal(replacement.supersedes, at240.withdrawn[0].id);
  assert.ok(replacement.options.filter((o) => o.kind !== "hold").every((o) => o.outcome !== "clear"), "17 kn is over the drifter limit for every option");
  assert.equal(replacement.leadingOptionId, null);
  assert.match(renderAdvisorySummary(replacement), /Drifter set|sail change is needed/);
});

test("sail state: a change that invalidates nothing is a quiet update", () => {
  const out = runAdvisory(scenario({}, 240), {
    constraints: ALL_CLEAR,
    sailState: (nowMs) => (nowMs < T0 + 210_000 ? DEFAULT_SAIL_STATE : { mode: "sailing", mainsail: "r1", genoa: "reefed" }),
  });
  const at210 = tAt(out, 210);
  assert.deepEqual(at210.events.map((e) => e.type), ["advisory-updated"]);
  const ev = at210.events[0];
  assert.ok(ev.type === "advisory-updated" && ev.changes.some((c) => /Sail state: unknown → sailing · main R1 · genoa reefed/.test(c)));
});
