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
