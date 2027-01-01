import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { distribute, writeShares, type Spread } from "../src/distribution.js";
import type { Command, Report } from "../src/link.js";
import type { PassageHour } from "../src/passage.js";
import { bandOf, waveColour, WAVE_BANDS, windColour, WIND_BANDS } from "../src/ramp.js";
import type { PassagePlan, Scenario } from "../src/scenario.js";
import { mount } from "../src/view.js";
import { supplied } from "./helpers.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const plan = structuredClone(supplied("passage-idea").passage!.plans[0]!) as PassagePlan;
type Met = PassageHour["sample"]["encounters"][number];
const calm = { segmentId: plan.segments[0]!.id, windKn: 14, gustKn: 18, windAngleDeg: 90, waveM: 0.6, periodS: 6, waveAngleDeg: 100, limits: [], unknown: [] };
/** One passage of stretches, each with its length in minutes. */
function passage(...stretches: [minutes: number, met?: Partial<Met>][]): PassageHour {
  let now = 0;
  const encounters = stretches.map(([minutes, met]) => ({ ...calm, ...met, from: now, until: (now += minutes * MINUTE) }));
  return { departure: 0, arrival: now, sample: { encounters } } as unknown as PassageHour;
}
const minutes = ({ shares }: Spread) => Object.fromEntries(shares.filter(({ ms }) => ms).map(({ name, ms }) => [name, ms / MINUTE]));

test("hours are added up by how long each stretch lasts, not by how many there are", () => {
  const spread = distribute(passage([10, { windKn: 9.5 }], [20, { windKn: 9.9 }], [150, { windKn: 12 }], [60, { windKn: 22 }]), plan);
  assert.deepEqual(minutes(spread.wind), { "0–10 kn": 30, "10–20 kn": 150, "20–30 kn": 60 });
  assert.deepEqual(writeShares(spread.wind.shares, spread.totalMs, "hours"), ["0.5 h", "2.5 h", "1 h", "0 h", "0 h"]);
  assert.deepEqual(writeShares(spread.wind.shares, spread.totalMs, "percent"), ["13%", "62%", "25%", "0%", "0%"]);
});

test("a range starts at its lower end and stops before its upper one", () => {
  const wind = (kn: number) => bandOf(WIND_BANDS, kn).name;
  assert.deepEqual([0, 9.99, 10, 19.99, 20, 29.99, 30, 90].map(wind), ["0–10 kn", "0–10 kn", "10–20 kn", "10–20 kn", "20–30 kn", "20–30 kn", "30+ kn", "30+ kn"]);
  assert.deepEqual([0, 0.5, 0.99, 1, 1.5, 2, 9].map((m) => bandOf(WAVE_BANDS, m).name), ["0–0.5 m", "0.5–1 m", "0.5–1 m", "1–1.5 m", "1.5–2 m", "2+ m", "2+ m"]);
  const sail = (angle: number) => Object.keys(minutes(distribute(passage([60, { windAngleDeg: angle }]), { ...plan, criteria: { ...plan.criteria, preferredAngleMinDeg: 0 } }).sail))[0];
  assert.deepEqual([0, 59.9, 60, 119.9, 120, 180].map(sail), ["Close, under 60°", "Close, under 60°", "Beam, 60–120°", "Beam, 60–120°", "Downwind, 120–180°", "Downwind, 120–180°"]);
  const waves = (angle: number) => Object.keys(minutes(distribute(passage([60, { waveAngleDeg: angle }]), plan).direction))[0];
  assert.deepEqual([44.9, 45, 90, 135, 180].map(waves), ["Head, under 45°", "Beam, 45–90°", "Quartering, 90–135°", "Following, 135–180°", "Following, 135–180°"]);
});

test("a range has the colour of its middle on the shared scale, or of its lower end when it is open", () => {
  assert.deepEqual(WIND_BANDS.map(({ colour }) => colour), [5, 15, 25, 30].map(windColour));
  assert.deepEqual(WAVE_BANDS.map(({ colour }) => colour), [0.25, 0.75, 1.25, 1.75, 2].map(waveColour));
});

test("what is not known is its own part of the whole, never sailing, calm or left out", () => {
  const met = distribute(passage([60], [60, { windKn: null }], [60, { windAngleDeg: null }], [60, { waveM: null, waveAngleDeg: null, gustKn: null, periodS: null }]), plan);
  assert.deepEqual(minutes(met.sail), { "Beam, 60–120°": 120, "Not known": 120 });
  assert.deepEqual(minutes(met.wind), { "10–20 kn": 180, "Not known": 60 });
  assert.deepEqual([minutes(met.height), minutes(met.direction)], [{ "0.5–1 m": 180, "Not known": 60 }, { "Quartering, 90–135°": 180, "Not known": 60 }]);
  assert.deepEqual(met.direction.shares.map(({ colour }) => colour), [0.25, 0.75, 1.25, 2].map(waveColour).concat(null as never), "following is the best and head the worst, in the colours of the heights");
  assert.deepEqual([met.gust, met.period], [{ value: 18, pastMs: 0, partly: true }, { value: 6, pastMs: 0, partly: true }]);
  for (const { shares } of [met.sail, met.wind, met.height, met.direction]) assert.equal(shares.reduce((sum, { ms }) => sum + ms, 0), met.totalMs);
  assert.deepEqual(minutes(distribute(passage([60, { gustKn: 10, unknown: ["Inconsistent gust"] }]), plan).wind), { "Not known": 60 });
});

