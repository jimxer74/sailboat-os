import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  classifyNumber,
  createHelmLoadMonitor,
  effectiveQuality,
  estimated,
  exportBaselines,
  invalid,
  missing,
  percentile90,
  replayHelmLoad,
  sailPlanKey,
  stale,
  stepHelmLoad,
  suggestHelmOptions,
  valid,
  weatherHelmDeg,
  windBand,
  windSide,
  AUTOPILOT_DRIVE_REFERENCE,
  DEFAULT_HELM_LOAD_CONFIG,
  type HelmLoadAssessment,
  type HelmLoadState,
  type HelmSample,
  type Reading,
} from "../src/helm-load.ts";
import type { SailState } from "../src/watchkeeper-advisory.ts";

const DEG = Math.PI / 180;
const KN = 1852 / 3600;
const T0 = Date.UTC(2026, 11, 13, 20, 0, 0);

const SAIL: SailState = { source: "skipper-manual", mode: "sailing", mainsail: "full", genoa: "full", staysail: false, drifter: false, poledOut: false };

type P = {
  helm: number;
  awaDeg?: number;
  current?: number | null | Reading<number>;
  heel?: number | null;
  pilot?: string | Reading<string>;
  rudder?: Reading<number>;
  awa?: Reading<number>;
  twsKn?: number;
};

function sampleAt(atMs: number, p: P): HelmSample {
  const awaDeg = p.awaDeg ?? 45;
  const side = awaDeg >= 0 ? 1 : -1;
  const current: Reading<number> =
    p.current === null ? missing() : typeof p.current === "object" ? p.current : valid(p.current ?? 5);
  const pilot: Reading<string> = typeof p.pilot === "object" ? p.pilot : valid(p.pilot ?? "auto");
  return {
    atMs,
    rudderRad: p.rudder ?? valid(-side * p.helm * DEG),
    awaRad: p.awa ?? valid(awaDeg * DEG),
    awsMps: valid((p.twsKn ?? 20) * 1.2 * KN),
    twsMps: valid((p.twsKn ?? 20) * KN),
    currentA: current,
    rollRad: p.heel === null ? missing() : valid(-side * (p.heel ?? 22) * DEG),
    pilotState: pilot,
  };
}

type Run = { state: HelmLoadState; last: HelmLoadAssessment; all: { tS: number; a: HelmLoadAssessment }[] };

/** Feed a generated series at stepS seconds from startS to endS, one step per sample. */
function feed(state: HelmLoadState, startS: number, endS: number, gen: (tS: number) => P, sail: SailState = SAIL, stepS = 5): Run {
  let s = state;
  let last: HelmLoadAssessment | null = null;
  const all: Run["all"] = [];
  for (let t = startS; t <= endS; t += stepS) {
    const out = stepHelmLoad(s, { nowMs: T0 + t * 1000, sail, sample: sampleAt(T0 + t * 1000, gen(t)) });
    s = out.state;
    last = out.assessment;
    all.push({ tS: t, a: out.assessment });
  }
  return { state: s, last: last as HelmLoadAssessment, all };
}

const fresh = (config = {}) => createHelmLoadMonitor({ config });

test("sign convention: the same physical weather helm reads positive on either tack", () => {
  // Wind from starboard, rudder to port turns the boat away from the wind: weather helm.
  assert.equal(Math.round(weatherHelmDeg(-12 * DEG, 45 * DEG) as number), 12);
  // Wind from port, rudder to starboard: the same weather helm.
  assert.equal(Math.round(weatherHelmDeg(12 * DEG, -45 * DEG) as number), 12);
  // The opposite rudder is lee helm, so negative.
  assert.equal(Math.round(weatherHelmDeg(12 * DEG, 45 * DEG) as number), -12);
  // A reversed rudder reference flips it, if configured.
  assert.equal(Math.round(weatherHelmDeg(-12 * DEG, 45 * DEG, { ...DEFAULT_HELM_LOAD_CONFIG, rudderSign: -1 }) as number), -12);
  // No windward side head to wind or dead astern.
  assert.equal(weatherHelmDeg(-12 * DEG, 5 * DEG), null);
  assert.equal(weatherHelmDeg(-12 * DEG, 175 * DEG), null);
  assert.equal(weatherHelmDeg(Number.NaN, 45 * DEG), null);
  assert.equal(windSide(45 * DEG, DEFAULT_HELM_LOAD_CONFIG), 1);
  assert.equal(windSide(-45 * DEG, DEFAULT_HELM_LOAD_CONFIG), -1);
  assert.equal(windSide((360 - 45) * DEG, DEFAULT_HELM_LOAD_CONFIG), -1);
  assert.equal(windBand(40 * DEG), "upwind");
  assert.equal(windBand(90 * DEG), "reach");
  assert.equal(windBand(150 * DEG), "downwind");
});

