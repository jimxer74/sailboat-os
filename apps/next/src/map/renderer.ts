/** The one MapLibre set-up, for the offline map page and for the map in Plan. North up and flat. */
import { Map, ScaleControl, setWorkerUrl, type MapOptions } from "maplibre-gl";
import worker from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

export function createMap(options: MapOptions, unit: "metric" | "nautical"): Map {
  setWorkerUrl(worker);
  const map = new Map({
    attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0, fadeDuration: 0, renderWorldCopies: false, ...options,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new ScaleControl({ unit, maxWidth: unit === "metric" ? 100 : 80 }), "bottom-left");
  return map;
}
