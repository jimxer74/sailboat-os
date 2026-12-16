import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bboxIntersects,
  coverageForBbox,
  coverageNoteWithCatalog,
  missingCatalogForBbox,
  normalizeBbox,
  packIdToken,
  packLayerIds,
  packSourceIds,
  packsCoveringPoint,
  packsIntersectingBbox,
  usablePacks,
  type ChartPackCatalogEntry,
  type ChartPackInfo,
} from "../src/sail-map-packs.ts";

function pack(partial: Partial<ChartPackInfo> & Pick<ChartPackInfo, "id" | "name" | "bbox">): ChartPackInfo {
  return {
    maxzoom: 12,
    layers: ["earth"],
    attribution: partial.attribution ?? partial.name,
    files: partial.files ?? { base: "base.pmtiles" },
    ...partial,
  };
}

const ionian = pack({
  id: "ionian",
  name: "Ionian",
  bbox: [19.2, 37.8, 21.6, 40.2],
  attribution: "© Ionian pack",
});
const sicily = pack({
  id: "sicily",
  name: "Sicily",
  bbox: [12.0, 36.4, 16.0, 38.8],
});
const emptyFiles = pack({
  id: "broken",
  name: "Broken",
  bbox: [0, 0, 1, 1],
  files: {},
});

test("normalizeBbox rejects inverted or short arrays", () => {
  assert.equal(normalizeBbox([1, 2, 3]), undefined);
  assert.equal(normalizeBbox([2, 1, 1, 2]), undefined);
  assert.deepEqual(normalizeBbox([19, 38, 21, 40]), [19, 38, 21, 40]);
});

test("bboxIntersects handles overlap and separation", () => {
  assert.equal(bboxIntersects([0, 0, 2, 2], [1, 1, 3, 3]), true);
  assert.equal(bboxIntersects([0, 0, 1, 1], [2, 2, 3, 3]), false);
  assert.equal(bboxIntersects(ionian.bbox as [number, number, number, number], [20, 38.5, 20.5, 39]), true);
});

test("pack id tokens sanitize for MapLibre ids", () => {
  assert.equal(packIdToken("ionian"), "ionian");
  assert.equal(packIdToken("west aegean!"), "west_aegean");
  assert.deepEqual(packSourceIds("ionian").base, "chart-ionian-base");
  assert.deepEqual(packLayerIds("sicily").contourLabels, "chart-sicily-contour-labels");
});

test("usablePacks drops packs without tile files", () => {
  assert.deepEqual(usablePacks([ionian, emptyFiles, sicily]).map(p => p.id), ["ionian", "sicily"]);
});

test("packsIntersectingBbox and packsCoveringPoint select by region", () => {
  const packs = [ionian, sicily];
  assert.deepEqual(packsIntersectingBbox(packs, [20, 38.5, 20.5, 39]).map(p => p.id), ["ionian"]);
  assert.deepEqual(packsIntersectingBbox(packs, [14, 37, 15, 38]).map(p => p.id), ["sicily"]);
  assert.deepEqual(packsCoveringPoint(packs, 20.2, 39.0).map(p => p.id), ["ionian"]);
  assert.deepEqual(packsCoveringPoint(packs, 14.5, 37.5).map(p => p.id), ["sicily"]);
});

test("coverageForBbox notes installed vs outside", () => {
  const inside = coverageForBbox([ionian, sicily], [20, 38.5, 20.5, 39]);
  assert.equal(inside.covered, true);
  assert.match(inside.note, /Ionian/);
  assert.equal(inside.covering.length, 1);

  const outside = coverageForBbox([ionian], [10, 30, 11, 31]);
  assert.equal(outside.covered, false);
  assert.match(outside.note, /Outside installed chart coverage/);

  const none = coverageForBbox([], [20, 38, 21, 39]);
  assert.equal(none.note, "No chart pack installed");
});

test("missingCatalogForBbox lists catalog packs not on the boat", () => {
  const catalog: ChartPackCatalogEntry[] = [
    {
      id: "sicily",
      name: "Sicily",
      bbox: [12, 36.4, 16, 38.8],
      approxMb: 220,
      licence: "open",
      attribution: "©",
    },
    {
      id: "ionian",
      name: "Ionian",
      bbox: [19.2, 37.8, 21.6, 40.2],
      approxMb: 180,
      licence: "open",
      attribution: "©",
    },
  ];
  const missing = missingCatalogForBbox(catalog, [ionian], [14, 37, 15, 38]);
  assert.deepEqual(missing.map(p => p.id), ["sicily"]);

  const note = coverageNoteWithCatalog([ionian], catalog, [14, 37, 15, 38]);
  assert.match(note, /Outside installed chart coverage/);
  assert.match(note, /Sicily/);
  assert.match(note, /220 MB/);
});