test("quality helpers never coerce a missing value to zero", () => {
  assert.equal(effectiveQuality(undefined), "missing");
  assert.equal(effectiveQuality({ quality: "valid", value: null }), "missing");
  assert.equal(effectiveQuality({ quality: "valid", value: Number.NaN }), "invalid");
  assert.equal(effectiveQuality(estimated(1)), "estimated");
  assert.equal(effectiveQuality(stale(1)), "stale");
  assert.equal(classifyNumber(null, T0, T0, 5000).quality, "missing");
  assert.equal(classifyNumber(undefined, undefined, T0, 5000).value, null);
  assert.equal(classifyNumber(Number.NaN, T0, T0, 5000).quality, "invalid");
  assert.equal(classifyNumber(1, T0 - 10_000, T0, 5000).quality, "stale");
  assert.equal(classifyNumber(1, T0 - 10_000, T0, 5000).value, null);
  assert.equal(classifyNumber(99, T0, T0, 5000, { min: 0, max: 50 }).quality, "invalid");
  assert.equal(classifyNumber(1, T0 + 5000, T0, 5000).quality, "invalid");
  assert.deepEqual(classifyNumber(2, T0 - 1000, T0, 5000), { quality: "valid", value: 2, ageMs: 1000 });
  assert.equal(percentile90([]), null);
  assert.equal(percentile90([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 9);
});

test("balanced helm gives no advisory", () => {
  const run = feed(fresh(), 0, 30 * 60, (t) => ({ helm: 2 + Math.sin(t / 9), current: 2, heel: 12 }));
  assert.equal(run.last.status, "assessed");
  assert.equal(run.last.level, "balanced");
  assert.deepEqual(run.last.options, []);
  assert.ok(run.all.every((f) => f.a.level !== "advisory" && f.a.level !== "strong" && f.a.level !== "watch"));
  assert.match(run.last.headline, /^Helm balanced/);
  assert.equal(run.last.advisory, true);
  assert.equal(run.last.deterministic, false);
  assert.equal(run.last.reviewOnly, true);
});

test("sustained weather helm gives an advisory with evidence, data age and options", () => {
  const run = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  const a = run.last;
  assert.equal(a.status, "assessed");
  assert.equal(a.level, "advisory");
  assert.ok((a.evidence?.helm.mean10Deg as number) > 11.5 && (a.evidence?.helm.mean10Deg as number) < 12.5);
  assert.equal(a.evidence?.helm.windFrom, "starboard");
  assert.ok((a.evidence?.current?.mean10A as number) > 5.9);
  assert.equal(a.evidence?.current?.elevated, true);
  assert.equal(a.evidence?.heel?.elevated, true);
  assert.equal(a.dataAgeMs, 0);
  assert.equal(a.sources.find((s) => s.source === "rudder")?.quality, "valid");
  assert.match(a.headline, /^Overpressed: weather helm averaging 12° over 10 min, pilot drawing 6 A, heel 24° to leeward/);
  assert.ok(a.options.length > 0 && a.options.every((o) => o.rank > 0));
  assert.ok(a.options.some((o) => o.id === "reef-main-r1"));
  assert.equal(a.confidence, "high");
  assert.equal(a.confidencePoints, 85);
  assert.equal(a.checks.length > 0, true);
  // Raise delay: not an advisory at the first assessable instant.
  const first = run.all.find((f) => f.a.status === "assessed") as { tS: number; a: HelmLoadAssessment };
  assert.notEqual(first.a.level, "advisory");
  assert.equal(first.a.rawLevel, "advisory");
  const raisedAt = run.all.find((f) => f.a.level === "advisory") as { tS: number; a: HelmLoadAssessment };
  assert.ok(raisedAt.tS - first.tS >= DEFAULT_HELM_LOAD_CONFIG.raiseDelayMs / 1000);
});

test("gusts alone do not trigger", () => {
  const run = feed(fresh(), 0, 30 * 60, (t) => {
    const gust = [600, 960, 1320].some((g) => t >= g && t < g + 40);
    return { helm: gust ? 22 : 3, current: gust ? 8 : 2, heel: gust ? 26 : 14, twsKn: gust ? 26 : 16 };
  });
  assert.ok(run.all.every((f) => f.a.level == null || f.a.level === "balanced"), "no watch or advisory from gusts");
  // A longer push that is still brief against the 10 minute window: three minutes at 15 degrees.
  const longer = feed(fresh(), 0, 25 * 60, (t) => ({ helm: t >= 900 && t < 1080 ? 15 : 3, current: 2, heel: 14 }));
  assert.ok(longer.all.every((f) => f.a.level == null || f.a.level === "balanced"), "a 3 minute push is filtered by the time-above rule");
});

test("stale, missing or invalid rudder means not assessed", () => {
  const base = feed(fresh(), 0, 10 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  assert.equal(base.last.level, "advisory");
  for (const [rudder, code] of [
    [stale<number>(null, 30_000), "rudder-stale"],
    [missing<number>(), "rudder-missing"],
    [invalid<number>(), "rudder-invalid"],
    [{ quality: "valid", value: null } as Reading<number>, "rudder-missing"],
  ] as [Reading<number>, string][]) {
    const out = feed(base.state, 10 * 60 + 5, 10 * 60 + 5, () => ({ helm: 12, rudder }));
    assert.equal(out.last.status, "not-assessed");
    assert.equal(out.last.level, null);
    assert.equal(out.last.evidence, null);
    assert.deepEqual(out.last.options, []);
    assert.ok(out.last.notAssessed.some((r) => r.code === code), code);
    assert.equal(out.state.level, null, "a lost input closes the level at once");
  }
  // Wind angle gone: the weather side cannot be known, so also not assessed.
  const noWind = feed(base.state, 10 * 60 + 5, 10 * 60 + 5, () => ({ helm: 12, awa: missing() }));
  assert.ok(noWind.last.notAssessed.some((r) => r.code === "wind-angle-missing"));
  // Nothing arriving at all goes stale on a bare tick.
  const tick = stepHelmLoad(base.state, { nowMs: T0 + (10 * 60 + 60) * 1000, sail: SAIL });
  assert.equal(tick.assessment.status, "not-assessed");
  assert.ok(tick.assessment.notAssessed.some((r) => r.code === "data-stale"));
  // After the input returns, the level must be earned again through the raise delay.
  const back = feed(tick.state, 10 * 60 + 65, 10 * 60 + 65, () => ({ helm: 12, current: 6, heel: 24 }));
  assert.equal(back.last.status, "assessed");
  assert.notEqual(back.last.level, "advisory");
});

test("never uses a stale rudder value as if it were zero or good", () => {
  const run = feed(fresh(), 0, 12 * 60, () => ({ helm: 0, rudder: stale<number>(0.2, 40_000) }));
  assert.equal(run.last.status, "not-assessed");
  assert.equal(run.last.evidence, null);
});

test("missing current gives reduced confidence and says so, and is never treated as zero", () => {
  const withCurrent = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: 6, heel: 24 })).last;
  const noCurrent = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: null, heel: 24 })).last;
  assert.equal(noCurrent.level, "advisory", "rudder and heel still carry the advisory");
  assert.equal(noCurrent.evidence?.current, null, "no number is invented for a missing current");
  assert.ok((noCurrent.confidencePoints as number) < (withCurrent.confidencePoints as number));
  assert.notEqual(noCurrent.confidence, "high");
  assert.ok(noCurrent.confidenceNotes.some((n) => /current is missing/i.test(n) && /rudder/i.test(n)));
  assert.equal(noCurrent.sources.find((s) => s.source === "current")?.quality, "missing");
  assert.doesNotMatch(noCurrent.headline, / A,| A\./);
  // Also reduced when heel is missing too, and the level is not raised by corroboration it does not have.
  const rudderOnly = feed(fresh(), 0, 14 * 60, () => ({ helm: 7, current: null, heel: null })).last;
  assert.equal(rudderOnly.evidence?.promotedByCorroboration, false);
  assert.equal(rudderOnly.evidence?.heel, null);
});

