import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { LOG_EPOCH_MS } from "../../../services/fake-boat/src/scenario.ts";
import { DEFAULT_AIS_LIMITS, type AisContact } from "../src/ais.ts";
import { manageButtonVisible } from "../src/manage-panel.ts";
import { launcherItems, pageFromHash, WATCHKEEPER_PAGE } from "../src/home.ts";
import {
  createWatchkeeperBridge,
  describeEvidence,
  formatAge,
  instantFromLive,
  renderWatchkeeper,
  watchkeeperViewKey,
  type LiveReading,
} from "../src/watchkeeper-view.ts";
import { adviseGuarded as adviseGuardedReal } from "../src/watchkeeper-advisory.ts";

const { document, Event } = parseHTML("<!doctype html><html><body></body></html>");
(globalThis as { document?: unknown }).document = document;

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const T0 = 1_700_000_000_000;

function liveAt(nowMs: number, patch: Record<string, LiveReading | undefined> = {}): Map<string, LiveReading> {
  const base: Record<string, LiveReading | undefined> = {
    "navigation.position": { value: { latitude: 38.9, longitude: 20.5 }, at: nowMs },
    "navigation.courseOverGroundTrue": { value: 0, at: nowMs },
    "navigation.speedOverGround": { value: 6 * KN, at: nowMs },
    "navigation.headingTrue": { value: 10 * DEG, at: nowMs },
    "environment.wind.speedTrue": { value: 17 * KN, at: nowMs },
    "environment.wind.angleTrueWater": { value: 60 * DEG, at: nowMs },
    ...patch,
  };
  return new Map(Object.entries(base).filter((entry): entry is [string, LiveReading] => entry[1] != null));
}

function contact(nowMs: number, patch: Partial<AisContact> = {}): AisContact {
  return {
    id: "vessels.urn:mrn:imo:mmsi:239000001",
    name: "Aegean Star",
    mmsi: "239000001",
    latitude: 38.9,
    longitude: 20.52,
    cogRad: 0,
    sogMps: 6 * KN,
    updatedAt: nowMs,
    ...patch,
  };
}

function instant(nowMs: number, live = liveAt(nowMs), contacts: AisContact[] = [contact(nowMs)]) {
  return instantFromLive({ nowMs, live, paths: {}, contacts, limits: DEFAULT_AIS_LIMITS });
}

function text(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function quality(root: Element, source: string): string | undefined {
  return (root.querySelector(`[data-source="${source}"]`) as HTMLElement | null)?.dataset.quality;
}

test("live readings become an evidence instant in Signal K units with nulls, never zeros", () => {
  const built = instant(T0, liveAt(T0, { "navigation.headingTrue": undefined, "environment.wind.angleTrueWater": undefined }), [
    contact(T0, { cogRad: undefined, latitude: undefined }),
  ]);
  assert.equal(built.own.latitude, 38.9);
  assert.equal(built.own.headingRad, null);
  assert.equal(built.own.observedAtMs, T0);
  assert.deepEqual(built.wind, { speedTrueMps: 17 * KN, angleTrueWaterRad: null, observedAtMs: T0 });
  assert.equal(built.contacts[0].cogRad, null);
  assert.equal(built.contacts[0].latitude, null);
  assert.equal(built.contacts[0].observedAtMs, T0);

  const empty = instantFromLive({ nowMs: T0, live: new Map(), contacts: [], limits: DEFAULT_AIS_LIMITS });
  assert.deepEqual(empty.own, { latitude: null, longitude: null, cogRad: null, sogMps: null, headingRad: null, observedAtMs: null });
  assert.equal(empty.wind, null);

  // A present but malformed reading becomes NaN so the observer labels it invalid.
  const bad = instant(T0, liveAt(T0, { "navigation.speedOverGround": { value: "fast", at: T0 }, "navigation.position": { value: {}, at: T0 } }));
  assert.ok(Number.isNaN(bad.own.sogMps));
  assert.ok(Number.isNaN(bad.own.latitude));

  // Old motion readings are not presented as current.
  const old = instant(T0, liveAt(T0, { "navigation.courseOverGroundTrue": { value: 1, at: T0 - 60_000 } }));
  assert.equal(old.own.cogRad, null);

  // Configured paths are honoured.
  const custom = instantFromLive({
    nowMs: T0,
    live: new Map([["navigation.headingMagnetic", { value: 0.5, at: T0 }]]),
    paths: { heading: "navigation.headingMagnetic" },
    contacts: [],
    limits: DEFAULT_AIS_LIMITS,
  });
  assert.equal(custom.own.headingRad, 0.5);
});

test("source cards show quality and age, and all-valid coverage has no degraded banner", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0 + 3_000);
  for (const source of ["own-fix", "own-motion", "heading", "wind", "ais"]) assert.equal(quality(root, source), "valid", source);
  assert.equal(root.querySelector(".wk-degraded"), null);
  assert.match(text(root.querySelector('[data-source="wind"] .wk-age')), /Last data 0 s ago/);
  assert.match(text(root.querySelector('[data-source="ais"]')), /1 contact tracked/);
  assert.match(text(root.querySelector(".wk-advisory")), /Observer · Advisory only — independent of alarms/);
  assert.equal((root.querySelector(".wk-origin") as HTMLElement).dataset.origin, "simulated");
});

