import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { systemHealth, type SubsystemHealth } from "@sailboat/data-quality";
import { loadSystemHealth, renderSystemHealth, renderSystemHealthPage, subsystemMeta } from "../src/system-health-view.ts";
import { launcherItems, pageFromHash, SYSTEM_HEALTH_PAGE } from "../src/home.ts";

const { document } = parseHTML("<!doctype html><html><body></body></html>");
(globalThis as { document?: unknown }).document = document;

const NOW = Date.UTC(2026, 11, 14, 10, 0, 0);
const sub = (id: string, state: SubsystemHealth["state"], extra: Partial<SubsystemHealth> = {}): SubsystemHealth => ({
  id, label: id, equipment: id + " gear", fitted: state === "not-fitted" ? "planned" : "present", state, reason: id + " reason", lastUpdateAgeMs: 4000, source: "fake-boat",
  paths: [{ path: "p." + id, value: null, observedAt: null, receivedAt: null, source: null, quality: "missing", reason: "no-reading", ageMs: null, role: "required", pattern: "p." + id }],
  ...extra,
});
const report = systemHealth({
  now: NOW,
  supervisor: { children: { alarm: { state: "running", pid: 5, restarts: 1 }, playback: { state: "running", pid: 6, restarts: 0 } } },
  alarmHealth: { simulated: true, components: { signalk: { status: "up" }, feed: { status: "fresh", ageS: 0.5 }, notifier: { pending: 0 } } },
  dataQuality: { generatedAt: NOW, simulated: true, signalkConnected: true, subsystems: [sub("position", "ok"), sub("wind", "degraded"), sub("steering", "down"), sub("solar", "not-fitted")] },
  recorder: { enabled: true, state: "recording" },
});

test("the page is reachable from Home and by its hash", () => {
  assert.ok(launcherItems([]).some((item) => item.id === SYSTEM_HEALTH_PAGE && item.name === "System health"));
  assert.equal(pageFromHash("#system-health", []), SYSTEM_HEALTH_PAGE);
});

test("top line, simulated label, subsystem and process rows", () => {
  const body = renderSystemHealth(document as unknown as Document, report);
  const top = body.querySelector(".sh-top")!;
  assert.equal(top.getAttribute("data-overall"), "degraded");
  assert.match(top.querySelector(".sh-data")!.textContent!, /^SIMULATED · Simulated data from the playback log/);
  assert.ok(top.querySelector(".sh-simulated"));
  const rows = [...body.querySelectorAll(".sh-subsystem")];
  assert.deepEqual(rows.map((r) => r.getAttribute("data-state")), ["ok", "degraded", "down", "not-fitted"]);
  const wind = body.querySelector('[data-subsystem="wind"]')!;
  assert.equal(wind.querySelector(".sh-reason")!.textContent, "wind reason");
  assert.equal(wind.querySelector(".sh-meta")!.textContent, "Updated 4 s ago · source fake-boat");
  const procs = [...body.querySelectorAll(".sh-process")].map((r) => r.getAttribute("data-process"));
  assert.ok(procs.includes("alarm") && procs.includes("recorder") && procs.includes("playback"));
  assert.match(body.querySelector('[data-process="alarm"] .sh-meta')!.textContent!, /pid 5 · 1 restart/);
});

test("not fitted looks different from down", () => {
  const body = renderSystemHealth(document as unknown as Document, report);
  const down = body.querySelector('[data-subsystem="steering"] .sh-pill')!;
  const notFitted = body.querySelector('[data-subsystem="solar"] .sh-pill')!;
  assert.equal(down.textContent, "Down");
  assert.equal(notFitted.textContent, "Not fitted");
  assert.notEqual(down.className, notFitted.className);
  assert.equal(notFitted.getAttribute("data-state"), "not-fitted");
  assert.equal(subsystemMeta(sub("solar", "not-fitted")), "solar gear", "not fitted shows the gear, not an update age");
});

test("per-path details sit in a collapsed drawer and are read only", () => {
  const body = renderSystemHealth(document as unknown as Document, report);
  const drawer = body.querySelector("details.sh-drawer")!;
  assert.equal(drawer.hasAttribute("open"), false);
  assert.equal(drawer.querySelectorAll(".sh-path").length, 4);
  assert.match(drawer.querySelector(".sh-path")!.textContent!, /p\.position missing · required/);
  assert.equal(body.querySelectorAll("input, select, textarea, form").length, 0);
});

test("loading: a report, an error status, and no answer", async () => {
  const page = renderSystemHealthPage({ autoload: false });
  assert.equal(page.id, "system-health");
  assert.equal(await loadSystemHealth(page, async () => ({ ok: true, status: 200, json: async () => report })), "loaded");
  assert.equal(page.querySelectorAll(".sh-subsystem").length, 4);
  assert.equal(await loadSystemHealth(page, async () => ({ ok: false, status: 502, json: async () => ({}) })), "down");
  assert.match(page.textContent!, /answered 502/);
  assert.equal(await loadSystemHealth(page, async () => { throw new Error("offline"); }), "down");
  assert.match(page.textContent!, /System health is not available/);
});

test("Configure links to the page", async () => {
  const { renderConfig } = await import("../src/config-view.ts");
  const view = renderConfig({ points: [], soundOn: false, night: false, boatName: "HR38", linkText: "", linkClass: "", simulated: true }, { enabled: false, maxCpaNm: null, maxTcpaH: null });
  assert.ok(view.querySelector('button[data-open-page="system-health"]'));
});
