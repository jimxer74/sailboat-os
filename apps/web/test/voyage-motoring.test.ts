import assert from "node:assert/strict";
import test from "node:test";
import { planPassage } from "../src/voyage-schedule.ts";
import { samplingPoints } from "../src/voyage-weather.ts";
import { compareDepartures } from "../src/voyage-window.ts";
import { emptyStretch } from "../src/voyage-comfort.ts";
import { corridor } from "../src/voyage-corridor.ts";
import { highlights } from "../src/voyage-options.ts";
import { evaluateLeg, planTrip } from "../src/voyage-planner.ts";

const grid = corridor({ latitude: 38.93, longitude: 20.55 }, { latitude: 39.13, longitude: 20.55 });
const trip = { earliest: 8, latest: 8, speed: 5, arriveBy: 22, windLimit: 25, waveLimit: 2 };
const conditions = { wind: 15, windFrom: 0, wave: .5, waveFrom: 180, period: 6 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

test("a headwind down the centre of a 12 NM corridor does not generate a powered detour", async () => {
  const g = await grid;
  for (const mode of ["fixed", "fallback"] as const) {
    for (const windFrom of [0, 90, 180]) {
      const plan = planTrip(trip, 120, (_r, lane) => ({ ...conditions, windFrom: lane === 4 ? windFrom : 180 }),
        mode, false, undefined, undefined, g, { motorKn: 5, minSailingKn: 10 });
      assert.equal(plan.options.length, 1);
      const route = plan.preferred!;
      near(route.miles, 12);
      near(route.motorHours, 2.4);
      for (const leg of route.legs) near(leg.motorHours, leg.end - leg.start);
      assert.equal(route.sailingHeadwind, 0);
      if (windFrom === 0) near(route.headwind, 36);
      const row = { route, departureUtc: "2026-12-15T08:00Z", arrivalUtc: "2026-12-15T10:24Z" };
      const [card] = highlights([row], row, undefined, mode === "fallback", row.arrivalUtc);
      assert.ok(!card.labels.includes("Less headwind"));
    }
  }
});

test("motoring counts actual time with current and retains opposition warnings and hard limits", async () => {
  const g = await grid;
  const flow = () => ({ speed: 1, toward: 0 });
  const search = (wind: number, wave: number) => planTrip(trip, 0, () => ({ ...conditions, wind, wave }),
    "fixed", false, flow, undefined, g);
  const route = search(15, .5).preferred!;
  near(route.motorHours, 2);
  near(route.arrival - route.departure, route.motorHours);
  assert.ok(route.legs.every(l => l.opposition && !l.endsUnderSail));
  assert.equal(search(26, .5).preferred, undefined);
  assert.equal(search(15, 2.1).preferred, undefined);
});

test("a mixed leg scores only the intervals sailed, including the last interval before switching", async () => {
  const g = await grid;
  for (const motorFirst of [true, false]) {
    const result = evaluateLeg({ row: 0, lane: 4 }, { row: 1, lane: 4 }, 8, trip,
      r => ({ ...conditions, wind: (r < .5) === motorFirst ? 2 : 12, windFrom: 60 }),
      "fallback", emptyStretch, undefined, undefined, undefined, g, { motorKn: 5, minSailingKn: 3 });
    assert.ok(typeof result !== "string");
    const sailingHours = .5 / 5.2;
    near(result.leg.motorHours, .1);
    near(result.leg.end - 8, sailingHours + .1);
    // At 60 degrees, projected wind is half of true wind. A midpoint switch
    // changes one endpoint of the second sailed interval when sailing first.
    near(result.sailingHeadwind, sailingHours * (motorFirst ? 6 : (6 + 3.5) / 2));
    assert.ok(result.headwind > result.sailingHeadwind);
  }
});

test("exact and window searches do not propose waiting just for a tailwind under power", async () => {
  const g = await grid;
  const now = Date.UTC(2026, 11, 15);
  const at = (h: number) => ({ utc: new Date(now + h * 3600000).toISOString() });
  const values = (v: number) => new Map(Array.from({ length: 48 }, (_, h) => [now + h * 3600000, v]));
  const batch = samplingPoints(g.position).map(p => {
    const direction = values(0);
    direction.set(now + 11 * 3600000, 90);
    for (let h = 12; h < 48; h++) direction.set(now + h * 3600000, 180);
    return { retrieved: now, wind: { ...p, values: values(15), direction },
      waves: { ...p, values: values(.5), direction: values(180), period: values(6) } };
  });
  const request = { now, weather: "forecast" as const, windLimit: 25, waveLimit: 2,
    propulsion: { kind: "fixed" as const, motorKn: 5 }, batch };
  const exact = await planPassage(g, { ...request, departure: at(8) });
  const window = await compareDepartures(g, { ...request, window: { earliest: at(8), latest: at(12) }, stepMinutes: 60 });
  assert.ok(exact.weatherUsed && window.status === "compared");
  assert.equal(window.slots.filter(s => s.status === "available").length, 5);
  for (const list of [exact.highlights(), window.highlights]) {
    assert.equal(list.length, 1);
    assert.equal(list[0].option.departureUtc, at(8).utc);
    near(list[0].option.route.motorHours, 2.4);
    assert.ok(!list[0].labels.includes("Less headwind"));
  }
});