test("empty AIS is shown as missing, never as clear water, and marks coverage degraded", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0, liveAt(T0), []), "observed");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assert.equal(quality(root, "ais"), "missing");
  assert.match(text(root.querySelector('[data-source="ais"]')), /No AIS reports\. Silence is not clear water\./);
  assert.match(text(root.querySelector(".wk-degraded")), /AIS traffic missing/);
  assert.match(text(root.querySelector(".wk-concerns")), /absence is not reassurance/);
  assert.equal(text(root.querySelector(".wk-origin")), "Observed data");
  assert.doesNotMatch(text(root), /clear water\b(?!\.)/);
});

test("a stopped feed visibly goes valid, stale, then missing through live ages and tick()", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  const frozen = liveAt(T0);
  const contacts = [contact(T0)];
  bridge.sample(instant(T0 + 20_000, frozen, contacts), "simulated");
  let root = renderWatchkeeper(bridge.snapshot(), T0 + 20_000);
  assert.equal(quality(root, "own-fix"), "stale");
  assert.equal(quality(root, "own-motion"), "stale");
  assert.equal(quality(root, "heading"), "stale");
  assert.equal(quality(root, "wind"), "stale");
  assert.equal(quality(root, "ais"), "valid");
  assert.match(text(root.querySelector(".wk-degraded")), /Own position stale.*True wind stale/);
  assert.match(text(root.querySelector('[data-source="wind"] .wk-age')), /20 s ago/);

  bridge.tick(T0 + 200_000);
  root = renderWatchkeeper(bridge.snapshot(), T0 + 200_000);
  assert.equal(quality(root, "ais"), "stale");
  assert.match(text(root.querySelector('[data-source="ais"] .wk-age')), /3 min ago/);

  bridge.tick(T0 + 700_000);
  root = renderWatchkeeper(bridge.snapshot(), T0 + 700_000);
  assert.equal(quality(root, "ais"), "missing");
  const history = text(root.querySelector(".wk-history"));
  assert.match(history, /AIS traffic: Stale → Missing/);
  assert.match(history, /True wind: Valid → Stale/);
});

test("open concerns show kind, subject, evidence values, provenance and timestamps", () => {
  const bridge = createWatchkeeperBridge();
  const speeds = [17, 17, 18, 20, 21.5, 23, 23.5];
  const angles = [60, 60, 62, 66, 71, 76, 76];
  speeds.forEach((kn, i) => {
    const now = T0 + i * 60_000;
    bridge.sample(
      instant(now, liveAt(now, { "environment.wind.speedTrue": { value: kn * KN, at: now }, "environment.wind.angleTrueWater": { value: angles[i] * DEG, at: now } })),
      "simulated",
    );
  });
  const root = renderWatchkeeper(bridge.snapshot(), T0 + 360_000);
  const concerns = [...root.querySelectorAll(".wk-concern")] as HTMLElement[];
  assert.deepEqual(concerns.map((node) => node.dataset.kind), ["wind-rising", "wind-shift"]);
  assert.match(text(concerns[0]), /Wind rising · Wind/);
  assert.match(text(concerns[0]), /TWS 17\.0 → 23\.5 kn over 5 min · 6 samples · simulated/);
  assert.match(text(concerns[1]), /TWD 070° → 086°/);
  assert.match(text(concerns[0]), /Open since \d\d:\d\d:\d\d · evidence \d\d:\d\d:\d\d–\d\d:\d\d:\d\d/);
  assert.match(text(root.querySelector(".wk-history")), /Opened · Wind rising · Wind/);
});

test("withheld assessments are listed once with their reason", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0, liveAt(T0, { "navigation.headingTrue": undefined }), [contact(T0, { sogMps: 0.1 })]), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  const reasons = ([...root.querySelectorAll(".wk-withheld li")] as HTMLElement[]).map((node) => node.dataset.reason);
  assert.deepEqual(reasons, ["contact-too-slow", "heading-missing"]);
  assert.match(text(root.querySelector(".wk-withheld")), /Wind shift · Wind — heading missing/);
  assert.match(text(root.querySelector(".wk-withheld")), /Contact course change · Aegean Star — contact too slow/);
});

