/** Manage is only for a layout page, and only while editing is on. */
export function manageVisible(editing: boolean, pageId: string): boolean {
  if (!editing) return false;
  return pageId !== "home" && pageId !== "config" && pageId !== "log";
}

/** Hide clears the bar so a later page cannot keep the old controls. */
export function applyManageVisibility(bar: HTMLElement, visible: boolean): void {
  if (!visible) bar.replaceChildren();
  bar.hidden = !visible;
}
