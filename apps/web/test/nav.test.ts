import assert from "node:assert/strict";
import { test } from "node:test";
import { loadLayout } from "@sailboat/layout";
import { pagesForDevice } from "../src/pages.ts";

const nav = { phone: true, tablet: true, laptop: true, tv: true };
const hiddenOnTv = { phone: true, tablet: true, laptop: true, tv: false };

test("a tv-sized window still lists Alarms from a saved layout that hid it on TV", () => {
  const saved = loadLayout({
    layoutSchemaVersion: 1,
    pages: [
      {
        id: "now",
        name: "Now",
        icon: "boat",
        order: 0,
        nav,
        template: "single",
        slots: { main: [] },
      },
      {
        id: "alarms",
        name: "Alarms",
        icon: "alarm",
        order: 2,
        nav: hiddenOnTv,
        template: "stack",
        slots: {
          list: [
            { id: "active", type: "activeAlarms", title: "Active" },
            { id: "history", type: "alarmHistory", title: "Recent" },
          ],
        },
      },
    ],
  });
  assert.equal(saved.fallback, false);
  assert.equal(saved.layout.pages.find((page) => page.id === "alarms")?.nav.tv, false);
  for (const device of ["phone", "tablet", "laptop", "tv"] as const) {
    assert.ok(pagesForDevice(saved.layout, device).some((page) => page.id === "alarms"));
  }
});

test("deleting the alarms page removes it from every device", () => {
  const saved = loadLayout({
    layoutSchemaVersion: 2,
    pages: [
      {
        id: "now",
        name: "Now",
        icon: "boat",
        order: 0,
        nav,
        template: "single",
        slots: { main: [] },
      },
    ],
  });
  assert.equal(saved.fallback, false);
  assert.equal(pagesForDevice(saved.layout, "tv").some((page) => page.id === "alarms"), false);
  assert.equal(pagesForDevice(saved.layout, "phone").some((page) => page.id === "alarms"), false);
});
