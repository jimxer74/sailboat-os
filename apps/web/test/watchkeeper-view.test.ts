import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { LOG_EPOCH_MS } from "../../../services/fake-boat/src/scenario.ts";
import { DEFAULT_AIS_LIMITS, type AisContact } from "../src/ais.ts";
import { manageButtonVisible } from "../src/manage-panel.ts";
import { launcherItems, pageFromHash, WATCHKEEPER_PAGE } from "../src/home.ts";
import {
  CONTEXT_VALID_MS,
  OPTION_LIMITS,
  createWatchkeeperBridge,
  decisionCards,
  MAX_DECISION_CARDS,
  sparkline,
  watchStatus,
  describeEvidence,
  formatAge,
  instantFromLive,
  renderWatchkeeper,
  mountWatchkeeper,
  watchkeeperViewKey,
  type LiveReading,
} from "../src/watchkeeper-view.ts";
import { adviseGuarded as adviseGuardedReal } from "../src/watchkeeper-advisory.ts";
import { DISPLAY_ONLY_EXECUTOR, actionFromOption, type WatchkeeperActionExecutor } from "../src/watchkeeper-actions.ts";
import { WATCHKEEPER_SCENARIOS } from "../src/watchkeeper-scenarios.ts";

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

/** Every interactive control is local context, sail state or bench replay. There are no links or forms. */
function assertOnlyLocalControls(root: Element): void {
  const controls = [...root.querySelectorAll("button, select, input, textarea, form, a")] as HTMLElement[];
  assert.ok(controls.length > 0);
  for (const control of controls) {
    const d = control.dataset;
    assert.ok(d.watchkeeperConstraint || d.watchkeeperSail || d.watchkeeperReplay || d.watchkeeperDecision, "unlabelled control: " + control.outerHTML.slice(0, 80));
    if (d.watchkeeperDecision) assert.ok(["acknowledge", "snooze", "unsnooze", "accept", "cancel"].includes(d.watchkeeperDecision), d.watchkeeperDecision);
    assert.ok(["input", "select", "button"].includes(control.tagName.toLowerCase()), control.tagName);
    if (control.tagName.toLowerCase() === "button") assert.equal(control.getAttribute("type"), "button");
    if (d.watchkeeperReplay) assert.ok(["select", "prev", "play", "next", "reset"].includes(d.watchkeeperReplay), d.watchkeeperReplay);
  }
  for (const node of [root, ...root.querySelectorAll("*")] as HTMLElement[]) {
    assert.doesNotMatch(node.getAttribute("class") || "", /alarm|danger|banner|ack\b/i);
  }
}

/**
 * Text with the local decision-card controls (Acknowledge, Snooze, Accept, Cancel) and the accepted
 * confirmation removed, for the "no command words" checks. Those controls are local view state only.
 */
function textWithoutDecisionControls(root: Element): string {
  const copy = root.cloneNode(true) as Element;
  for (const node of [...copy.querySelectorAll("[data-watchkeeper-decision], .wk-accepted, .wk-card-state, .wk-note")]) node.remove();
  return text(copy);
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
  // 25 s: past the 15 s position limit and the shared 20 s stream limit that the wind now follows.
  bridge.sample(instant(T0 + 25_000, frozen, contacts), "simulated");
  let root = renderWatchkeeper(bridge.snapshot(), T0 + 25_000);
  assert.equal(quality(root, "own-fix"), "stale");
  assert.equal(quality(root, "own-motion"), "stale");
  assert.equal(quality(root, "heading"), "stale");
  assert.equal(quality(root, "wind"), "stale");
  assert.equal(quality(root, "ais"), "valid");
  assert.match(text(root.querySelector(".wk-degraded")), /Own position stale.*True wind stale/);
  assert.match(text(root.querySelector('[data-source="wind"] .wk-age')), /25 s ago/);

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
  assert.equal(root.querySelectorAll("textarea, form, a, [data-ack], [data-page], [onclick], [role=button]").length, 0);
  assertOnlyLocalControls(root);
  const inputs = [...root.querySelectorAll("[data-watchkeeper-constraint]")] as HTMLInputElement[];
  assert.equal(inputs.length, 4);
  assert.deepEqual(inputs.map((i) => i.dataset.watchkeeperConstraint), ["seaRoomVerified", "depthClear", "visibilityClear", "windLimitsKnown"]);
  assert.ok(inputs.every((i) => i.type === "checkbox" && !i.checked), "every context box starts unconfirmed");
  const all = [...root.querySelectorAll("input")] as HTMLInputElement[];
  assert.ok(all.every((i) => i.dataset.watchkeeperConstraint || i.dataset.watchkeeperSail), "every input is local context or sail state");
  assert.deepEqual(([...root.querySelectorAll("[data-watchkeeper-replay]")] as HTMLElement[]).map((n) => n.dataset.watchkeeperReplay), ["select"]);
  const modes = all.filter((i) => i.dataset.watchkeeperSail === "mode");
  assert.deepEqual(modes.map((i) => [i.type, i.value, i.checked]), [["radio", "unknown", true], ["radio", "sailing", false], ["radio", "motorsailing", false], ["radio", "motoring", false]]);
  assert.equal(all.length, 8, "sail rows stay hidden while the mode is unknown");
  for (const node of [root, ...root.querySelectorAll("*")] as HTMLElement[]) {
    assert.doesNotMatch(node.getAttribute("class") || "", /alarm|danger|banner/i);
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
  assert.deepEqual(imports.filter((spec) => !/^(\.\/(ais|watchkeeper-[a-z-]+)|@sailboat\/data-quality)$/.test(spec)), []);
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
  // The context form now lives in the Change setup drawer, collapsed by default.
  const drawer = root.querySelector(".wk-setup-drawer") as HTMLElement;
  assert.equal(drawer.tagName.toLowerCase(), "details");
  assert.equal(drawer.hasAttribute("open"), false);
  assert.match(text(drawer), /Skipper-confirmed context \(local view only\)/);
  assert.match(text(drawer.querySelector(".wk-context-note")), /only unlocks option evaluation in this view, for 15 minutes\. It sends no commands, changes no alarms/);
  // One withheld line on the card, and no proposals.
  assert.match(text(section.querySelector(".wk-withheld-line")), /^Can't suggest a course change: sea room not confirmed, depth not confirmed, visibility not confirmed, wind limits not confirmed\./);
  assert.equal(section.querySelectorAll(".wk-proposal").length, 0);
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
  assert.match(text(live), /Options to review \(projections, not instructions\)/);
  // The card shows at most two proposals, each a structured action, clear options only.
  const proposals = [...live.querySelectorAll(".wk-proposal")] as HTMLElement[];
  assert.deepEqual(proposals.map((p) => p.dataset.option), ["starboard-15", "reduce-speed"]);
  assert.match(text(proposals[0]), /^Course 15° to starboard/);
  assert.match(text(proposals[0]), /new heading 015°/);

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
  assert.match(text(row), /Withdrawn · traffic · Crosser · no longer developing/);
  assert.match(text(row), /past its closest point, or no longer closing and outside the AIS warning limits/);
  // The replacement is only a conditions brief with no options.
  assert.equal(snapshot.advisory.current?.kind, "conditions");
  assert.equal(root.querySelectorAll(".wk-option").length, 0);
});

test("advisory: with nothing open the panel is calm and says when coverage is degraded", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0, liveAt(T0), []), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assert.equal(root.querySelector(".wk-advice"), null, "no decision card when nothing is open");
  const status = root.querySelector(".wk-status") as HTMLElement;
  assert.equal(status.dataset.status, "watch");
  assert.match(text(status), /Keep an eye on this.*Coverage degraded: AIS missing\. Silence is not clear water\./);
  assert.match(text(root.querySelector(".wk-concerns")), /absence is not reassurance/);
  assert.equal(root.querySelector(".wk-recent"), null);
  const healthy = createWatchkeeperBridge();
  healthy.sample(instant(T0), "simulated");
  const calm = renderWatchkeeper(healthy.snapshot(), T0);
  assert.equal(calm.querySelector(".wk-advice"), null);
  assert.equal((calm.querySelector(".wk-status") as HTMLElement).dataset.status, "quiet");
  const calmStatus = calm.querySelector(".wk-status") as HTMLElement;
  // Label avoids "All good" (misleading when radar/visual are not surveyed); detail no longer duplicates the label.
  assert.doesNotMatch(text(calmStatus), /All good/);
  assert.equal(text(calmStatus.querySelector(".wk-status-label")), "No developing concerns");
  assert.match(text(calmStatus.querySelector(".wk-status-detail")), /^1 contact tracked/,
    "detail starts with the contacts picture, not a restatement of the label");
  // The coverage caveat is persistent whenever observation data is present.
  assert.match(text(calmStatus.querySelector(".wk-coverage-note")),
    /Radar and visual lookout stay with you — Watchkeeper does not see them\./);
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
    assert.equal(root.querySelectorAll("textarea, form, a, [data-ack], [onclick], [role=button], [type=submit]").length, 0);
    assertOnlyLocalControls(root);
    assert.deepEqual(
      ([...root.querySelectorAll("[data-watchkeeper-constraint]")] as HTMLInputElement[]).map((i) => [i.type, i.dataset.watchkeeperConstraint]),
      CONFIRM_ALL.map((name) => ["checkbox", name]),
    );
    for (const input of [...root.querySelectorAll("input")] as HTMLInputElement[]) {
      assert.ok(input.type === "checkbox" || input.type === "radio", input.type);
      assert.ok(input.dataset.watchkeeperConstraint || input.dataset.watchkeeperSail);
    }
    for (const node of [root, ...root.querySelectorAll("*")] as HTMLElement[]) {
      assert.doesNotMatch(node.getAttribute("class") || "", /alarm|danger|banner|ack\b/i);
      for (const attr of Object.keys(node.dataset ?? {})) assert.doesNotMatch(attr, /command|steer|autopilot|route|acknowledge|ack$|alarmLimit/i);
    }
    assert.doesNotMatch(textWithoutDecisionControls(root), /\b(acknowledge|engage|steer|autopilot|send route|alarm limit)\b/i);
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

// ---- Bench scenario replay ----------------------------------------------------------------------

const replayControl = (root: Element, key: string) => root.querySelector(`[data-watchkeeper-replay="${key}"]`) as HTMLElement | null;

function live(bridge: ReturnType<typeof createWatchkeeperBridge>, origin: "simulated" | "observed" = "simulated") {
  const e = encounter(0);
  bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), origin);
}

