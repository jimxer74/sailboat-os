import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { wizardOptionsMap } from "../src/voyage-wizard-options-map.ts";

test("options map draws numbered tracks and updates the selected solid line", () => {
  const { document } = parseHTML("<html></html>");
  const map = wizardOptionsMap(document, { loadLand: async () => [] });
  document.body.append(map.element);
  map.setTracks([
    {
      id: "opt-0",
      label: "Preferred",
      selected: true,
      positions: [
        { latitude: 38.93, longitude: 20.68 },
        { latitude: 39.2, longitude: 20.4 },
        { latitude: 39.43, longitude: 20.2 },
      ],
    },
    {
      id: "opt-1",
      label: "Gentler",
      selected: false,
      positions: [
        { latitude: 38.93, longitude: 20.68 },
        { latitude: 39.1, longitude: 20.55 },
        { latitude: 39.43, longitude: 20.2 },
      ],
    },
  ], true);
  assert.ok(map.element.querySelector(".wz-full"));
  assert.equal(map.element.querySelectorAll(".wz-opt-track").length, 2);
  assert.equal(map.element.querySelectorAll(".wz-opt-label").length, 2);
  assert.equal(map.element.querySelector(".wz-opt-track.wz-opt-selected")?.getAttribute("data-option"), "opt-0");
  assert.match(map.element.querySelector(".wz-hint")!.textContent!, /Preferred/);
  assert.doesNotMatch(map.element.querySelector(".wz-hint")!.textContent!, /selected|solid track/i);

  const picks: string[] = [];
  map.onSelect(id => picks.push(id));
  map.element.querySelector('.wz-opt-label[data-option="opt-1"]')!
    .dispatchEvent(new document.defaultView!.Event("pointerdown", { bubbles: true }));
  assert.deepEqual(picks, ["opt-1"]);

  map.setTracks(map.tracks.map(t => ({ ...t, selected: t.id === "opt-1" })));
  assert.equal(map.element.querySelector(".wz-opt-track.wz-opt-selected")?.getAttribute("data-option"), "opt-1");
  assert.match(map.element.querySelector(".wz-hint")!.textContent!, /Gentler/);
  assert.doesNotMatch(map.element.querySelector(".wz-hint")!.textContent!, /selected|solid track/i);
  assert.equal(map.element.querySelector('.wz-opt-label[data-option="opt-1"]')?.getAttribute("aria-pressed"), "true");
});

