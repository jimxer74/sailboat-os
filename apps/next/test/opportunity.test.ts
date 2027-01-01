import assert from "node:assert/strict";
import { test } from "node:test";
import { practiceQuestion } from "../src/explore.js";
import { MAX_HOURS, SECTORS, lightAt, lookAround, placeAt, ringOf, seaAround, sectorOf, shapesOf, spanOf, type Question, type Sea, type Weather } from "../src/opportunity.js";
import { boxOf } from "../src/study.js";
import { area, intersects, ionian, loadCoast } from "../src/passage-geography/coast.js";
const { project } = ionian;
import { SAILING_LIGHT } from "../src/trial.js";

const H = 3_600_000;
const T = Date.UTC(2027, 5, 14, 2);
const HERE = [20, 39] as const;
const calm = { windKn: 10, windFromDeg: 0, gustKn: 14, waveM: 1, waveFromDeg: 90, periodS: 7 };
const model: Question["model"] = { revision: "t", current: { speedKn: 0, towardDeg: 0 }, propulsion: { kind: "sail-only" }, polar: { winds: [8, 12], rows: [{ angle: 45, speeds: [5, 5] }, { angle: 180, speeds: [5, 5] }] } };
const likes = { preferredWindMinKn: 5, preferredWindMaxKn: 16, preferredAngleMinDeg: 45, preferredAngleMaxDeg: 150, maxGustKn: 20, maxWaveM: 2, minPeriodS: 5 };
const open: Sea[] = Array.from({ length: SECTORS }, () => ({ landNm: Infinity, knownNm: Infinity }));
const ask = (weather: Question["weather"], hours = 4, more: Partial<Question> = {}) => lookAround({ origin: HERE, departure: T, until: T + hours * H, weather, model, likes, sea: open, ...more });
const steady = (more: Partial<Weather> = {}) => () => ({ ...calm, until: T + 48 * H, ...more });
const at = (sectors: ReturnType<typeof ask>, bearing: number) => sectors.find((sector) => sector.bearing === bearing)!;

test("wind from the north closes the north, and only the angle from the bow counts", () => {
  const sectors = ask(steady());
  assert.equal(sectors.length, SECTORS);
  assert.deepEqual(sectors.filter(({ end }) => end === "against").map(({ bearing }) => bearing).filter((bearing) => bearing % 10 === 0), [0, 10, 20, 30, 40, 320, 330, 340, 350]);
  assert.deepEqual([at(sectors, 90).nm, at(sectors, 90).angles, at(sectors, 90).pieces.map(({ level }) => level)], [20, [90, 90], ["good"]]);
  assert.deepEqual(at(sectors, 180).pieces.map(({ level }) => level), ["less"], "a run is within the limits, and not as it is liked");
  const east = ask(steady({ windFromDeg: 90 }));
  assert.deepEqual([at(east, 0).end, at(east, 90).end, at(east, 90).nm], ["time", "against", 0]);
});

test("the wind that changes on the way changes the directions", () => {
  const shift: Question["weather"] = (time) => ({ ...calm, ...(time < T + 2 * H ? { windFromDeg: 0, until: T + 2 * H } : { windFromDeg: 90, until: T + 48 * H }) });
  const sectors = ask(shift);
  assert.deepEqual([at(sectors, 90).end, at(sectors, 90).nm, at(sectors, 90).endsAt], ["against", 10, T + 2 * H]);
  assert.deepEqual([at(sectors, 180).nm, at(sectors, 180).pieces.map(({ level, fromNm, toNm }) => [level, fromNm, toNm])], [20, [["less", 0, 10], ["good", 10, 20]]]);
  assert.equal(at(ask(shift, 4, { departure: T + 2 * H, until: T + 6 * H }), 0).end, "time", "and leaving later opens the north");
});

