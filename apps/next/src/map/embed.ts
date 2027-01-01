/** Loads the map in Plan when it is first looked at. Null when this browser cannot show it. */
export type Place = readonly [longitude: number, latitude: number];
export type Bounds = readonly [west: number, south: number, east: number, north: number];
export type Mark = { id: string; element: HTMLElement; place: Place };
/** The directions of one colour, or the outline of the one that was tapped. */
export type FanPart = { level: string; chosen: boolean; ring: readonly Place[] };
export type TrackPart = { mode: "sail" | "assisted" | "steadied" | "motor" | null; places: readonly Place[] };
/** Whether the checked coastline is in view, what is drawn in the middle, and whether zooming has come to an end. */
export type InView = { coast: boolean; middle: "coast" | "outline" | "unknown"; nearest: boolean; farthest: boolean; /** The areas, by their place in the list, that are in sight and near enough for their coastline. */ sight: readonly number[] };
/** The detailed coastline of one area. */
export type Coast = { area: Bounds; rings: readonly (readonly Place[])[] };
/** `tapped` is a tap on the map itself, and `moved` is told as soon as the map begins to move. */
export type Hooks = { tapped: (place: Place) => void; moved: () => void; viewed: (view: InView) => void; failed: () => void };
export type PlanMap = {
  /** All that are known by now. */
  setCoasts: (coasts: readonly Coast[]) => void;
  set: (marks: Mark[]) => void;
  /** The ways that are shown, and those that step back behind them. */
  setRoutes: (routes: readonly (readonly Place[])[], others: readonly (readonly Place[])[]) => void;
  /** One way in the colours of how she goes. Null is not known. */
  setTrack: (parts: readonly TrackPart[]) => void;
  setFan: (parts: readonly FanPart[]) => void;
  /** The place under a point of the picture, from its top left. */
  placeAt: (x: number, y: number) => Place;
  /** Moves the map up or down, as far as is needed to see the place above so many pixels at the bottom. */
  reveal: (place: Place, covered: number) => void;
  fit: (places: readonly Place[]) => void;
  zoom: (by: number) => void;
  camera: () => { centre: [number, number]; zoom: number };
  /** Back to where it was. */
  look: (camera: { centre: Place; zoom: number }) => void;
};

/** It opens at the first of the areas. */
export async function openPlanMap(host: HTMLElement, areas: readonly Bounds[], hooks: Hooks): Promise<PlanMap | null> {
  try {
    const { mountPlanMap } = await import("./plan-map.js");
    return mountPlanMap(host, areas, hooks);
  } catch {
    host.replaceChildren();
    return null;
  }
}