test("autopilot standby suppresses the assessment", () => {
  const run = feed(fresh(), 0, 12 * 60, () => ({ helm: 14, current: 0.3, heel: 24, pilot: "standby" }));
  assert.equal(run.last.status, "not-assessed");
  assert.equal(run.last.level, null);
  assert.ok(run.last.notAssessed.some((r) => r.code === "pilot-standby"));
  // Alarm and direct control are not steering either.
  const alarm = feed(fresh(), 0, 60, () => ({ helm: 14, pilot: "alarm" }));
  assert.ok(alarm.last.notAssessed.some((r) => r.code === "pilot-not-steering"));
  // Unknown pilot state is not assumed to be engaged by default.
  const unknown = feed(fresh(), 0, 12 * 60, () => ({ helm: 14, pilot: missing<string>() }));
  assert.ok(unknown.last.notAssessed.some((r) => r.code === "pilot-state-missing"));
  const staleState = feed(fresh(), 0, 12 * 60, () => ({ helm: 14, pilot: stale<string>("auto", 60_000) }));
  assert.ok(staleState.last.notAssessed.some((r) => r.code === "pilot-state-stale"));
  // Opt in: assessed, with lower confidence and a note.
  const assumed = feed(createHelmLoadMonitor({ config: { allowUnknownPilotState: true } }), 0, 14 * 60, () => ({ helm: 12, pilot: missing<string>() })).last;
  assert.equal(assumed.status, "assessed");
  assert.ok(assumed.confidenceNotes.some((n) => /autopilot state is unknown/i.test(n)));
});