function act(selector: string, how: "click" | "change", value?: string): HTMLElement {
  const node = document.querySelector(selector) as HTMLInputElement;
  assert.ok(node, selector);
  if (how === "change") {
    if (node.tagName.toLowerCase() === "select") {
      for (const option of [...node.querySelectorAll("option")] as HTMLOptionElement[]) {
        if (option.getAttribute("value") === value) option.setAttribute("selected", "");
        else option.removeAttribute("selected");
      }
    } else if (node.type === "checkbox") node.checked = !node.checked;
    else node.checked = true;
  }
  node.dispatchEvent(new Event(how, { bubbles: true }));
  return document.querySelector(".watchkeeper") as HTMLElement;
}

test("replay: the strip renders with the live simulated feed and offers the four scenarios", () => {
  const bridge = createWatchkeeperBridge();
  assert.equal(bridge.snapshot().allowReplay, true, "allowed before any sample");
  assert.ok(replayControl(renderWatchkeeper(bridge.snapshot(), T0), "select"), "even before the first observation");
  live(bridge);
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  const strip = root.querySelector(".wk-replay") as HTMLElement;
  assert.match(text(strip.querySelector("h2")), /Bench scenario replay/);
  assert.match(text(strip), /Local bench replay — simulated data only, nothing is sent to the boat/);
  const options = ([...strip.querySelectorAll("option")] as HTMLOptionElement[]).map((o) => [o.value, text(o)]);
  assert.deepEqual(options, [
    ["", "Live simulated feed"],
    ["worked-example", "Crossing + backing wind (gybe withdrawal)"],
    ["second-contact", "Crossing + second-contact conflict"],
    ["target-clears", "Crossing target turns away (withdrawal)"],
    ["sensor-loss", "Heading loss + stale fix + feed stop"],
  ]);
  assert.equal(replayControl(root, "prev"), null, "step controls appear only with a scenario loaded");
  assert.equal(root.querySelector(".wk-replay-badge"), null);
  assert.equal(bridge.snapshot().replay, null);
});

test("replay: it is absent, ignored and dropped when the live feed is observed", () => {
  const bridge = createWatchkeeperBridge();
  live(bridge);
  bridge.selectScenario("second-contact");
  assert.equal(bridge.snapshot().replay?.scenarioId, "second-contact");
  assert.equal(bridge.snapshot().origin, "simulated");
  // Live origin switches to observed: replay is dropped at once, and the live observed watch shows.
  live(bridge, "observed");
  let snapshot = bridge.snapshot();
  assert.equal(snapshot.replay, null);
  assert.equal(snapshot.allowReplay, false);
  assert.equal(snapshot.origin, "observed");
  let root = renderWatchkeeper(snapshot, T0);
  assert.equal(root.querySelector(".wk-replay"), null);
  assert.equal(root.querySelectorAll("[data-watchkeeper-replay]").length, 0);
  assert.equal(root.querySelector(".wk-replay-badge"), null);
  assert.equal(root.querySelector(".wk-origin")!.getAttribute("data-origin"), "observed");
  // Selecting and controlling a scenario does nothing while observed.
  bridge.selectScenario("worked-example");
  bridge.toggleReplayPlay();
  bridge.stepReplay(3);
  assert.equal(bridge.snapshot().replay, null);
  assert.equal(snapshot.onReplay?.({ type: "select", id: "worked-example" })?.replay, null);
  // Back to a simulated feed: the strip returns, idle.
  live(bridge, "simulated");
  snapshot = bridge.snapshot();
  assert.equal(snapshot.allowReplay, true);
  assert.equal(snapshot.replay, null);
  root = renderWatchkeeper(snapshot, T0);
  assert.ok(replayControl(root, "select"));
});

test("replay: second-contact, stepped to the encounter, shows the Second conflict once the context is confirmed", () => {
  const bridge = createWatchkeeperBridge();
  live(bridge);
  document.body.replaceChildren(renderWatchkeeper(bridge.snapshot(), T0));
  let root = act('[data-watchkeeper-replay="select"]', "change", "second-contact");
  assert.equal(bridge.snapshot().replay?.scenarioId, "second-contact");
  assert.match(text(root.querySelector(".wk-replay-badge")), /Simulated replay — bench only/);
  assert.match(text(root.querySelector(".wk-replay-summary")), /“Second”/);
  assert.match(text(root.querySelector(".wk-replay-progress")), /t = 0 s \/ 360 s · Step 1 \/ 13/);
  assert.ok(replayControl(root, "prev")!.hasAttribute("disabled"));
  for (let i = 0; i < 6; i += 1) root = act('[data-watchkeeper-replay="next"]', "click");
  assert.match(text(root.querySelector(".wk-replay-progress")), /t = 180 s \/ 360 s · Step 7 \/ 13/);
  assert.equal(root.querySelector(".wk-origin")!.getAttribute("data-origin"), "simulated");
  assert.equal(root.querySelectorAll(".wk-option").length, 0, "withheld until the context is confirmed");
  assert.equal(root.querySelectorAll(".wk-options-withheld li").length, 4);
  for (const name of CONFIRM_ALL) root = act(`[data-watchkeeper-constraint="${name}"]`, "change");
  const conflicted = root.querySelector('[data-option="starboard-30"]') as HTMLElement;
  assert.equal(conflicted.dataset.outcome, "conflicted");
  assert.match(text(conflicted), /Conflicts with Second: projected CPA 0\.\d\d NM in \d+ min/);
  assert.equal((root.querySelector('[data-option="starboard-15"]') as HTMLElement).dataset.outcome, "clear");
  assert.equal((root.querySelector('[data-option="reduce-speed"]') as HTMLElement).dataset.outcome, "clear");

  // Changing the sail state re-evaluates the current step at once.
  root = act('[data-watchkeeper-sail="mode"][value="sailing"]', "change");
  root = act('[data-watchkeeper-sail="mainsail"][value="full"]', "change");
  root = act('[data-watchkeeper-sail="drifter"]', "change");
  assert.match(text(root.querySelector('[data-option="starboard-15"]')), /a sail change is needed/);
  assert.match(text(root.querySelector('[data-option="starboard-15"]')), /Drifter set — douse\/furl/);
  assert.match(text(root.querySelector(".wk-replay-progress")), /Step 7 \/ 13/, "still at the same step");
  root = act('[data-watchkeeper-sail="mode"][value="motoring"]', "change");
  assert.doesNotMatch(text(root.querySelector('[data-option="starboard-15"]')), /sail change/);
  assert.equal((root.querySelector('[data-option="starboard-30"]') as HTMLElement).dataset.outcome, "conflicted", "traffic is still checked while motoring");
  assert.match(text(root.querySelector(".wk-advice-lines")), /Sail state \(skipper-declared\): motoring/);
  document.body.replaceChildren();
});