test("contact concerns name the vessel and describe CPA in nautical miles", () => {
  const line = describeEvidence({
    kind: "contact-closing",
    evidence: { origin: "observed", unit: "m", fromMs: T0, toMs: T0 + 120_000, from: 1852, to: 1111, samples: 5 },
  });
  assert.equal(line, "CPA 1.00 → 0.60 NM over 2 min · 5 samples · observed");
});

test("an observer failure is shown calmly, keeps the last observation, and recovers", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0 + 60_000), "simulated");
  bridge.sample(instant(T0), "simulated");
  const failed = bridge.snapshot();
  assert.match(failed.failure?.message ?? "", /back in time/);
  assert.equal(failed.observation?.nowMs, T0 + 60_000);
  const root = renderWatchkeeper(failed, T0);
  assert.match(text(root.querySelector(".wk-failure")), /Observer stopped: .*Deterministic alarms keep running independently\./);
  bridge.sample(instant(T0 + 5_000), "simulated");
  assert.equal(bridge.snapshot().failure, null);
  assert.equal(bridge.snapshot().observation?.nowMs, T0 + 5_000);
});

test("switching between simulated and observed starts a separate watch", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  bridge.sample(instant(T0 + 2_000), "observed");
  const snapshot = bridge.snapshot();
  assert.equal(snapshot.origin, "observed");
  assert.equal(snapshot.observation?.origin, "observed");
  assert.deepEqual(snapshot.history, []);
});

test("before any sample the panel waits and the view key moves with the clock", () => {
  const bridge = createWatchkeeperBridge();
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assert.equal(text(root.querySelector(".wk-empty")), "Waiting for the first observation.");
  assert.notEqual(watchkeeperViewKey(bridge.snapshot(), T0), watchkeeperViewKey(bridge.snapshot(), T0 + 1_000));
  assert.equal(watchkeeperViewKey(bridge.snapshot(), T0), watchkeeperViewKey(bridge.snapshot(), T0 + 400));
  assert.equal(formatAge(null), "no data");
  assert.equal(formatAge(125_000), "2 min ago");
});

test("the panel has no action controls: only local context and sail-state inputs, no alarm styling, no command words", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  bridge.sample(instant(T0 + 20_000, liveAt(T0)), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0 + 20_000);
  assert.equal(root.querySelectorAll("button, select, textarea, form, a, [data-ack], [data-page], [onclick], [role=button]").length, 0);
  const inputs = [...root.querySelectorAll("[data-watchkeeper-constraint]")] as HTMLInputElement[];
  assert.equal(inputs.length, 4);
  assert.deepEqual(inputs.map((i) => i.dataset.watchkeeperConstraint), ["seaRoomVerified", "depthClear", "visibilityClear", "windLimitsKnown"]);
  assert.ok(inputs.every((i) => i.type === "checkbox" && !i.checked), "every context box starts unconfirmed");
  const all = [...root.querySelectorAll("input")] as HTMLInputElement[];
  assert.ok(all.every((i) => i.dataset.watchkeeperConstraint || i.dataset.watchkeeperSail), "every input is local context or sail state");
  const modes = all.filter((i) => i.dataset.watchkeeperSail === "mode");
  assert.deepEqual(modes.map((i) => [i.type, i.value, i.checked]), [["radio", "unknown", true], ["radio", "sailing", false], ["radio", "motorsailing", false], ["radio", "motoring", false]]);
  assert.equal(all.length, 8, "sail rows stay hidden while the mode is unknown");
  for (const node of [root, ...root.querySelectorAll("*")] as HTMLElement[]) {
    assert.doesNotMatch(node.className || "", /alarm|danger|banner/i);
  }
  root.querySelector(".wk-note")?.remove();
  assert.doesNotMatch(text(root), /\b(acknowledge|engage|steer|autopilot|send route)\b/i);
});

test("the Watchkeeper page is reachable from the launcher and #watchkeeper, and has no Manage panel", () => {
  assert.equal(WATCHKEEPER_PAGE, "watchkeeper");
  assert.ok(launcherItems([]).some((item) => item.id === "watchkeeper" && item.name === "Watchkeeper"));
  assert.equal(pageFromHash("#watchkeeper", []), "watchkeeper");
  assert.equal(manageButtonVisible("watchkeeper"), false);
});

