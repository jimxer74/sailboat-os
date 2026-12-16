import { VOYAGE_PAGE, VOYAGE_WIZARD_ML_PAGE, VOYAGE_WIZARD_PAGE, WATCHKEEPER_PAGE } from "./home";

/** The Manage icon is only for a page whose layout can be edited. */
export function manageButtonVisible(pageId: string): boolean {
  return pageId !== "home" && pageId !== "config" && pageId !== "log" && pageId !== VOYAGE_PAGE && pageId !== VOYAGE_WIZARD_PAGE && pageId !== VOYAGE_WIZARD_ML_PAGE && pageId !== WATCHKEEPER_PAGE;
}

/** Manage is only for a layout page, and only while editing is on. */
export function manageVisible(editing: boolean, pageId: string): boolean {
  if (!editing) return false;
  return manageButtonVisible(pageId);
}

/** Hide clears the bar so a later page cannot keep the old controls. */
export function applyManageVisibility(bar: HTMLElement, visible: boolean): void {
  if (!visible) bar.replaceChildren();
  bar.hidden = !visible;
}
