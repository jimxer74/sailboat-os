/**
 * Pure GeoJSON helpers for sail maps (no MapLibre runtime — safe for Node tests).
 */
import type { Feature, FeatureCollection } from "geojson";

export function emptyFeatureCollection(): FeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

/** Lon/lat rings from voyage `coastline()` → MultiPolygon-friendly GeoJSON. */
export function coastRingsToGeoJSON(rings: [number, number][][]): FeatureCollection {
  const features: Feature[] = [];
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const coords = ring.map(([lon, lat]) => [lon, lat] as [number, number]);
    const first = coords[0];
    const last = coords[coords.length - 1];
    if (first && last && (first[0] !== last[0] || first[1] !== last[1])) coords.push([...first]);
    features.push({
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [coords] },
    });
  }
  return { type: "FeatureCollection", features };
}