test("the view and its stylesheet stay apart from the alarm engine and alarm colours", () => {
  const source = readFileSync(new URL("../src/watchkeeper-view.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(imports.filter((spec) => !/^\.\/(ais|watchkeeper-[a-z-]+)$/.test(spec)), []);
  const css = readFileSync(new URL("../src/watchkeeper.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /--alarm|--header-alarm|\.alarm/);
});

// ---- Phase 3 advisory panel -------------------------------------------------------------------

const R = 6_371_000;
const BASE = { latitude: 38.9, longitude: 20.5 };
const AT0 = LOG_EPOCH_MS;
const PRIMARY = "vessels.urn:mrn:imo:mmsi:239000101";
const SECOND = "vessels.urn:mrn:imo:mmsi:239000202";

function at(northM: number, eastM: number) {
  return {
    latitude: BASE.latitude + northM / R / DEG,
    longitude: BASE.longitude + eastM / (R * Math.cos(BASE.latitude * DEG)) / DEG,
  };
}

/**
 * Same geometry as the advisory replay tests: own ship north at 6 kn, a crosser on the starboard bow that
 * turns west at 120 s (CPA about 0.35 NM, about 17 minutes out at 180 s), and optionally a second southbound vessel.
 */
function encounter(t: number, opts: { second?: boolean; turnAwayAt?: number } = {}) {
  const nowMs = AT0 + t * 1000;
  const turnNorth = 6 * KN * 120 + 3852;
  const turnEast = 4056;
  let north: number;
  let east: number;
  let cog: number;
  if (t <= 120) {
    north = turnNorth - 8 * KN * Math.cos(330 * DEG) * (120 - t);
    east = turnEast - 8 * KN * Math.sin(330 * DEG) * (120 - t);
    cog = 330 * DEG;
  } else if (opts.turnAwayAt == null || t <= opts.turnAwayAt) {
    north = turnNorth;
    east = turnEast - 8 * KN * (t - 120);
    cog = 270 * DEG;
  } else {
    north = turnNorth;
    east = turnEast - 8 * KN * (opts.turnAwayAt - 120) + 8 * KN * (t - opts.turnAwayAt);
    cog = 90 * DEG;
  }
  const contacts: AisContact[] = [
    { id: PRIMARY, name: "Crosser", mmsi: "239000101", ...at(north, east), cogRad: cog, sogMps: 8 * KN, updatedAt: nowMs },
  ];
  if (opts.second) {
    contacts.push({ id: SECOND, name: "Second", mmsi: "239000202", ...at(4000 - 6 * KN * t, 1500), cogRad: 180 * DEG, sogMps: 6 * KN, updatedAt: nowMs });
  }
  const live = new Map<string, LiveReading>(
    Object.entries({
      "navigation.position": { value: at(6 * KN * t, 0), at: nowMs },
      "navigation.courseOverGroundTrue": { value: 0, at: nowMs },
      "navigation.speedOverGround": { value: 6 * KN, at: nowMs },
      "navigation.headingTrue": { value: 0, at: nowMs },
      "environment.wind.speedTrue": { value: 17 * KN, at: nowMs },
      "environment.wind.angleTrueWater": { value: -125 * DEG, at: nowMs },
    }),
  );
  return { nowMs, live, contacts };
}

function runTo(bridge: ReturnType<typeof createWatchkeeperBridge>, untilS: number, opts: Parameters<typeof encounter>[1] = {}, fromS = 0) {
  for (let t = fromS; t <= untilS; t += 30) {
    const e = encounter(t, opts);
    bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, paths: {}, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
  }
}

const CONFIRM_ALL = ["seaRoomVerified", "depthClear", "visibilityClear", "windLimitsKnown"] as const;

test("advisory: default unconfirmed context withholds options with the exact reasons and shows the hazard", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 180);
  const snapshot = bridge.snapshot();
  assert.deepEqual(snapshot.constraints, { seaRoomVerified: null, depthClear: null, visibilityClear: null, windLimitsKnown: null });
  assert.equal(snapshot.advisory.current?.status, "suppressed");
  const root = renderWatchkeeper(snapshot, AT0 + 180_000);
  const section = root.querySelector("[data-watchkeeper-advisory]") as HTMLElement;
  assert.match(text(section.querySelector("h2")), /Advisory \(skipper review\)/);
  assert.match(text(section), /Review only — nothing is sent to the boat/);
  assert.match(text(section), /Skipper-confirmed context \(local view only\)/);
  assert.match(text(section.querySelector(".wk-context-note")), /only unlocks option evaluation in this view\. It sends no commands, changes no alarms/);
  const reasons = ([...section.querySelectorAll(".wk-options-withheld li")] as HTMLElement[]).map((li) => li.dataset.reason);
  assert.deepEqual(reasons, ["sea-room-unverified", "depth-unverified", "visibility-unverified", "wind-limits-unverified"]);
  assert.equal(section.querySelectorAll(".wk-option").length, 0, "no option is shown while context is unconfirmed");
  assert.match(text(section), /AIS contact Crosser to starboard has a projected closest approach of 0\.3\d NM/);
  assert.match(text(section), /Options withheld until confirmed: sea room unverified/);
  assert.match(text(section.querySelector(".wk-provenance")), /Simulated data · live#1 · opened .* from \d+ concerns?/);
});

test("advisory: confirming the four local toggles evaluates and renders review options, including the second-contact conflict", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 180, { second: true });
  document.body.replaceChildren();
  const root = renderWatchkeeper(bridge.snapshot(), AT0 + 180_000);
  document.body.append(root);
  for (const name of CONFIRM_ALL) {
    const box = document.querySelector(`[data-watchkeeper-constraint="${name}"]`) as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  }
  // The change handler re-renders in place from the refreshed snapshot.
  const live = document.querySelector(".watchkeeper") as HTMLElement;
  assert.notEqual(live, root, "the panel was re-rendered");
  assert.ok(([...live.querySelectorAll("[data-watchkeeper-constraint]")] as HTMLInputElement[]).every((box) => box.checked));
  const snapshot = bridge.snapshot();
  assert.equal(snapshot.advisory.current?.status, "options");
  assert.deepEqual(snapshot.constraints, { seaRoomVerified: true, depthClear: true, visibilityClear: true, windLimitsKnown: true });
  assert.equal(live.querySelectorAll(".wk-options-withheld").length, 0);
  const options = [...live.querySelectorAll(".wk-option")] as HTMLElement[];
  assert.deepEqual(options.map((o) => o.dataset.option), ["hold", "starboard-15", "starboard-30", "port-15", "port-30", "reduce-speed"]);
  const byId = (id: string) => options.find((o) => o.dataset.option === id)!;
  assert.equal(byId("starboard-30").dataset.outcome, "conflicted");
  assert.match(text(byId("starboard-30")), /Second-contact conflict/);
  assert.match(text(byId("starboard-30")), /Conflicts with Second: projected CPA 0\.\d\d NM in \d+ min \(\d\.\d\d NM if present course is held\)/);
  assert.equal(byId("starboard-15").dataset.outcome, "clear");
  assert.match(text(byId("starboard-15")), /Listed first for review/);
  assert.equal(byId("reduce-speed").dataset.outcome, "clear");
  assert.equal(byId("port-15").dataset.outcome, "insufficient");
  assert.match(text(live.querySelector(".wk-options h3")), /projections, not instructions/);
  assert.match(text(live), /Options to review/);

  // Clearing one box withdraws the options again and goes back to the exact reason.
  const depth = live.querySelector('[data-watchkeeper-constraint="depthClear"]') as HTMLInputElement;
  depth.checked = false;
  depth.dispatchEvent(new Event("change", { bubbles: true }));
  const after = document.querySelector(".watchkeeper") as HTMLElement;
  assert.deepEqual(([...after.querySelectorAll(".wk-options-withheld li")] as HTMLElement[]).map((li) => li.dataset.reason), ["depth-unverified"]);
  assert.equal(bridge.snapshot().advisory.recent[0].withdrawalReason, "constraints-unverified");
  document.body.replaceChildren();
});

test("advisory: confirmations are local, in memory, and reset by a new watch", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 60);
  bridge.setConstraint("seaRoomVerified", true);
  assert.equal(bridge.snapshot().constraints.seaRoomVerified, true);
  bridge.setConstraint("seaRoomVerified", false);
  assert.equal(bridge.snapshot().constraints.seaRoomVerified, null, "unchecking returns to unconfirmed, never to a stated 'not clear'");
  bridge.setConstraint("depthClear", true);
  const e = encounter(90);
  bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "observed");
  assert.deepEqual(bridge.snapshot().constraints, { seaRoomVerified: null, depthClear: null, visibilityClear: null, windLimitsKnown: null });
  assert.equal(createWatchkeeperBridge().snapshot().constraints.depthClear, null, "a fresh bridge, as after a reload, is unconfirmed");
  const source = readFileSync(new URL("../src/watchkeeper-view.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest/);
});

