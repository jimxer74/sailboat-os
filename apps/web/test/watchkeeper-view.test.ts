import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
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

const { document } = parseHTML("<!doctype html><html><body></body></html>");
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

test("the panel is read-only: no controls, no alarm styling, no command words", () => {
  const bridge = createWatchkeeperBridge();
  bridge.sample(instant(T0), "simulated");
  bridge.sample(instant(T0 + 20_000, liveAt(T0)), "simulated");
  const root = renderWatchkeeper(bridge.snapshot(), T0 + 20_000);
  assert.equal(root.querySelectorAll("button, input, select, textarea, form, a, [data-ack], [data-page], [onclick]").length, 0);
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
