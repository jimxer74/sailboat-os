import type { Page } from "@sailboat/layout";

export const HOME_PAGE = "home";
export const CONFIG_PAGE = "config";
export const LOG_PAGE_ID = "log";

export type LauncherItem = { id: string; name: string; icon: string };

/** Layout pages, then Log. Home and Configure are header actions, not tiles. */
export function launcherItems(pages: readonly Pick<Page, "id" | "name" | "icon">[]): LauncherItem[] {
  return [...pages.map((page) => ({ id: page.id, name: page.name, icon: page.icon })), { id: LOG_PAGE_ID, name: "Log", icon: "log" }];
}

/** `#` and unknown ids land on Home. Known layout pages, Log, and Configure stay. */
export function pageFromHash(hash: string, pageIds: readonly string[]): string {
  const id = decodeURIComponent(hash.replace(/^#/, "").trim());
  if (!id || id === HOME_PAGE) return HOME_PAGE;
  if (id === LOG_PAGE_ID || id === CONFIG_PAGE) return id;
  if (pageIds.includes(id)) return id;
  return HOME_PAGE;
}