test("replay: step back, reset, play on sample(), and returning to the live feed", () => {
  const bridge = createWatchkeeperBridge();
  live(bridge);
  const liveBefore = bridge.snapshot().observation!.nowMs;
  bridge.selectScenario("target-clears");
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  bridge.stepReplay(10);
  assert.equal(bridge.snapshot().replay?.stepIndex, 10);
  assert.equal(bridge.snapshot().advisory.recent[0].withdrawalReason, "cleared", "step 10 is 300 s, after the turn away");
  bridge.stepReplay(-3);
  assert.equal(bridge.snapshot().replay?.stepIndex, 7);
  assert.equal(bridge.snapshot().advisory.recent.length, 0, "stepping back un-withdraws it");
  assert.equal(bridge.snapshot().advisory.current?.kind, "traffic");
  bridge.stepReplay(-50);
  assert.equal(bridge.snapshot().replay?.stepIndex, 0, "clamped at the start");
  bridge.stepReplay(500);
  assert.equal(bridge.snapshot().replay?.stepIndex, 14, "clamped at the end");
  bridge.resetReplay();
  assert.deepEqual([bridge.snapshot().replay?.stepIndex, bridge.snapshot().replay?.playing], [0, false]);

  // Play advances one step per sample, with no timers, and pauses at the end.
  bridge.toggleReplayPlay();
  assert.equal(bridge.snapshot().replay?.playing, true);
  live(bridge);
  live(bridge);
  assert.equal(bridge.snapshot().replay?.stepIndex, 2);
  assert.match(text(renderWatchkeeper(bridge.snapshot(), T0).querySelector(".wk-replay-progress")), /Step 3 \/ 15 · playing/);
  for (let i = 0; i < 30; i += 1) live(bridge);
  assert.deepEqual([bridge.snapshot().replay?.stepIndex, bridge.snapshot().replay?.playing], [14, false]);
  bridge.toggleReplayPlay();
  assert.deepEqual([bridge.snapshot().replay?.stepIndex, bridge.snapshot().replay?.playing], [0, true], "play from the end starts again");
  bridge.toggleReplayPlay();
  assert.equal(bridge.snapshot().replay?.playing, false);

  // Back to the live feed: the live observation was kept up to date quietly.
  const e = encounter(30);
  bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
  assert.notEqual(bridge.snapshot().observation!.nowMs, liveBefore);
  bridge.selectScenario(null);
  const back = bridge.snapshot();
  assert.equal(back.replay, null);
  assert.equal(back.observation!.nowMs, e.nowMs);
  assert.equal(back.observation!.id, "live");
  assert.equal(back.instant!.nowMs, e.nowMs);
  const root = renderWatchkeeper(back, T0);
  assert.equal(root.querySelector(".wk-replay-badge"), null);
  assert.equal(root.querySelector(".wk-replay-progress"), null);
});

test("replay: the sensor-loss scenario renders its degraded coverage and withdrawals", () => {
  const bridge = createWatchkeeperBridge();
  live(bridge);
  bridge.selectScenario("sensor-loss");
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  bridge.stepReplay(15);
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assert.match(text(root.querySelector(".wk-replay-progress")), /t = 600 s \/ 1000 s · Step 16 \/ 17 · feed stopped, evidence ageing/);
  assert.match(text(root.querySelector(".wk-degraded")), /Own position stale/);
  assert.equal(quality(root, "ais"), "stale");
  assert.match(text(root.querySelector(".wk-recent")), /input went stale/);
  assert.match(text(root.querySelector(".wk-recent")), /input missing/);
  assert.equal(root.querySelector(".wk-advice"), null);
  assert.match(text(root.querySelector(".wk-status")), /Keep an eye on this.*Coverage degraded/);
});

test("replay: view key follows the step, the play state and the scenario", () => {
  const bridge = createWatchkeeperBridge();
  live(bridge);
  const base = watchkeeperViewKey(bridge.snapshot(), T0);
  bridge.selectScenario("worked-example");
  const loaded = watchkeeperViewKey(bridge.snapshot(), T0);
  bridge.stepReplay(1);
  const stepped = watchkeeperViewKey(bridge.snapshot(), T0);
  bridge.toggleReplayPlay();
  const playing = watchkeeperViewKey(bridge.snapshot(), T0);
  assert.equal(new Set([base, loaded, stepped, playing]).size, 4);
  bridge.selectScenario("second-contact");
  assert.notEqual(watchkeeperViewKey(bridge.snapshot(), T0), loaded);
});

