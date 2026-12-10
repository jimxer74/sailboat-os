import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { playbackFixes } from "../src/scenario.ts";

type Ring = [number, number][];
type LandFile = {
  coverage: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  features: { geometry: { type: "Polygon"; coordinates: Ring[] } }[];
};

const coast = JSON.parse(
  readFileSync(new URL("./preveza-land.json", import.meta.url), "utf8"),
) as LandFile;

function insideRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]?.[0] ?? 0;
    const yi = ring[i]?.[1] ?? 0;
    const xj = ring[j]?.[0] ?? 0;
    const yj = ring[j]?.[1] ?? 0;
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function onLand(lon: number, lat: number): boolean {
  for (const feature of coast.features) {
    const rings = feature.geometry.coordinates;
    const outer = rings[0];
    if (!outer || !insideRing(lon, lat, outer)) continue;
    const inHole = rings.slice(1).some((ring) => insideRing(lon, lat, ring));
    if (!inHole) return true;
  }
  return false;
}

test("every fake-boat and AIS position in the playback stays in the water off Preveza", () => {
  const fixes = playbackFixes();
  assert.ok(fixes.length > 100);
  const ashore = fixes.filter((fix) => {
    const { coverage } = coast;
    const covered =
      fix.latitude >= coverage.minLat &&
      fix.latitude <= coverage.maxLat &&
      fix.longitude >= coverage.minLon &&
      fix.longitude <= coverage.maxLon;
    return !covered || onLand(fix.longitude, fix.latitude);
  });
  assert.deepEqual(
    ashore.map((fix) => `${fix.label} ${fix.latitude} ${fix.longitude}`),
    [],
  );
});
