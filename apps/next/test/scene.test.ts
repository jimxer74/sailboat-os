import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { isInside } from "../src/angle.js";
import { waveColour, windColour } from "../src/ramp.js";
import { drawScene, waveArrowBearing, type Scene } from "../src/scene.js";
import { supplied } from "./helpers.js";

const { document } = parseHTML("<html><body></body></html>");
const draw = (scene: Partial<Scene>) => drawScene(document as unknown as Document, { map: null, wind: null, waves: null, headingDeg: null, ...scene });
const turn = (scene: SVGElement, selector: string) => scene.querySelector(selector)!.getAttribute("transform");

test("wind, waves and boat are turned to their own directions, north up", () => {
  const scene = draw({ wind: { fromDeg: 180, speedKn: 21, gustKn: 30 }, waves: { fromDeg: 200, heightM: 1.6 }, headingDeg: 175 });
  assert.equal(turn(scene, ".wind"), "rotate(180)");
  assert.equal(turn(scene, ".waves"), "rotate(200)");
  assert.equal(scene.querySelector(".boat")!.parentElement!.getAttribute("transform"), "rotate(175)");
  assert.equal(scene.querySelector(".steady")!.getAttribute("fill"), windColour(21));
  assert.equal(scene.querySelector(".gusts")!.getAttribute("fill"), windColour(30));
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
  assert.equal(draw({ wind: { fromDeg: 90, speedKn: 10, gustKn: null } }).querySelector(".gusts"), null);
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