test("replay: only the replay controls were added, and the source stays free of timers and storage", () => {
  const bridge = createWatchkeeperBridge();
  live(bridge);
  bridge.selectScenario("worked-example");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assertOnlyLocalControls(root);
  const buttons = ([...root.querySelectorAll("button")] as HTMLElement[]).map((b) => [b.dataset.watchkeeperReplay, text(b)]);
  assert.deepEqual(buttons, [["prev", "Step back"], ["play", "Play"], ["next", "Step forward"], ["reset", "Reset"]]);
  assert.equal(root.querySelectorAll("a, form, textarea").length, 0);
  root.querySelector(".wk-note")?.remove();
  assert.doesNotMatch(text(root), /\b(acknowledge|engage|steer|autopilot|send route|alarm limit)\b/i);
  const source = readFileSync(new URL("../src/watchkeeper-view.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /setInterval|setTimeout|localStorage|sessionStorage|fetch\(/);
});

// ---- Live repaint keeps controls mounted and focused ------------------------------------------

test("repaint: the scenario select keeps its identity and focus across live one-second repaints", () => {
  const bridge = createWatchkeeperBridge();
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  live(bridge);
  mountWatchkeeper(container, () => bridge.snapshot(), T0);
  const select = container.querySelector('[data-watchkeeper-replay="select"]') as HTMLSelectElement;
  const root = container.querySelector(".watchkeeper");
  const boxes = [...container.querySelectorAll("[data-watchkeeper-constraint]")] as HTMLInputElement[];
  const pills = [...container.querySelectorAll("[data-watchkeeper-sail]")] as HTMLInputElement[];
  assert.ok(select && boxes.length === 4 && pills.length >= 4);
  select.focus();
  const tracksFocus = document.activeElement === select;
  if (!tracksFocus) console.log("# linkedom does not track focus; focus retention is checked in the browser smoke test");

  // Several one-second ticks, with new live samples every two seconds.
  let foot = text(container.querySelector(".wk-foot"));
  for (let s = 1; s <= 6; s += 1) {
    const now = T0 + s * 1000;
    const e = encounter(s * 2);
    if (s % 2 === 0) bridge.sample(instantFromLive({ nowMs: now, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
    else bridge.tick(now);
    mountWatchkeeper(container, () => bridge.snapshot(), now + 500);
    assert.ok(container.querySelector('[data-watchkeeper-replay="select"]') === select, "same select node at " + s);
    assert.ok(container.querySelector(".watchkeeper") === root, "same panel node");
    if (tracksFocus) assert.ok(document.activeElement === select, "select keeps focus at " + s);
    assert.ok([...container.querySelectorAll("[data-watchkeeper-constraint]")].every((n, i) => n === boxes[i]) && boxes.length === container.querySelectorAll("[data-watchkeeper-constraint]").length, "same context checkboxes");
    assert.ok([...container.querySelectorAll("[data-watchkeeper-sail]")].every((n, i) => n === pills[i]), "same sail pills");
  }
  assert.notEqual(text(container.querySelector(".wk-foot")), foot, "the view clock still updates");
  assert.match(text(container.querySelector(".wk-foot")), /Observed at/);

  // Selecting a scenario from the same select works, and later ticks keep it selected.
  for (const option of [...select.querySelectorAll("option")] as HTMLOptionElement[]) {
    if (option.getAttribute("value") === "second-contact") option.setAttribute("selected", "");
    else option.removeAttribute("selected");
  }
  select.dispatchEvent(new Event("change", { bubbles: true }));
  assert.equal(bridge.snapshot().replay?.scenarioId, "second-contact", "choosing from the select loads the scenario");
  mountWatchkeeper(container, () => bridge.snapshot(), T0 + 7_000);
  assert.equal(bridge.snapshot().replay?.scenarioId, "second-contact");
  assert.ok(container.querySelector('[data-watchkeeper-replay="select"]') === select, "select survives choosing a scenario");
  const chosen = () => ([...select.querySelectorAll("option")] as HTMLOptionElement[]).find((o) => o.selected)?.getAttribute("value");
  assert.equal(chosen(), "second-contact");
  assert.ok(container.querySelector(".wk-replay-badge"));
  const buttons = [...container.querySelectorAll("[data-watchkeeper-replay]")] as HTMLElement[];
  assert.deepEqual(buttons.map((b) => b.dataset.watchkeeperReplay), ["select", "prev", "play", "next", "reset"]);
  const next = container.querySelector('[data-watchkeeper-replay="next"]') as HTMLElement;
  next.focus();
  const tracksButtonFocus = document.activeElement === next;
  for (let s = 8; s <= 11; s += 1) {
    live(bridge);
    mountWatchkeeper(container, () => bridge.snapshot(), T0 + s * 1000);
    assert.ok(container.querySelector('[data-watchkeeper-replay="select"]') === select);
    assert.ok(container.querySelector('[data-watchkeeper-replay="next"]') === next, "same button node");
    if (tracksButtonFocus) assert.ok(document.activeElement === next, "button keeps focus");
    assert.equal(chosen(), "second-contact", "selection stays");
  }
  // Step forward by clicking the kept button: the progress updates and focus stays.
  next.dispatchEvent(new Event("click", { bubbles: true }));
  assert.equal(bridge.snapshot().replay?.stepIndex, 1);
  assert.match(text(container.querySelector(".wk-replay-progress")), /Step 2 \/ 13/);
  assert.ok(container.querySelector('[data-watchkeeper-replay="next"]') === next);
  if (tracksButtonFocus) assert.ok(document.activeElement === next);

  // Ticking a context box through the kept checkbox updates the advisory in place.
  const depth = container.querySelector('[data-watchkeeper-constraint="depthClear"]') as HTMLInputElement;
  depth.checked = true;
  depth.dispatchEvent(new Event("change", { bubbles: true }));
  assert.equal(bridge.snapshot().constraints.depthClear, true);
  assert.ok(container.querySelector('[data-watchkeeper-constraint="depthClear"]') === depth);
  assert.equal(depth.checked, true);
  document.body.replaceChildren();
});

test("repaint: switching to the observed feed removes the replay strip, and back again restores it", () => {
  const bridge = createWatchkeeperBridge();
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  live(bridge);
  mountWatchkeeper(container, () => bridge.snapshot(), T0);
  bridge.selectScenario("worked-example");
  mountWatchkeeper(container, () => bridge.snapshot(), T0 + 1000);
  assert.ok(container.querySelector(".wk-replay"));
  live(bridge, "observed");
  mountWatchkeeper(container, () => bridge.snapshot(), T0 + 2000);
  assert.ok(container.querySelector(".wk-replay") == null, "strip removed when observed");
  assert.equal(container.querySelectorAll("[data-watchkeeper-replay]").length, 0);
  live(bridge, "simulated");
  mountWatchkeeper(container, () => bridge.snapshot(), T0 + 3000);
  assert.ok(container.querySelector('[data-watchkeeper-replay="select"]'));
  assert.equal(container.querySelectorAll(".watchkeeper").length, 1);
  document.body.replaceChildren();
});

// ---- Decision-first layout ----------------------------------------------------------------------

function trafficWithOptions(options: Parameters<typeof createWatchkeeperBridge>[0] = {}) {
  const bridge = createWatchkeeperBridge(options);
  runTo(bridge, 0, { second: true });
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  runTo(bridge, 180, { second: true }, 30);
  assert.equal(bridge.snapshot().advisory.current?.status, "options");
  return bridge;
}

test("layout: the status line has three states derived from the snapshot, with real numbers", () => {
  const waiting = watchStatus(createWatchkeeperBridge().snapshot());
  assert.equal(waiting.level, "waiting");

  const quiet = createWatchkeeperBridge();
  quiet.sample(instant(T0), "simulated");
  assert.deepEqual([watchStatus(quiet.snapshot()).level, watchStatus(quiet.snapshot()).label], ["quiet", "No developing concerns"]);

  const watch = createWatchkeeperBridge();
  watch.sample(instant(T0, liveAt(T0), []), "observed");
  const w = watchStatus(watch.snapshot());
  assert.deepEqual([w.level, w.label], ["watch", "Keep an eye on this"]);
  assert.match(w.detail, /AIS missing/);
  assert.doesNotMatch(w.detail, /clear water(?!\.)/);

  const decision = createWatchkeeperBridge();
  runTo(decision, 180);
  const d = watchStatus(decision.snapshot());
  assert.deepEqual([d.level, d.label], ["decision", "Decision needed"]);
  const primary = decision.snapshot().advisory.current!.primary!;
  assert.equal(d.detail, "Ship Crosser CPA " + (primary.cpaM! / 1852).toFixed(2) + " NM in " + Math.round(primary.tcpaS! / 60) + " min");
  const root = renderWatchkeeper(decision.snapshot(), AT0 + 180_000);
  const line = root.querySelector(".wk-status") as HTMLElement;
  assert.equal(line.dataset.status, "decision");
  assert.equal(root.firstElementChild?.nextElementSibling, line, "the status line comes straight after the title");
  assert.ok(line.compareDocumentPosition(root.querySelector(".wk-advice")!) & 4, "cards follow the status line");
});

test("layout: never more than two decision cards, across every bench scenario and step", () => {
  assert.equal(MAX_DECISION_CARDS, 2);
  let sawTwo = false;
  for (const scenario of WATCHKEEPER_SCENARIOS) {
    for (const confirm of [false, true]) {
      const bridge = createWatchkeeperBridge();
      live(bridge);
      bridge.selectScenario(scenario.id);
      if (confirm) for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
      for (let i = 0; i < scenario.steps.length; i += 1) {
        const snapshot = bridge.snapshot();
        const cards = decisionCards(snapshot);
        assert.ok(cards.length <= 2, scenario.id + " step " + i);
        if (cards.length === 2) sawTwo = true;
        for (const card of cards) assert.ok(card.proposals.length <= 2);
        const root = renderWatchkeeper(snapshot, T0);
        assert.ok(root.querySelectorAll(".wk-card").length <= 2);
        assert.ok(root.querySelectorAll(".wk-proposal").length <= 4);
        bridge.stepReplay(1);
      }
    }
  }
  assert.ok(sawTwo, "the crossing + backing wind scenario shows a traffic card and a wind card");
});

test("layout: drawers are collapsed by default and bench tools only appear with a simulated feed", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0, liveAt(T0, { "navigation.headingTrue": undefined }), [contact(T0, { sogMps: 0.1 })]), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  for (const cls of ["wk-setup-drawer", "wk-withheld", "wk-coverage", "wk-history-drawer", "wk-bench"]) {
    const node = root.querySelector("." + cls) as HTMLElement;
    assert.ok(node, cls);
    assert.equal(node.tagName.toLowerCase(), "details", cls);
    assert.equal(node.hasAttribute("open"), false, cls + " starts closed");
  }
  assert.match(text(root.querySelector(".wk-withheld summary")), /^2 assessments not made: contact too slow, heading missing$/);
  assert.match(text(root.querySelector(".wk-coverage summary")), /Heading missing/);
  assert.ok(root.querySelector(".wk-bench [data-watchkeeper-replay='select']"));
  // Observed feed: no bench tools at all. Healthy coverage: one calm chip.
  const observed = createWatchkeeperBridge();
  observed.sample(instant(T0), "observed");
  const obs = renderWatchkeeper(observed.snapshot(), T0);
  assert.equal(obs.querySelector(".wk-bench"), null);
  assert.equal(text(obs.querySelector(".wk-coverage summary")), "All sources live");
  assert.equal(text(obs.querySelector(".wk-withheld")), "Every assessment has the inputs it needs.");
  // A loaded scenario opens the bench drawer.
  bridge.selectScenario("worked-example");
  assert.ok(renderWatchkeeper(bridge.snapshot(), T0).querySelector(".wk-bench")!.hasAttribute("open"));
});

test("layout: the setup strip shows the declared HR38 sail plan, course and watch start", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 30);
  bridge.setSailState({ mode: "sailing", mainsail: "r1", genoa: "full", poledOut: true });
  const root = renderWatchkeeper(bridge.snapshot(), AT0 + 30_000);
  assert.match(text(root.querySelector('[data-setup="sails"]')), /main R1 · genoa full · poled out/);
  assert.match(text(root.querySelector('[data-setup="course"]')), /COG 000° · SOG 6\.0 kn · HDG 000°/);
  assert.match(text(root.querySelector('[data-setup="watch"]')), /since \d\d:\d\d/);
  assert.match(text(root.querySelector('[data-setup="context"]')), /0\/4 confirmed/);
});

test("trends: missing data is a gap or a missing label, never 0 and never a flat line", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0, liveAt(T0, { "environment.wind.speedTrue": undefined, "environment.wind.angleTrueWater": undefined }), []), "observed");
  const snapshot = bridge.snapshot();
  assert.deepEqual(snapshot.trend.map((p) => [p.twsKn, p.twaDeg, p.cpaNm, p.pressureHpa]), [[null, null, null, null]]);
  const root = renderWatchkeeper(snapshot, T0);
  const tws = root.querySelector('[data-trend="tws"]') as HTMLElement;
  assert.equal(tws.dataset.quality, "missing");
  assert.equal(text(tws.querySelector(".wk-trend-value")), "Wind missing");
  assert.equal(tws.querySelector("svg"), null);
  assert.match(text(tws), /No valid data in this window/);
  assert.equal(text(root.querySelector('[data-trend="cpa"] .wk-trend-value')), "AIS missing");
  assert.equal(root.querySelector('[data-trend="pressure"]'), null, "no barometer card without barometer data");
  assert.doesNotMatch(text(root.querySelector(".wk-trends")), /\b0(\.0+)? (kn|NM)\b|\b0°/);

  // A gap splits the line; nothing is drawn where the value was missing.
  const chart = sparkline(
    [{ atMs: 0, v: 10 }, { atMs: 2000, v: null }, { atMs: 4000, v: 12 }, { atMs: 6000, v: 13 }],
    [0, 6000],
    [{ value: 18, label: "18 kn" }],
  )!;
  assert.equal(chart.querySelectorAll("polyline").length, 1);
  assert.equal(chart.querySelector("polyline")!.getAttribute("points")!.split(" ").length, 2);
  assert.equal(chart.querySelectorAll("circle").length, 1, "the lone point before the gap is a dot");
  assert.equal(chart.querySelectorAll("line").length, 1, "one dashed threshold");
  assert.equal(sparkline([{ atMs: 0, v: null }], [0, 1], []), null);

  // Barometer appears once a current reading exists, in hPa.
  const baro = createWatchkeeperBridge();
  baro.sample(instant(T0), "simulated", { pressure: { value: 101_320, at: T0 } });
  const withBaro = renderWatchkeeper(baro.snapshot(), T0);
  assert.equal(text(withBaro.querySelector('[data-trend="pressure"] .wk-trend-value')), "1013.2 hPa");
});