test("Wind arrows overlay is independent of colour mode and sits off the track", () => {
  const { document } = parseHTML("<html></html>");
  const map = wizardOptionsMap(document, { loadLand: async () => [] });
  document.body.append(map.element);
  map.setTracks([{
    id: "opt-0",
    label: "Preferred",
    selected: true,
    positions: [
      { latitude: 38.93, longitude: 20.68 },
      { latitude: 39.43, longitude: 20.2 },
    ],
  }], true);
  map.setColoring({
    label: "Point of sail",
    segments: [{
      from: { latitude: 38.93, longitude: 20.68 },
      to: { latitude: 39.43, longitude: 20.2 },
      cls: "wz-mix-green",
      label: "Beam",
    }],
  });
  map.setWindBarbs([
    {
      at: { latitude: 39.1, longitude: 20.4 },
      fromDeg: 45,
      towardDeg: 225,
      courseDeg: 315,
      kn: 8,
      color: "rgb(110, 196, 130)",
      label: "Light 0–10 kn · from 45°",
    },
    {
      at: { latitude: 39.25, longitude: 20.3 },
      fromDeg: 20,
      towardDeg: 200,
      courseDeg: 330,
      kn: 24,
      color: "rgb(217, 119, 6)",
      label: "Strong 20–30 kn · from 20°",
    },
  ]);
  const wraps = map.element.querySelectorAll(".wz-wind-arrow-wrap");
  assert.equal(wraps.length, 2);
  assert.ok(wraps[0].querySelector("path"));
  assert.match(wraps[0].querySelector(".wz-wind-arrow")!.getAttribute("style")!, /rgb\(110, 196, 130\)/);
  assert.match(wraps[1].querySelector(".wz-wind-arrow")!.getAttribute("style")!, /rgb\(217, 119, 6\)/);
  assert.match(wraps[0].querySelector(".wz-wind-arrow")!.getAttribute("transform")!, /rotate\(225/);
  assert.match(wraps[0].getAttribute("transform")!, /translate\(/);
  assert.match(map.element.querySelector(".wz-hint")!.textContent!, /wind arrows/);
  assert.equal(map.element.querySelector(".wz-wind-callout"), null);
  const enter = new map.element.ownerDocument.defaultView!.Event("keydown", { bubbles: true });
  Object.defineProperty(enter, "key", { value: "Enter" });
  wraps[0].dispatchEvent(enter);
  assert.ok(map.element.querySelector(".wz-wind-callout"));
  assert.match(map.element.querySelector(".wz-wind-callout")!.textContent!, /8 kn · gusts —/);
  map.setWaveMarks([{ at: { latitude: 39.1, longitude: 20.4 }, courseDeg: 315, fromDeg: 45,
    towardDeg: 225, meters: 1.5, color: "blue", label: "waves" }]);
  const xy = (selector: string) => map.element.querySelector(selector)!.getAttribute("transform")!
    .slice("translate(".length, -1).split(" ").map(Number);
  const wind = xy('[data-wind-arrow="0"]'), wave = xy('[data-wave-mark="0"]');
  assert.ok(Math.hypot(wind[0] - wave[0], wind[1] - wave[1]) > 32);
  map.setColoring(undefined);
  assert.equal(map.element.querySelectorAll(".wz-wind-arrow-wrap").length, 2);
});

test("Gusts are labelled beside wind arrows without a tap, and a missing gust is a dash", () => {
  const { document } = parseHTML("<html></html>");
  const map = wizardOptionsMap(document, { loadLand: async () => [] });
  document.body.append(map.element);
  map.setTracks([{ id: "a", label: "A", selected: true, positions: [
    { latitude: 38.93, longitude: 20.68 }, { latitude: 39.43, longitude: 20.2 }] }], true);
  const barb = { at: { latitude: 39.1, longitude: 20.4 }, fromDeg: 45, towardDeg: 225, courseDeg: 315,
    kn: 8, color: "green", label: "Light" };
  const labels = () => [...map.element.querySelectorAll(".wz-wind-gust")].map(e => e.textContent);
  map.setWindBarbs([{ ...barb, gustKn: 21.6 }, barb, { ...barb, gustKn: NaN }, { ...barb, gustKn: 0 }]);
  assert.deepEqual(labels(), ["G22", "G—", "G—", "G0"]);
  assert.match(map.element.querySelector(".wz-hint")!.textContent!, /G = gust kn/);
  const enter = new document.defaultView!.Event("keydown", { bubbles: true });
  Object.defineProperty(enter, "key", { value: "Enter" });
  map.element.querySelector(".wz-wind-arrow-wrap")!.dispatchEvent(enter);
  assert.deepEqual(labels(), ["G—", "G—", "G0"]);
  assert.match(map.element.querySelector(".wz-wind-callout")!.textContent!, /gust 21\.6 kn/);
  const again = new document.defaultView!.Event("keydown", { bubbles: true });
  Object.defineProperty(again, "key", { value: "Enter" });
  map.element.querySelector(".wz-wind-arrow-wrap[aria-pressed='true']")!.dispatchEvent(again);
  assert.equal(labels().length, 4);
  // The wave arrow sits beside a north-south leg, so the label goes above or below instead.
  const anchor = (courseDeg: number, fromDeg: number) => {
    map.setWindBarbs([{ ...barb, courseDeg, fromDeg, gustKn: 20 }]);
    return map.element.querySelector(".wz-wind-gust")!.getAttribute("text-anchor");
  };
  assert.equal(anchor(0, 90), "middle");
  assert.notEqual(anchor(90, 0), "middle");
  map.setWindBarbs([barb]);
  assert.deepEqual(labels(), []);
  assert.match(map.element.querySelector(".wz-hint")!.textContent!, /no gust data/);
});

test("Wave height arrows are open chevrons and show metres on activate", () => {
  const { document } = parseHTML("<html></html>");
  const map = wizardOptionsMap(document, { loadLand: async () => [] });
  document.body.append(map.element);
  map.setTracks([{
    id: "opt-0",
    label: "Preferred",
    selected: true,
    positions: [
      { latitude: 38.93, longitude: 20.68 },
      { latitude: 39.43, longitude: 20.2 },
    ],
  }], true);
  map.setWaveMarks([
    {
      at: { latitude: 39.1, longitude: 20.4 },
      courseDeg: 315,
      fromDeg: 90,
      towardDeg: 270,
      meters: 0.8,
      periodS: 5,
      color: "rgb(212, 160, 23)",
      label: "0.5–1 m · from 90° · 5 s",
    },
    {
      at: { latitude: 39.25, longitude: 20.3 },
      courseDeg: 330,
      towardDeg: 330,
      meters: 2.1,
      color: "rgb(91, 44, 111)",
      label: "2+ m",
    },
  ]);
  const wraps = map.element.querySelectorAll(".wz-wave-mark-wrap");
  assert.equal(wraps.length, 2);
  assert.equal(wraps[0].querySelectorAll(".wz-wave-mark path").length, 2, "double open chevron");
  assert.match(wraps[0].querySelector(".wz-wave-mark")!.getAttribute("transform")!, /rotate\(270/);
  assert.match(wraps[0].querySelector(".wz-wave-mark")!.getAttribute("style")!, /rgb\(212, 160, 23\)/);
  assert.equal(map.element.querySelector(".wz-wind-arrow-wrap"), null);
  assert.match(map.element.querySelector(".wz-hint")!.textContent!, /wave arrows/);
  const enter = new map.element.ownerDocument.defaultView!.Event("keydown", { bubbles: true });
  Object.defineProperty(enter, "key", { value: "Enter" });
  wraps[0].dispatchEvent(enter);
  assert.ok(map.element.querySelector(".wz-wave-callout"));
  assert.match(map.element.querySelector(".wz-wave-callout")!.textContent!, /0\.8 m · 5 s/);
});