test("advisory: a withdrawn advisory leaves a calm history with the reason", () => {
  const bridge = createWatchkeeperBridge();
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  runTo(bridge, 270, { turnAwayAt: 270 });
  assert.equal(bridge.snapshot().advisory.current?.kind, "traffic");
  assert.equal(bridge.snapshot().advisory.recent.length, 0);
  // Constraints were confirmed before the first sample; a new watch resets them, so confirm again after the first sample.
  const bridge2 = createWatchkeeperBridge();
  runTo(bridge2, 0);
  for (const name of CONFIRM_ALL) bridge2.setConstraint(name, true);
  runTo(bridge2, 300, { turnAwayAt: 270 }, 30);
  const snapshot = bridge2.snapshot();
  assert.equal(snapshot.advisory.recent.length, 1);
  assert.equal(snapshot.advisory.recent[0].withdrawalReason, "cleared");
  const root = renderWatchkeeper(snapshot, AT0 + 300_000);
  const recent = root.querySelector(".wk-recent") as HTMLElement;
  assert.match(text(recent.querySelector("h3")), /Recent advisories and withdrawals/);
  const row = recent.querySelector(".wk-withdrawn") as HTMLElement;
  assert.equal(row.dataset.reason, "cleared");
  assert.match(text(row), /Withdrawn · traffic · Crosser · condition cleared/);
  assert.match(text(row), /past its closest point or no longer closing/);
  // The replacement is only a conditions brief with no options.
  assert.equal(snapshot.advisory.current?.kind, "conditions");
  assert.equal(root.querySelectorAll(".wk-option").length, 0);
});