test("trends: live wind, TWA and CPA are drawn with the configured advisory thresholds", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 180);
  const root = renderWatchkeeper(bridge.snapshot(), AT0 + 180_000);
  assert.equal(text(root.querySelector('[data-trend="tws"] .wk-trend-value')), "17.0 kn");
  assert.equal(text(root.querySelector('[data-trend="twa"] .wk-trend-value')), "125° port");
  assert.match(text(root.querySelector('[data-trend="cpa"] .wk-trend-value')), /^0\.3\d NM$/);
  assert.match(text(root.querySelector('[data-trend="cpa"] .wk-trend-note')), /0\.5 NM advisory review distance/);
  assert.match(text(root.querySelector('[data-trend="tws"] .wk-trend-note')), /18 kn full-sail check/);
  assert.ok(root.querySelector('[data-trend="cpa"] svg polyline'));
});

test("actions: each proposal carries a structured action built from the projection", () => {
  const bridge = trafficWithOptions();
  const [card] = decisionCards(bridge.snapshot());
  assert.equal(card.kind, "traffic");
  const actions = card.proposals.map((p) => p.action);
  assert.deepEqual(actions[0], { kind: "alter-course", optionId: "starboard-15", direction: "starboard", degrees: 15, fromHeadingDeg: 0, toHeadingDeg: 15, toCogDeg: 15 });
  assert.equal(actions[1].kind, "reduce-speed");
  const port = bridge.snapshot().advisory.current!.options.find((o) => o.id === "port-15")!;
  const portAction = actionFromOption(port, { headingRad: 250 * DEG, sogMps: 6 * KN, headingValid: true });
  assert.deepEqual(portAction && portAction.kind === "alter-course" ? [portAction.direction, portAction.degrees, portAction.toHeadingDeg] : null, ["port", 15, 235]);
  const noHeading = actionFromOption(port, { headingRad: null, sogMps: 6 * KN, headingValid: false });
  assert.equal(noHeading && noHeading.kind === "alter-course" ? noHeading.toHeadingDeg : "x", null, "no invented heading");
  const hold = bridge.snapshot().advisory.current!.options.find((o) => o.id === "hold")!;
  assert.equal(actionFromOption(hold, { headingRad: 0, sogMps: 1, headingValid: true }), null);
});

test("actions: Accept sends nothing to the network or the boat, confirms locally and records the decision", () => {
  const calls: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = { fetch: g.fetch, XMLHttpRequest: g.XMLHttpRequest, WebSocket: g.WebSocket, EventSource: g.EventSource };
  g.fetch = (...args: unknown[]) => {
    calls.push("fetch " + String(args[0]));
    throw new Error("network used");
  };
  for (const name of ["XMLHttpRequest", "WebSocket", "EventSource"]) {
    g[name] = class {
      constructor() {
        calls.push(name);
        throw new Error("network used");
      }
    };
  }
  const executed: unknown[] = [];
  const spy: WatchkeeperActionExecutor = {
    name: "spy",
    connected: false,
    execute(action, confirmation) {
      executed.push([action, confirmation]);
      return DISPLAY_ONLY_EXECUTOR.execute(action, confirmation);
    },
  };
  try {
    const bridge = trafficWithOptions({ executor: spy });
    const container = document.createElement("div");
    document.body.replaceChildren(container);
    mountWatchkeeper(container, () => bridge.snapshot(), AT0 + 180_000);
    const card = decisionCards(bridge.snapshot())[0];
    const accept = container.querySelector('[data-watchkeeper-decision="accept"][data-option="starboard-15"]') as HTMLButtonElement;
    assert.equal(accept.getAttribute("type"), "button");
    accept.dispatchEvent(new Event("click", { bubbles: true }));

    assert.deepEqual(calls, [], "nothing touched the network");
    assert.equal(executed.length, 1);
    assert.deepEqual((executed[0] as [unknown, { confirmedBySkipper: boolean }])[1].confirmedBySkipper, true);
    const done = container.querySelector(".wk-accepted") as HTMLElement;
    assert.equal(text(done), "Your choice is noted here only. Nothing was sent to the boat, and Watchkeeper does not know whether it is carried out: 15° to starboard, new heading 015°. Check the situation again before any change.");
    assert.equal(done.dataset.sent, "false");
    assert.equal((container.querySelector(".wk-card") as HTMLElement).dataset.cardState, "accepted");
    assert.equal(container.querySelectorAll(".wk-proposal").length, 0, "proposals close once one is accepted");
    const snapshot = bridge.snapshot();
    assert.equal(snapshot.decisions[card.id].accepted?.sent, false);
    assert.notEqual(snapshot.decisions[card.id].acknowledged, null, "accepting acknowledges the card");
    assert.equal(snapshot.decisionLog[0].type, "accepted");
    assert.equal(snapshot.decisionLog[0].sent, false);
    assert.match(text(container.querySelector(".wk-decision-log")), /Skipper chose · Course 15° to starboard \(15° to starboard, new heading 015°\) · nothing sent to the boat/);
    assert.equal(watchStatus(snapshot).level, "watch");
    assert.match(watchStatus(snapshot).detail, /^You chose, nothing sent: Course 15° to starboard · Ship Crosser/);
    // The advisory itself is untouched: accepting is not a change of state anywhere else.
    assert.equal(snapshot.advisory.current?.status, "options");
  } finally {
    Object.assign(g, saved);
    document.body.replaceChildren();
  }
  const source = readFileSync(new URL("../src/watchkeeper-actions.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|setTimeout|setInterval|signalk|from "\.\/(?!watchkeeper-advisory)/i);
  assert.equal(DISPLAY_ONLY_EXECUTOR.connected, false);
});

test("actions: Cancel drops one proposal, Snooze hides the card for ten minutes, Acknowledge marks it seen", () => {
  const bridge = trafficWithOptions();
  const id = decisionCards(bridge.snapshot())[0].id;
  bridge.decide({ type: "cancel", card: id, optionId: "starboard-15" });
  assert.deepEqual(decisionCards(bridge.snapshot())[0].proposals.map((p) => p.option.id), ["reduce-speed"]);
  assert.match(bridge.snapshot().decisionLog[0].text, /^Dismissed · Course 15° to starboard/);
  assert.equal(watchStatus(bridge.snapshot()).level, "decision", "cancelling one option leaves the decision open");

  bridge.decide({ type: "snooze", card: id, minutes: 10 });
  let root = renderWatchkeeper(bridge.snapshot(), AT0 + 180_000);
  assert.equal((root.querySelector(".wk-card") as HTMLElement).dataset.cardState, "snoozed");
  assert.match(text(root.querySelector(".wk-snoozed")), /^Snoozed until \d\d:\d\d:\d\d · Ship Crosser/);
  assert.equal(watchStatus(bridge.snapshot()).level, "watch");
  bridge.decide({ type: "unsnooze", card: id });
  assert.equal(watchStatus(bridge.snapshot()).level, "decision");

  bridge.decide({ type: "acknowledge", card: id });
  root = renderWatchkeeper(bridge.snapshot(), AT0 + 180_000);
  assert.equal((root.querySelector(".wk-card") as HTMLElement).dataset.cardState, "acknowledged");
  assert.equal(root.querySelectorAll('[data-watchkeeper-decision="acknowledge"]').length, 0);
  assert.equal(watchStatus(bridge.snapshot()).level, "watch");
  // A new watch forgets every local decision.
  const e = encounter(210, { second: true });
  bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "observed");
  assert.deepEqual([bridge.snapshot().decisions, bridge.snapshot().decisionLog], [{}, []]);
});