test("a leg planned under engine and an estimated one are told apart, and neither has a point of sail", () => {
  const engine = structuredClone(plan);
  engine.segments[1]!.propulsion = "motor";
  const spread = distribute(passage([60, { segmentId: engine.segments[1]!.id, windKn: null, windAngleDeg: null }], [60, { windKn: 3 }], [60]), engine);
  assert.deepEqual(minutes(spread.sail), { "Motor, planned": 60, "Motor, estimated": 60, "Beam, 60–120°": 60 });
});

test("rounded parts still make the whole, and a small one is never written as nothing", () => {
  const shares = distribute(passage([60], [60, { windKn: 5 }], [60, { windKn: 25 }]), plan).wind.shares;
  assert.deepEqual(writeShares(shares, 3 * HOUR, "percent").slice(0, 3), ["34%", "33%", "33%"]);
  const long = distribute(passage([1], [5999, { windKn: 25 }]), plan);
  assert.deepEqual([writeShares(long.wind.shares, long.totalMs, "percent")[1], writeShares(long.wind.shares, long.totalMs, "hours")[1]], ["<1%", "<0.1 h"]);
});

function open(change: (scenario: Scenario) => void = () => {}) {
  const scenario = structuredClone(supplied("passage-idea")) as Scenario;
  change(scenario);
  const { document } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8")) as unknown as { document: Document };
  let send = (_: Command) => {};
  let state: Report["state"] = null;
  mount(document, [scenario], { send: (message) => (state = message.state), listen: (hear) => (send = hear) }, () => {});
  const click = (element: Element) => { const event = document.createEvent("Event"); event.initEvent("click", true, true); element.dispatchEvent(event); };
  const get = (id: string) => document.getElementById(id)!;
  const press = (id: string) => click(get(id));
  press("page-plan");
  click(get("plan-kind").querySelector('[data-value="idea"]')!);
  return {
    get, press, send,
    run: () => state!.run,
    unit: (value: string) => click(get("compare-unit").querySelector(`[data-value="${value}"]`)!),
    lines: () => [...get("compare-rows").querySelectorAll(".share")].map((line) => [...line.children].map((cell) => cell.textContent).join(" | ")),
    summary: () => [...get("compare-rows").children].filter((line) => line.className !== "share").map((line) => line.textContent),
  };
}

test("a row opens for both times, in hours or percent, and changes nothing else", () => {
  const app = open();
  for (let n = 0; n < 2; n += 1) app.press("compare-earlier-0");
  const before = [app.summary(), app.run(), app.get("compare-when-0").textContent, app.get("compare-when-1").textContent, app.get("headline").textContent];
  assert.deepEqual([app.lines(), app.get("compare-unit").hidden], [[], true]);
  app.press("compare-open-sail");
  assert.equal(app.get("compare-open-sail").getAttribute("aria-expanded"), "true");
  assert.ok(app.lines().some((line) => /^Motor, estimated \| 2 h \| /.test(line)), app.lines().join("\n"));
  app.unit("percent");
  assert.ok(app.lines().some((line) => /^Motor, estimated \| 67% \| /.test(line)), app.lines().join("\n"));
  app.press("compare-open-wind");
  app.press("compare-open-waves");
  assert.ok(app.lines().some((line) => /^Gusts up to \| 18 kn/.test(line)) && app.lines().some((line) => /^Shortest period/.test(line)), app.lines().join("\n"));
  assert.deepEqual([app.summary(), app.run(), app.get("compare-when-0").textContent, app.get("compare-when-1").textContent, app.get("headline").textContent], before);
  for (const name of ["sail", "wind", "waves"]) app.press(`compare-open-${name}`);
  assert.deepEqual([app.lines(), app.get("compare-unit").hidden], [[], true]);
});

test("part of the wind missing shows as not known, and a broken limit is still said", () => {
  // Leaving at 06:00 on Tuesday meets 40 kn gusts on the first leg, and no wind forecast on the next one.
  const start = supplied("passage-idea").start;
  const [first, next] = plan.segments;
  const leave = start + 25 * HOUR;
  const app = open((scenario) => {
    for (const forecast of scenario.passage!.forecasts) {
      forecast.intervals = forecast.intervals.flatMap((row) => {
        if (row.from >= leave + 6 * HOUR || row.until <= leave) return [row];
        const inside = { ...row, from: Math.max(row.from, leave), until: Math.min(row.until, leave + 6 * HOUR) };
        const rest = [{ ...row, until: inside.from }, { ...row, from: inside.until }].filter(({ from, until }) => from < until);
        return [...rest, row.segmentId === first!.id ? { ...inside, gustKn: 40 } : row.segmentId === next!.id ? { ...inside, windKn: null } : inside];
      });
    }
  });
  for (let n = 0; n < 30 && app.get("compare-when-0").textContent !== "Tue 06:00"; n += 1) app.press(app.get("compare-when-0").textContent! < "Tue 06:00" ? "compare-later-0" : "compare-earlier-0");
  assert.equal(app.get("compare-when-0").textContent, "Tue 06:00");
  assert.match(app.summary().find((line) => line!.startsWith("Limits"))!, /Over.*Gusts 40 kn, limit 22.*Part of the forecast is missing/);
  app.press("compare-open-wind");
  const lines = app.lines();
  assert.ok(lines.some((line) => line.startsWith("Not known | ")), lines.join("\n"));
  assert.ok(lines.some((line) => /^Gusts up to \| 40 kn.*over your limit, 22 kn/.test(line)), lines.join("\n"));
});

test("an expired forecast leaves no hours behind", () => {
  const app = open();
  app.press("compare-open-wind");
  assert.ok(app.lines().length > 1);
  for (let n = 0; n < 11; n += 1) app.send({ kind: "step" });
  assert.deepEqual(app.lines(), []);
  assert.equal(app.get("compare-open-wind").getAttribute("aria-expanded"), "true", "it opens again with the next forecast");
});