test("advisory: with nothing open the panel is calm and says when coverage is degraded", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0, liveAt(T0), []), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assert.match(text(root.querySelector(".wk-advice .wk-empty")), /No advisory open\. Coverage is degraded, so absence is not reassurance\./);
  assert.equal(root.querySelector(".wk-recent"), null);
  const healthy = createWatchkeeperBridge();
  healthy.sample(instant(T0), "simulated");
  assert.equal(text(renderWatchkeeper(healthy.snapshot(), T0).querySelector(".wk-advice .wk-empty")), "No advisory open.");
});

test("advisory: an advisor failure is isolated from the observer display and hides the advisory", () => {
  let failing = false;
  const bridge = createWatchkeeperBridge({
    adviseStep: (state, observation, evidence, context): ReturnType<typeof adviseGuardedReal> => {
      if (failing) return { ok: false, state, failure: { atMs: observation.nowMs, message: "advisor test failure" } };
      return adviseGuardedReal(state, observation, evidence, context);
    },
  });
  runTo(bridge, 0);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  runTo(bridge, 180, {}, 30);
  assert.equal(bridge.snapshot().advisory.current?.status, "options");
  failing = true;
  runTo(bridge, 210, {}, 210);
  const snapshot = bridge.snapshot();
  assert.equal(snapshot.failure, null, "the observer is unaffected");
  assert.equal(snapshot.observation?.nowMs, AT0 + 210_000);
  assert.equal(snapshot.advisory.current, null, "a stale advisory is not shown as current");
  const root = renderWatchkeeper(snapshot, AT0 + 210_000);
  assert.match(text(root.querySelector(".wk-advice .wk-failure")), /Advisory stopped: advisor test failure\. Deterministic alarms keep running independently\./);
  assert.equal(root.querySelectorAll(".wk-advice .wk-option").length, 0);
  assert.equal(quality(root, "own-fix"), "valid");
  assert.ok(root.querySelector(".wk-sources"), "observer sections are still rendered");
  assert.ok(root.querySelector(".wk-concerns"));
  failing = false;
  runTo(bridge, 240, {}, 240);
  assert.equal(bridge.snapshot().advisory.failure, null);
  assert.ok(bridge.snapshot().advisory.current);
});