test("repaint: open drawers, decision buttons and context boxes keep their nodes across live repaints", () => {
  const bridge = trafficWithOptions();
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  mountWatchkeeper(container, () => bridge.snapshot(), AT0 + 180_000);
  const setup = container.querySelector(".wk-setup-drawer") as HTMLElement;
  const history = container.querySelector(".wk-history-drawer") as HTMLElement;
  setup.setAttribute("open", "");
  history.setAttribute("open", "");
  const accept = container.querySelector('[data-watchkeeper-decision="accept"][data-option="starboard-15"]') as HTMLElement;
  const depth = container.querySelector('[data-watchkeeper-constraint="depthClear"]') as HTMLInputElement;
  accept.focus();
  const tracksFocus = document.activeElement === accept;
  for (let s = 1; s <= 4; s += 1) {
    const t = 180 + s * 2;
    const e = encounter(t, { second: true });
    bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, contacts: e.contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
    mountWatchkeeper(container, () => bridge.snapshot(), AT0 + t * 1000);
    assert.ok(container.querySelector(".wk-setup-drawer") === setup && setup.hasAttribute("open"), "setup drawer stays open at " + s);
    assert.ok(container.querySelector(".wk-history-drawer") === history && history.hasAttribute("open"), "history drawer stays open");
    assert.ok(container.querySelector('[data-watchkeeper-decision="accept"][data-option="starboard-15"]') === accept, "same Accept button");
    assert.ok(container.querySelector('[data-watchkeeper-constraint="depthClear"]') === depth, "same context box");
    if (tracksFocus) assert.ok(document.activeElement === accept);
  }
  // Snoozing through the kept button patches the card in place.
  const snooze = container.querySelector('[data-watchkeeper-decision="snooze"]') as HTMLElement;
  snooze.dispatchEvent(new Event("click", { bubbles: true }));
  assert.equal((container.querySelector(".wk-card") as HTMLElement).dataset.cardState, "snoozed");
  assert.ok(container.querySelector(".wk-setup-drawer") === setup && setup.hasAttribute("open"));
  document.body.replaceChildren();
});

test("layout: the status line stays cautious under an active alarm or a contact inside the review distance", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  assert.equal(watchStatus(bridge.snapshot()).level, "quiet");
  bridge.setActiveAlarms(1);
  const alarmed = watchStatus(bridge.snapshot());
  assert.equal(alarmed.level, "watch");
  assert.match(alarmed.detail, /Deterministic alarm active: see the red banner above/);
  bridge.setActiveAlarms(0);
  assert.equal(watchStatus(bridge.snapshot()).level, "quiet");
  const root = renderWatchkeeper(bridge.snapshot(), T0);
  assert.equal(root.querySelectorAll(".alarm-banner, [class*='alarm']").length, 0, "the banner itself is never drawn here");
  // The reassuring "All good" wording never appears, in any level.
  assert.doesNotMatch(text(root), /All good/);

  // A single sample of a contact already close: no trend concern yet, but the status rises above quiet.
  const near = createWatchkeeperBridge();
  near.sample(instant(T0, liveAt(T0), [contact(T0, { latitude: 38.92, longitude: 20.5005, cogRad: Math.PI, sogMps: 6 * KN })]), "simulated");
  const s = watchStatus(near.snapshot());
  assert.equal(s.level, "watch");
  assert.match(s.detail, /^Ship Aegean Star CPA 0\.\d\d NM in \d+ min, inside the 0\.5 NM review distance$/);
});

// ---- Wording and coverage (E03) ---------------------------------------------------------------

test("wording: card due line says closest-approach projection, never 'Time to act'", () => {
  const bridge = trafficWithOptions();
  const root = renderWatchkeeper(bridge.snapshot(), AT0 + 180_000);
  const due = text(root.querySelector(".wk-card-due"));
  assert.doesNotMatch(due, /Time to act/, "deadline wording removed");
  assert.doesNotMatch(due, /\bdeadline\b/, "no 'deadline' word implying imposed timing");
  assert.match(due, /^Closest approach projected in \d+ min\.$/,
    "card due line is purely declarative");
});

test("wording: when no approach time is computed, the card does not invent a deadline", () => {
  // Trend-only wind concern: there is no dueS to show.
  const bridge = createWatchkeeperBridge();
  for (let t = 0; t <= 60; t += 5) {
    const nowMs = AT0 + t * 1000;
    const live = new Map<string, LiveReading>(
      Object.entries({
        "navigation.position": { value: at(6 * KN * t, 0), at: nowMs },
        "navigation.courseOverGroundTrue": { value: 0, at: nowMs },
        "navigation.speedOverGround": { value: 6 * KN, at: nowMs },
        "navigation.headingTrue": { value: 0, at: nowMs },
        "environment.wind.speedTrue": { value: (12 + t * 0.4) * KN, at: nowMs },
        "environment.wind.angleTrueWater": { value: -90 * DEG, at: nowMs },
      }),
    );
    bridge.sample(instantFromLive({ nowMs, live, paths: {}, contacts: [], limits: DEFAULT_AIS_LIMITS }), "simulated");
  }
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  const cards = decisionCards(bridge.snapshot());
  const nowMs = bridge.snapshot().observation?.nowMs ?? AT0;
  const noDueCard = cards.find((c) => c.dueS == null);
  if (noDueCard) {
    const root = renderWatchkeeper(bridge.snapshot(), nowMs);
    const due = text(root.querySelector('.wk-card[data-card="' + noDueCard.id + '"] .wk-card-due'));
    assert.equal(due, "No approach time computed. Review when ready.");
  }
});

test("coverage: the persistent note sits inside the status block while observations exist, absent in the waiting state", () => {
  // Waiting: no observations yet, no caveat.
  const waiting = createWatchkeeperBridge();
  const waitingRoot = renderWatchkeeper(waiting.snapshot(), T0);
  assert.equal(waitingRoot.querySelector(".wk-status")?.getAttribute("data-status"), "waiting");
  assert.equal(waitingRoot.querySelector(".wk-coverage-note"), null, "no caveat before any observation");

  // Quiet: visible.
  const quiet = createWatchkeeperBridge();
  quiet.sample(instant(T0), "simulated");
  const quietRoot = renderWatchkeeper(quiet.snapshot(), T0);
  const quietNote = quietRoot.querySelector(".wk-status .wk-coverage-note");
  assert.ok(quietNote, "coverage note is a child of the status block");
  assert.match(text(quietNote), /Radar and visual lookout stay with you — Watchkeeper does not see them\./);

  // Watch (degraded, no AIS): still visible.
  const watch = createWatchkeeperBridge();
  watch.sample(instant(T0, liveAt(T0), []), "observed");
  const watchRoot = renderWatchkeeper(watch.snapshot(), T0);
  assert.ok(watchRoot.querySelector(".wk-status .wk-coverage-note"), "caveat persists through degraded coverage");

  // Decision: still visible.
  const decision = trafficWithOptions();
  const decisionRoot = renderWatchkeeper(decision.snapshot(), AT0 + 180_000);
  assert.ok(decisionRoot.querySelector(".wk-status .wk-coverage-note"), "caveat persists on an open decision card");
});

test("coverage: the quiet label's text is not reassuring about unobserved hazards", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  const status = watchStatus(bridge.snapshot());
  assert.equal(status.level, "quiet");
  assert.equal(status.label, "No developing concerns");
  assert.doesNotMatch(status.label, /\b(clear|safe|good)\b/i, "label avoids maritime all-clear wording");
  assert.doesNotMatch(status.detail, /No developing concerns/, "label and detail do not duplicate");
});

// ---- Revision binding (E02) -------------------------------------------------------------------

/** Force the advisor's signature to change without fabricating new evidence. Sail state is part of the signature. */
function bumpAdvisoryRevision(bridge: ReturnType<typeof createWatchkeeperBridge>) {
  bridge.setSailState({ mode: "sailing", mainsail: "r1", genoa: "full" });
}

test("revision: accepted state stales when the advisor revises; renderer shows the revalidate note", () => {
  const bridge = trafficWithOptions();
  const original = decisionCards(bridge.snapshot())[0];
  const originalRev = original.advisory.revision;
  bridge.decide({ type: "accept", card: original.id, optionId: "starboard-15" });
  const afterAccept = bridge.snapshot();
  assert.equal(afterAccept.decisions[original.id].accepted?.advisoryRevision, originalRev,
    "accept carries the revision it was taken on");
  assert.equal(afterAccept.decisionLog[0].type, "accepted");

  bumpAdvisoryRevision(bridge);
  const after = bridge.snapshot();
  const revisedRev = after.advisory.current?.revision as number;
  assert.equal(revisedRev, originalRev + 1, "advisor bumped the revision by 1");
  // Stored accepted keeps the earlier revision for inspection; the live state is open.
  assert.equal(after.decisions[original.id].accepted?.advisoryRevision, originalRev);

  const root = renderWatchkeeper(after, after.observation?.nowMs ?? 0);
  const node = root.querySelector(".wk-card") as HTMLElement;
  assert.equal(node.dataset.cardState, "open", "stale accept returns the card to open review");
  assert.equal(node.dataset.cardRevalidated, "true");
  assert.match(
    text(node.querySelector(".wk-revalidate")),
    /^Situation revised at \d\d:\d\d:\d\d — please review again\.$/,
  );
  assert.equal(node.querySelector(".wk-accepted"), null, "'Accepted' message hidden once stale");
  assert.ok(node.querySelectorAll(".wk-proposal").length > 0, "proposals are re-offered after revision");

  const revalidated = after.decisionLog.filter((entry) => entry.type === "revalidated" && entry.card === original.id);
  assert.equal(revalidated.length, 1);
  assert.equal(revalidated[0].sent, false);
  // Nothing in the log carries sent=true from a revalidation.
  for (const entry of revalidated) assert.equal(entry.sent, false);
});

