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
  const alarms = saved.layout.pages.find((page) => page.id === "alarms");
  assert.ok(alarms);
  assert.equal("nav" in (alarms ?? {}), false);
  assert.ok(pagesForDevice(saved.layout).some((page) => page.id === "alarms"));
  assert.deepEqual(
    pagesForDevice(saved.layout).map((page) => page.id),
    ["now", "alarms"],
  );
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
  assert.equal(pagesForDevice(saved.layout).some((page) => page.id === "alarms"), false);
});