test("advisory: an observer failure withholds the advisory, and a backwards clock starts a clean watch", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 0);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  runTo(bridge, 180, {}, 30);
  assert.ok(bridge.snapshot().advisory.current);
  const early = encounter(60);
  bridge.sample(instantFromLive({ nowMs: early.nowMs, live: early.live, contacts: early.contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
  let root = renderWatchkeeper(bridge.snapshot(), AT0 + 180_000);
  assert.match(text(root.querySelector(".wk-failure")), /Observer stopped/);
  assert.match(text(root.querySelector(".wk-advice")), /Advisory withheld while the observer is stopped\./);
  assert.equal(root.querySelectorAll(".wk-option").length, 0);
  const next = encounter(300);
  bridge.sample(instantFromLive({ nowMs: next.nowMs, live: next.live, contacts: next.contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
  const snapshot = bridge.snapshot();
  assert.equal(snapshot.failure, null);
  assert.equal(snapshot.advisory.current, null);
  assert.deepEqual(snapshot.advisory.recent, []);
  assert.deepEqual(snapshot.constraints, { seaRoomVerified: null, depthClear: null, visibilityClear: null, windLimitsKnown: null });
  root = renderWatchkeeper(snapshot, AT0 + 300_000);
  assert.equal(root.querySelector(".wk-failure"), null);
});

test("advisory: a stopped feed turns the advisory into a withdrawal through tick()", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 0);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  runTo(bridge, 180, {}, 30);
  assert.equal(bridge.snapshot().advisory.current?.status, "options");
  bridge.tick(AT0 + 200_000);
  const snapshot = bridge.snapshot();
  assert.equal(snapshot.advisory.recent[0].withdrawalReason, "input-stale");
  const root = renderWatchkeeper(snapshot, AT0 + 200_000);
  assert.match(text(root.querySelector(".wk-recent")), /input went stale/);
  assert.equal(root.querySelectorAll(".wk-option").length, 0);
});

test("advisory: the page offers no steering, autopilot, route, alarm-limit or acknowledgement control", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 0);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  runTo(bridge, 300, { second: true, turnAwayAt: 270 }, 30);
  const out = [renderWatchkeeper(bridge.snapshot(), AT0 + 300_000)];
  const early = createWatchkeeperBridge();
  runTo(early, 180, { second: true });
  out.push(renderWatchkeeper(early.snapshot(), AT0 + 180_000));
  for (const root of out) {
    assert.equal(root.querySelectorAll("button, select, textarea, form, a, [data-ack], [onclick], [role=button], [type=submit], [type=button]").length, 0);
    assert.deepEqual(
      ([...root.querySelectorAll("[data-watchkeeper-constraint]")] as HTMLInputElement[]).map((i) => [i.type, i.dataset.watchkeeperConstraint]),
      CONFIRM_ALL.map((name) => ["checkbox", name]),
    );
    for (const input of [...root.querySelectorAll("input")] as HTMLInputElement[]) {
      assert.ok(input.type === "checkbox" || input.type === "radio", input.type);
      assert.ok(input.dataset.watchkeeperConstraint || input.dataset.watchkeeperSail);
    }
    for (const node of [root, ...root.querySelectorAll("*")] as HTMLElement[]) {
      assert.doesNotMatch(node.className || "", /alarm|danger|banner|ack\b/i);
      for (const attr of Object.keys(node.dataset ?? {})) assert.doesNotMatch(attr, /command|steer|autopilot|route|acknowledge|ack$|alarmLimit/i);
    }
    root.querySelector(".wk-note")?.remove();
    assert.doesNotMatch(text(root), /\b(acknowledge|engage|steer|autopilot|send route|alarm limit)\b/i);
  }
});

test("advisory view: source and stylesheet stay clear of storage, network and alarm colours", () => {
  const css = readFileSync(new URL("../src/watchkeeper.css", import.meta.url), "utf8");
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /--alarm|--header-alarm|\.alarm|banner/);
  assert.match(css, /\[data-theme="night"\] \.watchkeeper/);
  assert.match(css, /\.wk-advice/);
  for (const file of ["../src/watchkeeper-view.ts", "../src/watchkeeper.css"]) {
    assert.equal(readFileSync(new URL(file, import.meta.url), "utf8").includes("\r"), false, file);
  }
});

// ---- Point of sail and sail state ---------------------------------------------------------------

test("point of sail: the header chip shows the live point of sail, or that it is unavailable", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 0);
  let root = renderWatchkeeper(bridge.snapshot(), AT0);
  const chip = root.querySelector(".wk-pos") as HTMLElement;
  assert.equal(text(chip), "Port broad reach · TWA −125°");
  assert.equal(chip.dataset.pointOfSail, "broad-reach");
  const noWind = createWatchkeeperBridge();
  noWind.sample(instant(T0, liveAt(T0, { "environment.wind.speedTrue": undefined, "environment.wind.angleTrueWater": undefined })), "simulated");
  root = renderWatchkeeper(noWind.snapshot(), T0);
  assert.equal(text(root.querySelector(".wk-pos")), "Point of sail unavailable");
  assert.equal(text(renderWatchkeeper(createWatchkeeperBridge().snapshot(), T0).querySelector(".wk-pos")), "Point of sail unavailable");
  bridge.tick(AT0 + 30_000);
  assert.equal(text(renderWatchkeeper(bridge.snapshot(), AT0 + 30_000).querySelector(".wk-pos")), "Point of sail unavailable", "stale wind");
});