test("revision: snooze stales when the advisor revises; card returns to Decision needed", () => {
  const bridge = trafficWithOptions();
  const card = decisionCards(bridge.snapshot())[0];
  const beforeRev = card.advisory.revision;
  bridge.decide({ type: "snooze", card: card.id, minutes: 10 });
  assert.equal(watchStatus(bridge.snapshot()).level, "watch", "snoozed before revision");

  bumpAdvisoryRevision(bridge);
  const after = bridge.snapshot();
  assert.equal(after.advisory.current?.revision, beforeRev + 1, "advisor bumped the revision");
  assert.equal(watchStatus(after).level, "decision", "stale snooze returns to decision");

  const root = renderWatchkeeper(after, after.observation?.nowMs ?? 0);
  const node = root.querySelector(".wk-card") as HTMLElement;
  assert.equal(node.dataset.cardState, "open");
  assert.equal(node.dataset.cardRevalidated, "true");
  assert.equal(root.querySelectorAll(".wk-snoozed").length, 0, "snoozed view not shown once stale");
  assert.equal(after.decisionLog.filter((entry) => entry.type === "revalidated").length, 1);
});

test("revision: cancelled options re-appear after the advisor revises", () => {
  const bridge = trafficWithOptions();
  const before = decisionCards(bridge.snapshot())[0];
  const twoIds = before.proposals.map((p) => p.option.id).sort();
  assert.deepEqual(twoIds, ["reduce-speed", "starboard-15"]);

  bridge.decide({ type: "cancel", card: before.id, optionId: "starboard-15" });
  const afterCancel = decisionCards(bridge.snapshot())[0];
  assert.deepEqual(afterCancel.proposals.map((p) => p.option.id), ["reduce-speed"],
    "same-revision cancel filters starboard-15");

  bumpAdvisoryRevision(bridge);
  const afterRevise = decisionCards(bridge.snapshot())[0];
  const revisedIds = afterRevise.proposals.map((p) => p.option.id).sort();
  assert.deepEqual(revisedIds, ["reduce-speed", "starboard-15"],
    "stale cancellation no longer filters the option");
  assert.equal(bridge.snapshot().decisionLog.filter((entry) => entry.type === "revalidated").length, 1);
});

test("revision: a second step at the same revision does not duplicate the revalidated log entry", () => {
  const bridge = trafficWithOptions();
  const card = decisionCards(bridge.snapshot())[0];
  const originalRev = card.advisory.revision;
  bridge.decide({ type: "accept", card: card.id, optionId: "starboard-15" });

  // First revision bump logs once.
  bumpAdvisoryRevision(bridge);
  const revisedRev = bridge.snapshot().advisory.current?.revision as number;
  assert.equal(revisedRev, originalRev + 1);
  const afterFirst = bridge.snapshot();
  assert.equal(afterFirst.decisionLog.filter((entry) => entry.type === "revalidated").length, 1);

  // A second call with the same sail state produces the same signature: no further revision, no duplicate entry.
  bumpAdvisoryRevision(bridge);
  const afterSecond = bridge.snapshot();
  assert.equal(afterSecond.advisory.current?.revision, revisedRev,
    "same signature does not bump the revision");
  assert.equal(afterSecond.decisionLog.filter((entry) => entry.type === "revalidated").length, 1,
    "no duplicate revalidated entry at the same revision");
});

// ---- Validity and escalation (E02) ------------------------------------------------------------

type Tweak = { cogDeg?: number; sogKn?: number; windKn?: number; alone?: boolean };
function sampleAt(bridge: ReturnType<typeof createWatchkeeperBridge>, t: number, tweak: Tweak = {}) {
  const e = encounter(t);
  const contacts = tweak.alone ? [] : e.contacts.map((c) => ({
    ...c, cogRad: tweak.cogDeg != null ? tweak.cogDeg * DEG : c.cogRad, sogMps: tweak.sogKn != null ? tweak.sogKn * KN : c.sogMps,
  }));
  if (tweak.windKn != null) e.live.set("environment.wind.speedTrue", { value: tweak.windKn * KN, at: e.nowMs });
  bridge.sample(instantFromLive({ nowMs: e.nowMs, live: e.live, paths: {}, contacts, limits: DEFAULT_AIS_LIMITS }), "simulated");
}
const level = (bridge: ReturnType<typeof createWatchkeeperBridge>) => watchStatus(bridge.snapshot()).level;

test("escalation: a tighter closest approach interrupts a snooze; the same picture does not", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 180);
  const card = decisionCards(bridge.snapshot())[0];
  bridge.decide({ type: "snooze", card: card.id, minutes: 60 });
  sampleAt(bridge, 210);
  sampleAt(bridge, 240);
  assert.equal(level(bridge), "watch", "holding course and speed stays snoozed");
  const before = bridge.snapshot().advisory.current!;
  sampleAt(bridge, 270, { cogDeg: 264 });
  const after = bridge.snapshot().advisory.current!;
  assert.equal(after.id, before.id, "still the same advisory");
  assert.ok(before.primary!.cpaM! - after.primary!.cpaM! >= 0.1 * 1852);
  assert.equal(after.revision, before.revision + 1);
  assert.match(after.changes.at(-1)!, /^Projected closest approach tightened to 0\.\d\d NM, was 0\.\d\d NM\.$/);
  assert.equal(level(bridge), "decision");
  sampleAt(bridge, 300, { cogDeg: 264 });
  assert.equal(bridge.snapshot().advisory.current!.revision, after.revision, "one escalation, one revision");
});

test("escalation: an opening closest approach is not an escalation", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 240);
  const before = bridge.snapshot().advisory.current!;
  sampleAt(bridge, 270, { cogDeg: 276 });
  const after = bridge.snapshot().advisory.current!;
  assert.ok(after.primary!.cpaM! > before.primary!.cpaM!);
  assert.equal(after.revision, before.revision);
});

/** A bridge whose advisor sees the given time to closest approach, to test the timing rules on their own. */
function timedBridge() {
  const seen = { tcpaS: 17 * 60 };
  const bridge = createWatchkeeperBridge({
    adviseStep: (state, observation, instant, context) =>
      adviseGuardedReal(state, { ...observation, contacts: observation.contacts.map((c) => ({ ...c, tcpaS: seen.tcpaS })) }, instant, context),
  });
  runTo(bridge, 180);
  bridge.decide({ type: "snooze", card: decisionCards(bridge.snapshot())[0].id, minutes: 60 });
  return { bridge, at: (t: number, tcpaS: number) => { seen.tcpaS = tcpaS; sampleAt(bridge, t); } };
}

test("escalation: an approach that becomes close in time interrupts a snooze once", () => {
  const { bridge, at } = timedBridge();
  // 30 s later and nearly 3 minutes less to run: drift, not yet an earlier approach.
  at(210, 17 * 60 - 30 - 179);
  assert.equal(level(bridge), "watch");
  const revision = bridge.snapshot().advisory.current!.revision;
  at(240, 6 * 60);
  const current = bridge.snapshot().advisory.current!;
  assert.equal(current.revision, revision + 1);
  assert.ok(current.changes.includes("Closest approach is now projected in 6 min."));
  assert.equal(level(bridge), "decision");
  at(270, 5 * 60 + 30);
  assert.equal(bridge.snapshot().advisory.current!.revision, revision + 1);
});

test("escalation: an approach projected three minutes earlier interrupts a snooze", () => {
  const { bridge, at } = timedBridge();
  at(210, 17 * 60 - 30 - 180);
  assert.equal(level(bridge), "decision");
  assert.equal(bridge.snapshot().advisory.current!.changes.at(-1), "Closest approach is now projected 3 min earlier.");
});
test("escalation: wind rising a further five knots reopens an acknowledged wind card", () => {
  const bridge = createWatchkeeperBridge();
  for (let t = 0, windKn = 15; t <= 240; t += 30, windKn += 0.9) sampleAt(bridge, t, { windKn, alone: true });
  const card = decisionCards(bridge.snapshot())[0];
  assert.equal(card.kind, "conditions");
  bridge.decide({ type: "acknowledge", card: card.id });
  sampleAt(bridge, 270, { windKn: 24, alone: true });
  assert.equal(level(bridge), "watch");
  sampleAt(bridge, 300, { windKn: 28, alone: true });
  assert.equal(level(bridge), "decision");
  assert.match(bridge.snapshot().advisory.current!.changes.at(-1)!, /^True wind rose further to 28 knots, was 2\d knots\.$/);
});