test("what is missing is not known, and never good", () => {
  assert.ok(ask(() => null).every(({ end, nm, pieces }) => end === "weather" && nm === 0 && !pieces.length));
  assert.ok(ask(steady({ windKn: null })).every(({ end, nm }) => end === "weather" && nm === 0));
  assert.ok(ask(steady({ windKn: 30 })).every(({ end }) => end === "speed"), "no speed is known for that wind");
  assert.ok(ask(steady(), 4, { model: { ...model, polar: null } }).every(({ end }) => end === "speed"));
  for (const missing of [{ gustKn: null }, { waveM: null }, { periodS: null }]) assert.deepEqual(at(ask(steady(missing)), 90).pieces.map(({ level }) => level), ["unknown"]);
  const ends = at(ask((time) => (time < T + H ? { ...calm, until: T + H } : null)), 90);
  assert.deepEqual([ends.end, ends.nm, ends.endsAt], ["weather", 5, T + H]);
});

test("past a limit is said with the limit", () => {
  const south: Question["weather"] = (_, [, lat]) => ({ ...calm, gustKn: lat < 38.95 ? 23 : 14, until: T + 48 * H });
  const sector = at(ask(south), 180);
  assert.deepEqual([sector.pieces.map(({ level }) => level), sector.over], [["less", "over"], ["Gusts 23 kn, limit 20"]]);
  assert.ok(at(ask(south), 90).pieces.every(({ level }) => level === "good"));
  assert.equal(at(ask(steady({ gustKn: null, waveM: 3 })), 90).pieces[0]!.level, "over", "a known breach is not hidden by what is missing");
});

test("the time is bounded, and ends at the minute that was asked for", () => {
  assert.equal(at(ask(steady(), 0.6), 90).nm, 3);
  assert.throws(() => ask(steady(), 0));
  assert.throws(() => ask(steady(), MAX_HOURS + 1));
});

test("places on the map", () => {
  for (const bearing of [0, 90, 200, 350]) assert.equal(sectorOf(HERE, placeAt(HERE, bearing, 7)) * 2, bearing);
  const [lon, lat] = placeAt(HERE, 90, 60);
  assert.ok(Math.abs(lat - 39) < 1e-9 && Math.abs((lon - 20) * Math.cos((39 * Math.PI) / 180) - 1) < 1e-9);
  const ring = ringOf(HERE, 90, 4);
  assert.deepEqual(ring[0], ring.at(-1));
  const sectors = ask(steady());
  const shapes = shapesOf(HERE, sectors);
  assert.deepEqual(shapes.map(({ level }) => level), ["good", "less", "good"], "one shape for each colour side by side");
  assert.equal(shapes.reduce((sum, { ring: each }) => sum + (each.length - 1) / 4, 0), sectors.filter(({ nm }) => nm > 0).length, "and every direction is in one of them");
});

test("how long is until before dark, or the hours asked for, and daylight is not made up", () => {
  const light = { from: T, until: T + 24 * H, days: [{ from: T + 2 * H, until: T + 10 * H }] };
  const until = (length: Parameters<typeof spanOf>[0], hour: number) => { const span = spanOf(length, T + hour * H, light); return [span.until === null ? null : (span.until - T) / H, span.note]; };
  assert.deepEqual([0, 2, 10, 25].map((hour) => lightAt(light, T + hour * H).kind), ["dark", "light", "dark", "unknown"]);
  assert.deepEqual(until({ kind: "before-dark", hours: 1 }, 4), [9, ""]);
  assert.deepEqual(until({ kind: "before-dark", hours: 3 }, 8), [null, "Too little daylight left"]);
  assert.deepEqual(until({ kind: "before-dark", hours: 1 }, 11), [null, "It is dark then"]);
  assert.deepEqual(until({ kind: "before-dark", hours: 1 }, 30), [null, "Daylight not known for this day"]);
  assert.deepEqual(until({ kind: "hours", hours: 3 }, 4), [7, ""]);
  assert.deepEqual(until({ kind: "hours", hours: 3 }, 8), [11, "Dark by then"]);
  assert.deepEqual(until({ kind: "hours", hours: 3 }, 22), [25, "Daylight not known"]);
});

test("the trial differs between the morning and the evening", () => {
  const going = (hour: number, hours: number) => lookAround(practiceQuestion(T, [20.1325, 39.2455], T + hour * H, T + (hour + hours) * H, open)).filter(({ nm }) => nm > 0).map(({ bearing }) => bearing);
  const [morning, evening] = [going(5, 3), going(12, 3)];
  assert.ok(morning.includes(90) && !morning.includes(0));
  assert.ok(evening.includes(0) && !evening.includes(90));
  assert.equal(SAILING_LIGHT.days.length, 2);
});