test("a fresh engage settles before anything is assessed, and standby then engage restarts it", () => {
  const first = feed(fresh(), 0, 30, () => ({ helm: 14, current: 6 }));
  assert.ok(first.last.notAssessed.some((r) => r.code === "pilot-settling"));
  const run1 = feed(fresh(), 0, 9 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  const standby = feed(run1.state, 9 * 60 + 5, 9 * 60 + 65, () => ({ helm: 12, pilot: "standby" }));
  assert.equal(standby.last.status, "not-assessed");
  const reengaged = feed(standby.state, 9 * 60 + 70, 9 * 60 + 100, () => ({ helm: 12, current: 6, heel: 24 }));
  assert.ok(reengaged.last.notAssessed.some((r) => r.code === "pilot-settling" || r.code === "insufficient-history"));
});

test("a tack flips the windward sign, so weather helm does not cancel across the tack", () => {
  // Starboard tack: wind from starboard, rudder to port. Port tack: wind from port, rudder to starboard. Same weather helm.
  const run = feed(fresh(), 0, 24 * 60, (t) => {
    const tackAt = 9 * 60;
    if (t < tackAt) return { helm: 12, awaDeg: 42, current: 6, heel: 24 };
    if (t < tackAt + 15) return { helm: 0, awaDeg: 8, current: 6, heel: 0 }; // through the wind, no windward side
    return { helm: 12, awaDeg: -42, current: 6, heel: 24 };
  });
  assert.equal(run.last.level, "advisory");
  assert.equal(run.last.evidence?.helm.windFrom, "port");
  const mean = run.last.evidence?.helm.mean10Deg as number;
  assert.ok(mean > 11 && mean < 13, "mean " + mean);
  // A window that straddles a tack: half on each tack. The raw rudder angle averages near zero, weather helm does not.
  const mixed = feed(fresh(), 0, 13 * 60, (tS) => (tS < 8 * 60 ? { helm: 12, awaDeg: 42, current: 6 } : { helm: 12, awaDeg: -42, current: 6 }));
  let sum = 0;
  let n = 0;
  for (let tS = 3 * 60; tS <= 13 * 60; tS += 5) {
    sum += tS < 8 * 60 ? -12 : 12;
    n += 1;
  }
  assert.ok(Math.abs(sum / n) < 1, "raw rudder mean over a window spanning the tack is near zero: " + sum / n);
  assert.equal(mixed.last.status, "assessed");
  assert.ok((mixed.last.evidence?.helm.mean10Deg as number) > 11, "weather helm mean holds across the tack");
  assert.equal(mixed.last.level, "advisory");
});

test("helm samples are ignored for a settle time after a tack", () => {
  const run = feed(fresh(), 0, 12 * 60, (t) => {
    if (t < 8 * 60) return { helm: 3, awaDeg: 45, current: 2 };
    if (t < 8 * 60 + 10) return { helm: 0, awaDeg: 10, current: 2 };
    // Transient after the tack: a big rudder swing while the boat settles on the new tack.
    if (t < 8 * 60 + 60) return { helm: 25, awaDeg: -45, current: 5 };
    return { helm: 3, awaDeg: -45, current: 2 };
  });
  assert.ok(run.all.every((f) => f.a.level == null || f.a.level === "balanced"), "the post-tack swing is ignored");
});

test("changing the confirmed sail plan restarts the history", () => {
  const run = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  assert.equal(run.last.level, "advisory");
  const reefed: SailState = { ...SAIL, mainsail: "r1" };
  const after = feed(run.state, 14 * 60 + 5, 14 * 60 + 5, () => ({ helm: 3, current: 2, heel: 12 }), reefed);
  assert.equal(after.last.status, "not-assessed");
  assert.ok(after.last.notAssessed.some((r) => r.code === "pilot-settling" || r.code === "insufficient-history"));
  assert.notEqual(sailPlanKey(SAIL), sailPlanKey(reefed));
  const settled = feed(after.state, 14 * 60 + 10, 24 * 60, () => ({ helm: 3, current: 2, heel: 12 }), reefed);
  assert.equal(settled.last.level, "balanced");
  assert.equal(settled.last.sailPlan, "sailing · main R1 · genoa full");
});

test("motoring is not assessed, unknown sail plan lowers confidence and withholds specific advice", () => {
  const motoring = feed(fresh(), 0, 12 * 60, () => ({ helm: 12 }), { ...SAIL, mode: "motoring" });
  assert.ok(motoring.last.notAssessed.some((r) => r.code === "motoring"));
  const unknownPlan: SailState = { ...SAIL, source: "unknown", mode: "unknown" };
  const unknown = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: 6, heel: 24 }), unknownPlan).last;
  assert.equal(unknown.status, "assessed");
  assert.ok(unknown.confidenceNotes.some((n) => /sail plan is not confirmed/i.test(n)));
  assert.equal(unknown.baseline.state, "none");
  assert.equal(unknown.options.length, 1);
  assert.equal(unknown.options[0]?.id, "confirm-plan");
  const sailing = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: 6, heel: 24 })).last;
  assert.ok((unknown.confidencePoints as number) < (sailing.confidencePoints as number));
});

