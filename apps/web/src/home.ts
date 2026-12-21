import type { Page } from "@sailboat/layout";

export const HOME_PAGE = "home";
export const CONFIG_PAGE = "config";
export const LOG_PAGE_ID = "log";
export const VOYAGE_PAGE = "voyage/demo";
export const VOYAGE_WIZARD_PAGE = "voyage/new";
/** Supported planner. The SVG wizard and old demo retain their original URLs. */
export const VOYAGE_WIZARD_ML_PAGE = "voyage/maplibre";
export const WATCHKEEPER_PAGE = "watchkeeper";
export const SYSTEM_HEALTH_PAGE = "system-health";


export type LauncherItem = { id: string; name: string; icon: string };

/** Layout pages first, followed by built-in tools. */
export function launcherItems(pages: readonly Pick<Page, "id" | "name" | "icon">[]): LauncherItem[] {
  return [
    ...pages.map(({ id, name, icon }) => ({ id, name, icon })),
    { id: LOG_PAGE_ID, name: "Log", icon: "log" },
    { id: VOYAGE_PAGE, name: "Voyage demo (deprecated)", icon: "voyage" },
    { id: WATCHKEEPER_PAGE, name: "Watchkeeper", icon: "watch" },
    { id: SYSTEM_HEALTH_PAGE, name: "System health", icon: "health" },
  ];
}

/** Empty and unknown ids land on Home. */
export function pageFromHash(hash: string, pageIds: readonly string[]): string {
  const id = decodeURIComponent(hash.replace(/^#/, "").trim());
  if (!id || id === HOME_PAGE) return HOME_PAGE;
  if (id === LOG_PAGE_ID || id === CONFIG_PAGE || id === VOYAGE_PAGE || id === VOYAGE_WIZARD_PAGE || id === VOYAGE_WIZARD_ML_PAGE || id === WATCHKEEPER_PAGE || id === SYSTEM_HEALTH_PAGE) return id;
  if (pageIds.includes(id)) return id;
  return HOME_PAGE;
}
