import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { isInside } from "../src/angle.js";
import { waveColour, windColour } from "../src/ramp.js";
import { viewAnchor } from "../src/anchor.js";
import { evidenceAt } from "../src/world.js";
import { anchorReachM, drawScene, waveArrowBearing, type Scene } from "../src/scene.js";
import { supplied } from "./helpers.js";

const { document } = parseHTML("<html><body></body></html>");
const draw = (scene: Partial<Scene>) => drawScene(document as unknown as Document, { map: null, wind: null, waves: null, headingDeg: null, ...scene });
const turn = (scene: SVGElement, selector: string) => scene.querySelector(selector)!.getAttribute("transform");

test("wind, waves and boat are turned to their own directions, north up", () => {
  const scene = draw({ wind: { fromDeg: 180, speedKn: 21 }, waves: { fromDeg: 200, heightM: 1.6 }, headingDeg: 175 });
  assert.equal(turn(scene, ".wind"), "rotate(180)");
  assert.equal(turn(scene, ".waves"), "rotate(200)");
  assert.equal(scene.querySelector(".boat")!.parentElement!.parentElement!.getAttribute("transform"), "rotate(175) scale(1.15)");
  assert.equal(scene.querySelectorAll(".wind path").length, 1, "one wind arrow");
  assert.equal(scene.querySelector(".wind path")!.getAttribute("fill"), windColour(21));
});

test("colours are the same as on v0.1's route options", async () => {
  const old = await import("../../web/src/voyage-wizard-results.js");
  for (let kn = 0; kn <= 60; kn += 0.5) assert.equal(windColour(kn), old.windArrowColor(kn));
  for (let metres = 0; metres <= 6; metres += 0.05) assert.equal(waveColour(metres), old.waveHeightColor(metres));
});

test("nothing is drawn for what is not known", () => {
  const empty = draw({});
  for (const part of [".wind", ".waves", ".wave-arrow", ".land"]) assert.equal(empty.querySelector(part), null);
  assert.equal(empty.querySelector(".boat")!.tagName.toLowerCase(), "circle", "no heading, so no bow");
  assert.equal(draw({ waves: { fromDeg: null, heightM: 2 } }).querySelector(".waves"), null);
  assert.equal(draw({ waves: { fromDeg: 90, heightM: null } }).querySelector(".waves"), null);
  assert.equal(draw({ wind: { fromDeg: 90, speedKn: null } }).querySelector(".wind path")!.getAttribute("fill"), "none", "no colour without a speed");
});

test("in the supplied bays, the shore shows on the anchor map and no boat is ever on land", () => {
  for (const name of ["settled-anchorage", "changing-anchorage"]) {
    const scenario = supplied(name);
    const { land } = scenario.map!;
    for (let now = scenario.start; now <= scenario.end; now += 3_600_000) {
      const view = viewAnchor(evidenceAt(scenario, [], now), 20 * 60_000);
      for (const place of [view.boat!, ...view.neighbours.map((other) => other.place)]) assert.ok(!land.some((outline) => isInside(place, outline)), `${name}: boat at ${place.map(Math.round)}`);
      const reach = anchorReachM(view);
      const shore = land[0]!.filter(([east, north]) => Math.abs(east) < reach * 1.5 && Math.abs(north) < reach);
      assert.ok(shore.length >= 5, `${name}: ${shore.length} shore points in view`);
    }
  }
});

test("in the supplied bays, waves come from open water and never from the land", () => {
  for (const name of ["settled-anchorage", "changing-anchorage"]) {
    const { map, forecasts } = supplied(name);
    const from = new Set(forecasts.flatMap((forecast) => forecast.points.map((point) => point.waveFromDeg!)));
    assert.ok(from.size > 1);
    for (const deg of from) {
      const angle = (deg * Math.PI) / 180;
      for (const metres of [150, 250, 350, 600]) assert.ok(!map!.land.some((outline) => isInside([Math.sin(angle) * metres, Math.cos(angle) * metres], outline)), `${name}: ${deg}° at ${metres} m`);
    }
  }
});

test("the wave arrow stays on water and clear of the wind arrow for any wind", () => {
  for (const name of ["settled-anchorage", "changing-anchorage"]) {
    const { map } = supplied(name);
    for (let from = 0; from < 360; from += 10) {
      const bearing = waveArrowBearing(map, from);
      if (bearing === null) continue;
      const radius = (map!.widthM / 100) * 36;
      const angle = (bearing * Math.PI) / 180;
      assert.ok(!map!.land.some((outline) => isInside([Math.sin(angle) * radius, Math.cos(angle) * radius], outline)));
      assert.ok(Math.abs(((bearing - from + 540) % 360) - 180) >= 30);
    }
  }
});