function pick(selector: string) {
  const input = document.querySelector(selector) as HTMLInputElement;
  assert.ok(input, selector);
  input.checked = input.type === "checkbox" ? !input.checked : true;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return document.querySelector(".watchkeeper") as HTMLElement;
}

test("sail state: Sailing reveals the HR38 rows, Motoring hides them and clears sailing-only flags", () => {
  // Port run (TWA -170): 15° and 30° to starboard would gybe.
  const bridge = createWatchkeeperBridge();
  const runInstant = (t: number) => {
    const e = encounter(t);
    e.live.set("environment.wind.angleTrueWater", { value: -170 * DEG, at: e.nowMs });
    return instantFromLive({ nowMs: e.nowMs, live: e.live, paths: {}, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS });
  };
  bridge.sample(runInstant(0), "simulated");
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  for (let t = 30; t <= 180; t += 30) bridge.sample(runInstant(t), "simulated");
  assert.equal(bridge.snapshot().advisory.current?.status, "options");
  document.body.replaceChildren(renderWatchkeeper(bridge.snapshot(), AT0 + 180_000));
  let root = document.querySelector(".watchkeeper") as HTMLElement;
  assert.match(text(root.querySelector(".wk-sail legend")), /Sail state \(local view only\)/);
  assert.equal(root.querySelectorAll('[data-watchkeeper-sail="mainsail"]').length, 0);
  const stbd = () => root.querySelector('[data-option="starboard-30"]') as HTMLElement;
  assert.equal(stbd().dataset.outcome, "sailing-check");
  assert.match(text(stbd()), /a gybe is required/);

  root = pick('[data-watchkeeper-sail="mode"][value="sailing"]');
  assert.equal(bridge.snapshot().sailState.mode, "sailing");
  assert.equal(bridge.snapshot().sailState.source, "skipper-manual");
  const values = (key: string) => ([...root.querySelectorAll(`[data-watchkeeper-sail="${key}"]`)] as HTMLInputElement[]).map((i) => i.value);
  assert.deepEqual(values("mainsail"), ["down", "full", "r1", "r2", "r3"]);
  assert.deepEqual(values("genoa"), ["off", "full", "reefed"]);
  for (const key of ["staysail", "drifter", "poledOut"]) assert.equal(root.querySelectorAll(`[data-watchkeeper-sail="${key}"]`).length, 1, key);
  assert.match(text(root.querySelector(".wk-sail")), /Down\s*Full\s*R1\s*R2\s*R3/);
  assert.match(text(root.querySelector(".wk-sail")), /Staysail\s*Drifter\s*Poled out/);

  root = pick('[data-watchkeeper-sail="mainsail"][value="r2"]');
  root = pick('[data-watchkeeper-sail="genoa"][value="full"]');
  root = pick('[data-watchkeeper-sail="poledOut"]');
  assert.deepEqual(bridge.snapshot().sailState, { source: "skipper-manual", mode: "sailing", mainsail: "r2", genoa: "full", staysail: false, drifter: false, poledOut: true });
  assert.ok((root.querySelector('[data-watchkeeper-sail="poledOut"]') as HTMLInputElement).checked);
  assert.match(text(stbd()), /a sail change is needed/);
  assert.match(text(root.querySelector(".wk-advice-lines")), /Sail state \(skipper-declared\): sailing · main R2 · genoa full · poled out\./);

  root = pick('[data-watchkeeper-sail="mode"][value="motoring"]');
  assert.equal(root.querySelectorAll('[data-watchkeeper-sail="mainsail"], [data-watchkeeper-sail="poledOut"]').length, 0, "sail rows hidden");
  assert.notEqual(stbd().dataset.outcome, "sailing-check");
  assert.doesNotMatch(text(stbd()), /gybe|sail change/);
  assert.match(text(root.querySelector(".wk-sail")), /Motoring: gybe, tack and sail-change checks are not applied\./);

  root = pick('[data-watchkeeper-sail="mode"][value="unknown"]');
  assert.equal(bridge.snapshot().sailState.source, "unknown");
  assert.equal(stbd().dataset.outcome, "sailing-check");
  document.body.replaceChildren();
});

test("sail state: local only, reset by a new watch, never sent anywhere", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 30);
  bridge.setSailState({ mode: "sailing", mainsail: "full" });
  assert.equal(bridge.snapshot().sailState.mainsail, "full");
  const e = encounter(60);
  bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "observed");
  assert.deepEqual(bridge.snapshot().sailState, { source: "unknown", mode: "unknown", mainsail: "down", genoa: "off", staysail: false, drifter: false, poledOut: false });
  assert.equal(createWatchkeeperBridge().snapshot().sailState.mode, "unknown");
});
