/**
 * Chart pack discovery helpers and coverage math (no MapLibre imports).
 * Used by sail-map-host attach + planner / map coverage UX.
 */

/** Installed pack shape from `/charts` (manifest + directory id). */
export type ChartPackInfo = {
  id: string;
  name: string;
  /** [west, south, east, north] degrees. */
  bbox: number[];
  maxzoom: number;
  layers: string[];
  attribution: string;
  licence?: string;
  built?: string;
  files: Record<string, string>;
};

/** Shore/catalog entry for packs not yet on the boat (download UX). */
export type ChartPackCatalogEntry = {
  id: string;
  name: string;
  bbox: [number, number, number, number];
  approxMb: number;
  licence: string;
  attribution: string;
  /** Absolute or same-origin URL to a zip/artifact. Empty until published. */
  downloadUrl?: string;
  /** SHA-256 of the zip artifact (64 hex). Required when downloadUrl is set. */
  sha256?: string;
  notes?: string;
};

export type ChartPackCatalog = {
  version: 1;
  updated: string;
  packs: ChartPackCatalogEntry[];
};

/** [west, south, east, north] */
export type LonLatBbox = [number, number, number, number];

export function isUsablePack(pack: ChartPackInfo): boolean {
  return !!(pack.files.base || pack.files.contours || pack.files.seamarks);
}

export function usablePacks(packs: ChartPackInfo[]): ChartPackInfo[] {
  return packs.filter(isUsablePack);
}

/** Sanitize pack id for MapLibre source/layer ids. */
export function packIdToken(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "pack";
}

export function packSourceIds(packId: string) {
  const t = packIdToken(packId);
  return {
    base: `chart-${t}-base`,
    contours: `chart-${t}-contours`,
    seamarks: `chart-${t}-seamarks`,
  };
}

export function packLayerIds(packId: string) {
  const t = packIdToken(packId);
  return {
    land: `chart-${t}-land`,
    roads: `chart-${t}-roads`,
    contours: `chart-${t}-contours`,
    contourLabels: `chart-${t}-contour-labels`,
    seamarks: `chart-${t}-seamarks`,
  };
}

export function normalizeBbox(bbox: number[] | undefined): LonLatBbox | undefined {
  if (!bbox || bbox.length !== 4) return undefined;
  const [w, s, e, n] = bbox;
  if (![w, s, e, n].every(v => typeof v === "number" && Number.isFinite(v))) return undefined;
  if (!(w < e && s < n)) return undefined;
  return [w, s, e, n];
}

/** Inclusive AABB intersection on lon/lat (no dateline wrap yet). */
export function bboxIntersects(a: LonLatBbox, b: LonLatBbox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function pointInBbox(lon: number, lat: number, bbox: LonLatBbox): boolean {
  return lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

export function packsIntersectingBbox(packs: ChartPackInfo[], view: LonLatBbox): ChartPackInfo[] {
  return packs.filter(p => {
    const b = normalizeBbox(p.bbox);
    return b ? bboxIntersects(b, view) : false;
  });
}

export function packsCoveringPoint(packs: ChartPackInfo[], lon: number, lat: number): ChartPackInfo[] {
  return packs.filter(p => {
    const b = normalizeBbox(p.bbox);
    return b ? pointInBbox(lon, lat, b) : false;
  });
}

export type ChartCoverage = {
  /** Installed usable packs that intersect the view. */
  covering: ChartPackInfo[];
  /** True when at least one usable pack intersects. */
  covered: boolean;
  /** Short status for map chrome. */
  note: string;
};

export function coverageForBbox(packs: ChartPackInfo[], view: LonLatBbox): ChartCoverage {
  const usable = usablePacks(packs);
  const covering = packsIntersectingBbox(usable, view);
  if (!usable.length) {
    return { covering: [], covered: false, note: "No chart pack installed" };
  }
  if (!covering.length) {
    return {
      covering: [],
      covered: false,
      note: "Outside installed chart coverage · " + usable.map(p => p.name).join(" · "),
    };
  }
  return {
    covering,
    covered: true,
    note: covering.map(p => p.attribution || p.name).join(" · "),
  };
}

/** Catalog entries that could cover the view but are not installed. */
export function missingCatalogForBbox(
  catalog: ChartPackCatalogEntry[],
  installed: ChartPackInfo[],
  view: LonLatBbox,
): ChartPackCatalogEntry[] {
  const installedIds = new Set(installed.map(p => p.id));
  return catalog.filter(entry => {
    if (installedIds.has(entry.id)) return false;
    return bboxIntersects(entry.bbox, view);
  });
}

export type ChartFetchStatus<T> = {
  online: boolean;
  data: T;
};

/** Fetch shore catalog from `/charts/catalog` (empty packs on failure). */
export async function fetchChartCatalog(
  fetchImpl: typeof fetch = fetch,
): Promise<ChartPackCatalog> {
  return (await fetchChartCatalogStatus(fetchImpl)).data;
}

/** Catalog fetch with online/offline signal for the Charts panel. */
export async function fetchChartCatalogStatus(
  fetchImpl: typeof fetch = fetch,
): Promise<ChartFetchStatus<ChartPackCatalog>> {
  const empty: ChartPackCatalog = { version: 1, updated: "", packs: [] };
  try {
    const response = await fetchImpl("/charts/catalog");
    if (!response.ok) return { online: false, data: empty };
    const json = (await response.json()) as ChartPackCatalog;
    if (!json || json.version !== 1 || !Array.isArray(json.packs)) {
      return { online: false, data: empty };
    }
    return { online: true, data: json };
  } catch {
    return { online: false, data: empty };
  }
}

/** Coverage chrome when catalog can name a missing pack for this view. */
export function coverageNoteWithCatalog(
  installed: ChartPackInfo[],
  catalog: ChartPackCatalogEntry[],
  view: LonLatBbox,
): string {
  const coverage = coverageForBbox(installed, view);
  if (coverage.covered) return coverage.note;
  const missing = missingCatalogForBbox(catalog, installed, view);
  if (!missing.length) return coverage.note;
  const tip = missing
    .map(p => p.name + (p.approxMb ? ` (~${p.approxMb} MB)` : ""))
    .join(" · ");
  return coverage.note + " · Available: " + tip;
}