test("a direction ends before the coast, and where the coastline is no longer known", () => {
  const sea = (landNm: number, knownNm: number) => open.map(() => ({ landNm, knownNm }));
  const to = (landNm: number, knownNm: number) => { const { end, nm, endsAt, pieces } = at(ask(steady(), 4, { sea: sea(landNm, knownNm) }), 90); return [end, nm, (endsAt - T) / H, pieces.map(({ level }) => level).join()]; };
  assert.deepEqual(to(7, 12), ["land", 7, 1.4, "good"]);
  assert.deepEqual(to(Infinity, 12), ["edge", 12, 2.4, "good"], "nothing is said of the sea past it");
  assert.deepEqual(to(Infinity, 30), ["time", 20, 4, "good"]);
  assert.deepEqual([to(0, 12), to(Infinity, 0)], [["land", 0, 0, ""], ["edge", 0, 0, ""]]);
  assert.equal(at(ask(steady(), 4, { sea: sea(0, 12) }), 0).end, "land", "land is said before the wind");
});

test("the coast is measured over the whole width of a direction, with the margin", () => {
  const NM = 1852;
  const flat = ([lon, lat]: readonly [number, number]) => [(lon - 20) * 60 * Math.cos((39 * Math.PI) / 180) * NM, (lat - 39) * 60 * NM] as const;
  const box = (west: number, south: number, width: number, height = width) => [[west, south], [west + width, south], [west + width, south + height], [west, south + height], [west, south]].map(([x, y]) => [x! * NM, y! * NM] as const);
  const known = box(-10, -10, 20);
  const far = (land: ReturnType<typeof box>[], bearing: number, margin = 0) => { const { landNm, knownNm } = seaAround(HERE, flat, land, known, margin)[bearing / 2]!; return [landNm, knownNm].map((nm) => Math.round(nm * 100) / 100); };
  const island = [box(4, -1, 2), box(7, -1, 1)];
  assert.deepEqual([far(island, 90), far(island, 90, 185.2)], [[4, 10], [3.9, 9.9]], "the first land counts, also with water behind it");
  assert.deepEqual([far(island, 0), far(island, 44)], [[Infinity, 10], [Infinity, far([], 44)[1]!]]);
  // An islet of 40 m, 5 miles away and off the middle line, which the line itself would pass.
  const islet = [box(5, 0.05, 0.02)];
  assert.ok(far(islet, 90)[0]! < 5.01, "an islet beside the middle line is not missed");
  assert.ok(seaAround(HERE, flat, [box(-1, -1, 2)], known, 0).every(({ landNm }) => landNm === 0), "on land nothing is open");
  assert.ok(seaAround(HERE, flat, [box(0.05, -1, 2)], known, 150).every(({ landNm }) => landNm === 0), "nor within the margin");
  assert.ok(seaAround([21, 39], flat, [], known, 0).every(({ knownNm }) => knownNm === 0), "outside the known area nothing is known");
  assert.ok(seaAround(HERE, flat, [], [[0, 0]], 150).every(({ knownNm }) => knownNm === 0), "nor without a coastline");
});

test("on the real coastline no direction comes within the margin of land, and islands block some", async () => {
  const land = (await loadCoast())!;
  const origin = [20.1325, 39.2455] as const;
  const from = project(origin);
  const began = performance.now();
  const sea = seaAround(origin, project, land, boxOf(area), 150);
  const took = performance.now() - began;
  assert.ok(took < 1000, `${took} ms`);
  sea.forEach(({ landNm, knownNm }, index) => {
    const nm = Math.min(landNm, knownNm);
    // A side or the middle of each in turn, because this is slow.
    const part = [-0.45, 0, 0.45][index % 3]!;
    assert.ok(!intersects(from, project(placeAt(origin, (index + part) * 2, nm)), land, 149), `${index * 2}°`);
  });
  const ends = new Set(sea.map(({ landNm, knownNm }) => landNm < knownNm));
  assert.equal(ends.size, 2, "some end at land and some at the edge");
  assert.ok(sea[90]!.landNm < 1 && sea[0]!.landNm > sea[0]!.knownNm);
  assert.equal(await loadCoast("damaged"), null);
});