test("estimated inputs are used but lower confidence", () => {
  const run = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: estimated(6), heel: 24 })).last;
  assert.equal(run.status, "assessed");
  assert.ok(run.confidenceNotes.some((n) => /estimated/i.test(n)));
});

test("hysteresis: a short dip does not clear an advisory, a long one does", () => {
  const up = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  assert.equal(up.last.level, "advisory");
  const dip = feed(up.state, 14 * 60 + 5, 15 * 60, () => ({ helm: 2, current: 2, heel: 12 }));
  assert.equal(dip.last.level, "advisory", "one minute of easing does not clear it");
  const back = feed(dip.state, 15 * 60 + 5, 17 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  assert.equal(back.last.level, "advisory");
  const clear = feed(back.state, 17 * 60 + 5, 40 * 60, () => ({ helm: 2, current: 2, heel: 12 }));
  assert.equal(clear.last.level, "balanced");
  const stepsAtAdvisory = clear.all.filter((f) => f.a.level === "advisory").length;
  assert.ok(stepsAtAdvisory > 12, "clearing took a while, " + stepsAtAdvisory + " samples");
});

test("strong helm reaches the strong level and corroboration promotes a watch to an advisory", () => {
  const strong = feed(fresh(), 0, 14 * 60, () => ({ helm: 16, current: 9, heel: 28 })).last;
  assert.equal(strong.level, "strong");
  assert.match(strong.headline, /^Heavily overpressed/);
  const watchOnly = feed(fresh(), 0, 14 * 60, () => ({ helm: 7, current: 1.5, heel: 12 })).last;
  assert.equal(watchOnly.level, "watch");
  assert.deepEqual(watchOnly.options, []);
  assert.match(watchOnly.nextStep ?? "", /reef to R1/);
  assert.equal(watchOnly.evidence?.promotedByCorroboration, false);
  const promoted = feed(fresh(), 0, 14 * 60, () => ({ helm: 7, current: 6, heel: 24 })).last;
  assert.equal(promoted.level, "advisory");
  assert.equal(promoted.evidence?.promotedByCorroboration, true);
});

test("lee helm does not raise a weather-helm advisory", () => {
  const run = feed(fresh(), 0, 14 * 60, () => ({ helm: -10, current: 5, heel: 15 }));
  assert.equal(run.last.level, "balanced");
});

test("a per-sail-plan baseline is learned only while balanced and then tightens the thresholds", () => {
  const cfg = { baselineMinWindows: 5 };
  // 1 degree of weather helm is normal for this plan, wind band and wind speed.
  const learn = feed(createHelmLoadMonitor({ config: cfg }), 0, 40 * 60, () => ({ helm: 1, current: 2, heel: 12, twsKn: 16 }));
  assert.equal(learn.last.level, "balanced");
  assert.equal(learn.last.baseline.state, "learned");
  assert.ok(learn.last.baseline.helmWindows >= 5);
  assert.equal(learn.last.evidence?.helm.thresholdsDeg.source, "learned");
  assert.ok((learn.last.evidence?.helm.thresholdsDeg.watch as number) < DEFAULT_HELM_LOAD_CONFIG.helm.watchDeg);
  // 5 degrees is under the default watch (6) but above this plan's learned watch.
  const on = feed(learn.state, 40 * 60 + 5, 54 * 60, () => ({ helm: 5, current: 2, heel: 12, twsKn: 16 })).last;
  assert.equal(on.level, "watch");
  const off = feed(createHelmLoadMonitor({ config: cfg }), 0, 14 * 60, () => ({ helm: 5, current: 2, heel: 12, twsKn: 16 })).last;
  assert.equal(off.level, "balanced");
  // The baseline is its own cell: another wind speed bin falls back to defaults.
  const other = feed(learn.state, 40 * 60 + 5, 54 * 60, () => ({ helm: 5, current: 2, heel: 12, twsKn: 28 })).last;
  assert.equal(other.evidence?.helm.thresholdsDeg.source, "default");
  // A learned baseline can be exported and restored.
  const restored = createHelmLoadMonitor({ config: cfg, baselines: exportBaselines(learn.state) });
  assert.deepEqual(exportBaselines(restored), exportBaselines(learn.state));
});

test("a problem is never learned as normal and a learned threshold stays within its clamp", () => {
  const cfg = { baselineMinWindows: 5 };
  const run = feed(createHelmLoadMonitor({ config: cfg }), 0, 40 * 60, () => ({ helm: 12, current: 6, heel: 24 }));
  const cells = Object.values(exportBaselines(run.state));
  assert.equal(cells.length, 0, "no baseline recorded while overpressed");
  // Even a baseline learned at the top of the balanced range cannot lift the watch threshold beyond 1.4 x default.
  const high = feed(createHelmLoadMonitor({ config: cfg }), 0, 40 * 60, () => ({ helm: 5.5, current: 2, heel: 12, twsKn: 16 }));
  assert.ok((high.last.evidence?.helm.thresholdsDeg.watch as number) <= 1.4 * DEFAULT_HELM_LOAD_CONFIG.helm.watchDeg + 1e-9);
});

test("options follow the HR38 inventory and reef order", () => {
  const ids = (s: Partial<SailState>, band: "upwind" | "downwind" | "reach" = "upwind", level: 2 | 3 = 2) => suggestHelmOptions({ ...SAIL, ...s }, band, level).map((o) => o.id);
  assert.deepEqual(suggestHelmOptions(SAIL, "upwind", 0), []);
  assert.deepEqual(suggestHelmOptions(SAIL, "upwind", 1), []);
  const full = suggestHelmOptions(SAIL, "upwind", 2);
  // The HR38 has a mainsheet traveller: drop it first, then ease the sheet, then reef. The main always comes first.
  assert.deepEqual(full.slice(0, 3).map((o) => o.id), ["drop-traveller", "ease-main", "reef-main-r1"]);
  assert.match(full[0]?.label ?? "", /Drop the mainsheet traveller to leeward/);
  assert.ok(full.findIndex((o) => o.id === "drop-traveller") < full.findIndex((o) => o.id === "roll-genoa"));
  // No traveller offered when downwind (it does little there) or when the main is down.
  assert.ok(!ids({}, "downwind").includes("drop-traveller"));
  assert.ok(!ids({ mainsail: "down" }).includes("drop-traveller"));
  // A boat without a traveller gets the plain mainsheet advice instead.
  const bare = suggestHelmOptions(SAIL, "upwind", 2, { mainsheetTraveller: false });
  assert.equal(bare[0]?.id, "ease-main");
  assert.ok(!bare.some((o) => o.id === "drop-traveller"));
  // Never genoa first while the main is full.
  assert.notEqual(full[0]?.kind, "headsail");
  assert.ok(ids({}).includes("reef-main-r1"));
  assert.ok(ids({ mainsail: "r1" }).includes("reef-main-r2"));
  assert.ok(ids({ mainsail: "r2" }).includes("reef-main-r3"));
  assert.ok(ids({ mainsail: "r3" }).includes("main-at-r3"));
  // The genoa option is after the main and warns that cutting only the genoa can raise weather helm.
  const genoa = full.find((o) => o.id === "roll-genoa");
  assert.ok(genoa && genoa.rank > (full.find((o) => o.id === "reef-main-r1")?.rank as number));
  assert.match(genoa?.caveats.join(" ") ?? "", /weather helm/);
  assert.deepEqual(suggestHelmOptions({ ...SAIL, mainsail: "r1" }, "upwind", 2).find((o) => o.id === "roll-genoa")?.caveats, []);
  // Drifter first.
  assert.equal(ids({ drifter: true })[0], "drop-drifter");
  // Strong: change down to the staysail.
  assert.ok(ids({ mainsail: "r2", genoa: "reefed" }, "upwind", 3).includes("change-to-staysail"));
  assert.ok(ids({ mainsail: "r2", staysail: true }, "upwind", 3).includes("drop-genoa-keep-staysail"));
  // Downwind with a pole.
  const down = ids({ poledOut: true }, "downwind");
  assert.ok(down.includes("reduce-poled-headsail") && down.includes("reef-main-r1") && !down.includes("bear-away"));
  // The course option never claims to command anything.
  const course = suggestHelmOptions(SAIL, "upwind", 2).find((o) => o.kind === "course");
  assert.match(course?.caveats.join(" ") ?? "", /Nothing is sent to the autopilot/);
  assert.ok(suggestHelmOptions(SAIL, "upwind", 3).length <= 5);
});

test("the current defaults come from the Type 1 drive figures, not the ACU-200 rating", () => {
  const ref = AUTOPILOT_DRIVE_REFERENCE;
  assert.equal(ref.driveConfirmed, false);
  assert.match(ref.driveType, /unconfirmed/);
  const highestTypicalA = ref.typicalPowerW.max / ref.supplyV + ref.courseComputerStandbyA;
  assert.ok(Math.abs(ref.typicalCurrentA.max - ref.typicalPowerW.max / ref.supplyV) < 1e-9);
  assert.equal(DEFAULT_HELM_LOAD_CONFIG.current.elevatedA, 3.5);
  assert.ok(DEFAULT_HELM_LOAD_CONFIG.current.elevatedA > highestTypicalA, "above the highest published normal draw");
  assert.ok(DEFAULT_HELM_LOAD_CONFIG.current.baselineA < DEFAULT_HELM_LOAD_CONFIG.current.elevatedA);
  assert.ok(DEFAULT_HELM_LOAD_CONFIG.current.elevatedA < ref.courseComputerContinuousLimitA / 2, "far below the ACU-200 limit");
});

test("the advisory helm monitor shares no code with the deterministic autopilot alarm", () => {
  const web = readFileSync(new URL("../src/helm-load.ts", import.meta.url), "utf8");
  assert.equal(/alarm-engine|autopilot-overload/.test(web.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), false);
});

test("the monitor is pure: the input state is not modified and replays are identical", () => {
  const a = createHelmLoadMonitor();
  const before = JSON.stringify(a);
  const out = stepHelmLoad(a, { nowMs: T0, sail: SAIL, sample: sampleAt(T0, { helm: 5 }) });
  assert.equal(JSON.stringify(a), before);
  assert.notEqual(out.state, a);
  const inputs = Array.from({ length: 200 }, (_, i) => ({ nowMs: T0 + i * 5000, sail: SAIL, sample: sampleAt(T0 + i * 5000, { helm: 4 + Math.sin(i / 5) }) }));
  assert.deepEqual(replayHelmLoad(inputs).assessments, replayHelmLoad(inputs).assessments);
});

test("bad input is rejected", () => {
  const s = createHelmLoadMonitor();
  const out = stepHelmLoad(s, { nowMs: T0 + 10_000, sail: SAIL, sample: sampleAt(T0 + 10_000, { helm: 5 }) });
  assert.throws(() => stepHelmLoad(out.state, { nowMs: T0 + 20_000, sail: SAIL, sample: sampleAt(T0 + 5_000, { helm: 5 }) }), /backwards/);
  assert.throws(() => stepHelmLoad(out.state, { nowMs: Number.NaN, sail: SAIL }), /finite/);
  assert.throws(() => createHelmLoadMonitor({ config: { helm: { watchDeg: 9, adviseDeg: 6, strongDeg: 13, baselineDeg: 3 } } }), /rise/);
  assert.throws(() => createHelmLoadMonitor({ config: { raiseDelayMs: -1 } }), /non-negative/);
  assert.throws(() => createHelmLoadMonitor({ config: { minCoverageMs: 20 * 60_000 } }), /minCoverageMs/);
});

test("current magnitude is used by default because the shunt sign for a load is unverified", () => {
  const run = feed(fresh(), 0, 14 * 60, () => ({ helm: 12, current: -6, heel: 24 })).last;
  assert.ok((run.evidence?.current?.mean10A as number) > 5.9);
  const signed = feed(createHelmLoadMonitor({ config: { currentUseMagnitude: false } }), 0, 14 * 60, () => ({ helm: 12, current: -6, heel: 24 })).last;
  assert.ok((signed.evidence?.current?.mean10A as number) < 0);
});
