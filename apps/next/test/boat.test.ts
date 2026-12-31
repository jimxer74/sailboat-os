import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { drawYacht } from "../src/boat.js";
import { drawBoat, sailsFor } from "../src/sailing.js";
import { drawScene } from "../src/scene.js";

const { document } = parseHTML("<html><body></body></html>") as unknown as { document: Document };
const hullOf = (element: Element) => element.querySelector(".boat")!.getAttribute("d");

test("every picture of the yacht has the same hull, and it is drawn in one file only", () => {
  const { element } = drawYacht(document);
  assert.equal(hullOf(drawBoat(document, "yacht").element), hullOf(element));
  assert.equal(hullOf(drawScene(document, { map: null, wind: null, waves: null, headingDeg: 90 })), hullOf(element));
  const directory = new URL("../src/", import.meta.url);
  assert.deepEqual(readdirSync(directory).filter((name) => name.endsWith(".ts") && readFileSync(new URL(name, directory), "utf8").includes(hullOf(element)!)), ["boat.ts"]);
});

test("only the sails differ: down at anchor and under engine, to leeward when sailing, one on each side downwind", () => {
  const { element, set } = drawYacht(document);
  const sails = () => [...element.querySelectorAll(".sail")].map((sail) => ((sail as SVGElement).dataset.set === "true" ? (sail as SVGElement).style.getPropertyValue("transform") : null));
  assert.deepEqual(sails(), [null, null]);
  set(sailsFor("Beam, 60–120°", 90)!);
  assert.deepEqual(sails(), ["rotate(45deg) scaleX(-1)", "rotate(40deg) scaleX(-1)"], "the wind from starboard puts both to port");
  set(sailsFor("Downwind", 170)!);
  assert.deepEqual(sails(), ["rotate(80deg) scaleX(-1)", "rotate(-65deg) scaleX(1)"]);
  set(sailsFor("Motor, planned", 90)!);
  assert.deepEqual([sails(), (element.querySelector(".deck") as SVGElement).dataset.set], [[null, null], "true"]);
});
