import type { DeviceClass, Layout, Page } from "@sailboat/layout";

/**
 * Every page in the layout is listed, on every device class.
 * The file still stores per-device `nav` flags for a later editor, but those
 * flags do not hide pages. A window at least 1600px wide is classed as TV,
 * and the built-in Alarms page was saved with `nav.tv: false`, so honoring
 * that flag removed Alarms on a normal PC and whenever Manage previewed TV.
 * The page was still in the file. It leaves the nav only when it is deleted.
 */
export function pagesForDevice(layout: Layout, _device: DeviceClass): Page[] {
  return [...layout.pages].sort((a, b) => a.order - b.order);
}