test("validity: context confirmations run out after 15 minutes and withdraw the options they unlocked", () => {
  const bridge = createWatchkeeperBridge();
  // Confirmed early, 15 minutes before 210 s, when the crossing ship is an open concern.
  runTo(bridge, -690, {}, -720);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  assert.equal(bridge.snapshot().contextUntil.depthClear, AT0 - 690_000 + CONTEXT_VALID_MS);
  runTo(bridge, -600, {}, -660);
  bridge.setConstraint("depthClear", true); // Looked at again, so it outlasts the others.
  runTo(bridge, 180, {}, -570);
  const before = bridge.snapshot().advisory.current!;
  assert.equal(before.status, "options");
  sampleAt(bridge, 210);
  const s = bridge.snapshot();
  assert.deepEqual(s.constraints, { seaRoomVerified: null, depthClear: true, visibilityClear: null, windLimitsKnown: null });
  assert.deepEqual(s.contextExpired, ["seaRoomVerified", "visibilityClear", "windLimitsKnown"]);
  assert.equal(s.advisory.recent[0].id, before.id);
  assert.equal(s.advisory.recent[0].withdrawalReason, "constraints-unverified");
  assert.equal(s.advisory.current?.status, "suppressed", "the ship stays in view; only the options go");
  assert.deepEqual(decisionCards(s).flatMap((c) => c.proposals), []);
  const root = renderWatchkeeper(s, s.observation!.nowMs);
  assert.match(text(root.querySelector(".wk-context-expired")), /^Expired after 15 minutes: Sea room checked, enough, Visibility checked, enough, Wind limits known\. Look again/);
  assert.match(text(root.querySelector('[data-setup="context"]')), /1\/4 confirmed · 3 expired/);
  bridge.setConstraint("seaRoomVerified", true);
  assert.deepEqual(bridge.snapshot().contextExpired, ["visibilityClear", "windLimitsKnown"]);
});
test("validity: confirmations also run out when the feed has stopped", () => {
  const bridge = trafficWithOptions();
  bridge.tick(bridge.snapshot().observation!.nowMs + CONTEXT_VALID_MS);
  assert.deepEqual(Object.values(bridge.snapshot().constraints), [null, null, null, null]);
});

test("validity: what is confirmed in a bench replay never unlocks the live watch, nor the reverse", () => {
  const bridge = createWatchkeeperBridge();
  runTo(bridge, 180);
  bridge.setConstraint("seaRoomVerified", true);
  bridge.selectScenario("second-contact");
  assert.equal(bridge.snapshot().constraints.seaRoomVerified, null);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  bridge.setSailState({ mode: "motoring" });
  bridge.stepReplay(6);
  assert.equal(bridge.snapshot().advisory.current?.status, "options");
  bridge.selectScenario(null);
  const live = bridge.snapshot();
  assert.deepEqual(live.constraints, { seaRoomVerified: true, depthClear: null, visibilityClear: null, windLimitsKnown: null });
  assert.equal(live.sailState.mode, "unknown");
  assert.equal(live.advisory.current?.status, "suppressed");
});

test("revision: a choice made on an older revision is refused and logged, never recorded as accepted", () => {
  const bridge = trafficWithOptions();
  const card = decisionCards(bridge.snapshot())[0];
  const seen = card.advisory.revision;
  bumpAdvisoryRevision(bridge);
  bridge.decide({ type: "accept", card: card.id, optionId: "starboard-15", revision: seen });
  const s = bridge.snapshot();
  assert.equal(s.decisions[card.id].accepted, null);
  assert.equal(s.decisionLog[0].type, "refused");
  assert.match(s.decisionLog[0].text, /nothing recorded, review again/);
  assert.equal(level(bridge), "decision");
  bridge.decide({ type: "accept", card: card.id, optionId: "starboard-15", revision: seen + 1 });
  assert.equal(bridge.snapshot().decisions[card.id].accepted?.advisoryRevision, seen + 1);
  assert.equal(bridge.snapshot().decisions[card.id].accepted?.sent, false);
});

test("escalation: a snoozed ship on a steady close approach comes back six minutes out and is cleared only after passing", () => {
  const bridge = createWatchkeeperBridge();
  // Start after the ship's own course change has settled, since that concern ending is a revision too.
  runTo(bridge, 540);
  const id = decisionCards(bridge.snapshot())[0].id;
  bridge.decide({ type: "snooze", card: id, minutes: 60 });
  for (let t = 570; t <= 1230; t += 30) {
    sampleAt(bridge, t);
    const s = bridge.snapshot();
    const tcpaS = s.observation!.contacts[0].tcpaS!;
    if (tcpaS < 0) {
      assert.equal(s.advisory.recent[0].withdrawalReason, "cleared");
      return;
    }
    assert.equal(s.advisory.current?.id, id, "same card at " + t + " s");
    assert.equal(level(bridge), tcpaS <= 6 * 60 ? "decision" : "watch", "at " + Math.round(tcpaS) + " s to run");
  }
  assert.fail("the ship never passed");
});

test("validity: before any observation the live boxes are off and say why, while a bench replay can be confirmed", () => {
  const bridge = createWatchkeeperBridge();
  const boxes = () => {
    const root = renderWatchkeeper(bridge.snapshot(), T0);
    return { why: text(root.querySelector(".wk-context-waiting")), off: root.querySelectorAll("[data-watchkeeper-constraint][disabled]").length };
  };
  assert.deepEqual(boxes(), { why: "Can't confirm yet: waiting for the first observation.", off: 4 });
  bridge.setConstraint("depthClear", true);
  assert.equal(bridge.snapshot().constraints.depthClear, null);

  bridge.selectScenario("second-contact");
  assert.equal(boxes().off, 0);
  for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
  bridge.stepReplay(6);
  assert.equal(bridge.snapshot().advisory.current?.status, "options");
  // Once a feed starts, the bench confirmations are timed like any other.
  sampleAt(bridge, 0);
  assert.equal(bridge.snapshot().contextUntil.depthClear, AT0 + CONTEXT_VALID_MS);
  bridge.tick(AT0 + CONTEXT_VALID_MS);
  assert.deepEqual(Object.values(bridge.snapshot().constraints), [null, null, null, null]);
  bridge.selectScenario(null);
  assert.equal(boxes().off, 0);
  assert.deepEqual(Object.values(bridge.snapshot().constraints), [null, null, null, null], "nothing carried into the live watch");
});

test("wording: no bench scenario, step or choice reads as an instruction or as a safe manoeuvre", () => {
  const loaded = /\bclears?\b(?! water)|\bcleared\b|\bsafe\b|Change course|Make the (sail )?change|\bAccept(ed)?\b|\bAcknowledged?\b/i;
  const bridge = createWatchkeeperBridge();
  let withOptions = 0;
  for (const { id } of bridge.snapshot().scenarios) {
    bridge.selectScenario(id);
    for (const name of CONFIRM_ALL) bridge.setConstraint(name, true);
    const steps = bridge.snapshot().replay!.stepCount;
    for (let i = 0; i < steps; i += 1, bridge.stepReplay(1)) {
      const check = (what: string) => {
        const root = renderWatchkeeper(bridge.snapshot(), bridge.snapshot().observation!.nowMs);
        assert.doesNotMatch(text(root).replaceAll("target-clears", ""), loaded, id + " step " + i + " " + what);
        return root;
      };
      const root = check("open");
      const card = decisionCards(bridge.snapshot())[0];
      if (root.querySelector(".wk-proposal")) {
        withOptions += 1;
        assert.equal(text(root.querySelector(".wk-proposal-limits")), OPTION_LIMITS, "the limits sit with the options");
        bridge.decide({ type: "acknowledge", card: card.id });
        check("seen");
        bridge.decide({ type: "accept", card: card.id, optionId: card.proposals[0].option.id });
        check("chosen");
      } else assert.equal(root.querySelector(".wk-proposal-limits"), null);
    }
  }
  assert.ok(withOptions > 0);
});

test("follow-up: only the latest few choices stay open, and one closed to make room is logged", () => {
  const bridge = trafficWithOptions();
  for (let i = 0; i < 4; i += 1) {
    const card = decisionCards(bridge.snapshot())[0];
    bridge.decide({ type: "accept", card: card.id, optionId: card.proposals[0].option.id });
    // Withdrawing and renewing a confirmation makes a new revision, so the next choice is a separate one.
    bridge.setConstraint("depthClear", false);
    bridge.setConstraint("depthClear", true);
  }
  const { followUps, decisionLog } = bridge.snapshot();
  assert.equal(new Set(followUps.map((f) => f.id)).size, 3);
  const closed = decisionLog.filter((entry) => entry.type === "closed");
  assert.equal(closed.length, 1);
  assert.match(closed[0].text, /^Follow-up closed to make room · .* · not reported whether it was done/);
});
