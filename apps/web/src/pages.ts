import type { Layout, Page } from "@sailboat/layout";

/** Every page is listed at every width. A page leaves the nav only when it is deleted. */
export function pagesForDevice(layout: Layout): Page[] {
  return [...layout.pages].sort((a, b) => a.order - b.order);
}
