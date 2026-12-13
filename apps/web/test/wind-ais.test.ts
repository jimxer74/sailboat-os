import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { DEFAULT_AIS_LIMITS, type AisContact } from "../src/ais.ts";
import { renderConfig, type ConfigModel } from "../src/config-view.ts";
import { paintWind, windInstrumentHtml, type WindModel } from "../src/wind.ts";
import {
  aisInfoRows,
  AIS_ALARMED_COLOR,
  AIS_IDLE_COLOR,
  AIS_WARNING_COLOR,
  aisTargetLevel,
  alarmedAisTargets,
  aisTargetIdFromClick,
  aisTriangleMarkup,
  aisTriangleSize,
  buildWindAis,
  DEFAULT_WIND_AIS,
  filterWindAis,
  loadWindAis,
  parseOptionalLimit,
  readWindAis,
  relativeDegrees,
  resolveSelection,
  saveWindAis,
  windAisFromInput,
  type WindAisCandidate,
  type WindAisMarker,
} from "../src/wind-ais.ts";
import { LOG_EPOCH_MS, renderLog, sampleAt } from "../../../services/fake-boat/src/scenario.ts";

function candidate(id: string, cpaNm: number | null, tcpaS: number | null, sogMps: number | null = 2): WindAisCandidate {
  return {
    id,
    label: id,
    mmsi: id,
    cpaNm,
    tcpaS,
    rangeM: cpaNm == null ? null : cpaNm * 1852,
    bearingRad: 0,
    sogMps,
    cogRad: 0,
  };
}

test("CPA and TCPA limits are strict, and blank limits keep the five smallest CPAs", () => {
  const targets = [
    candidate("a", 0.4, 1000),
    candidate("b", 0.99, 7000),
    candidate("c", 1, 100),
    candidate("d", 0.2, -5),
    candidate("e", 0.5, null),
    candidate("f", 2, 100),
    candidate("g", null, 10),
  ];
  const both = filterWindAis(targets, { maxCpaNm: 1, maxTcpaH: 2 }).map((item) => item.id);
  assert.deepEqual(both, ["a", "b"]);
  const cpaOnly = filterWindAis(targets, { maxCpaNm: 1, maxTcpaH: null }).map((item) => item.id);
  assert.deepEqual(cpaOnly, ["d", "a", "e", "b"]);
  const tcpaOnly = filterWindAis(targets, { maxCpaNm: null, maxTcpaH: 2 }).map((item) => item.id);
  assert.deepEqual(tcpaOnly, ["a", "b", "c", "f"]);
  const ranked = [0.9, 0.2, 0.4, 0.1, 0.7, 0.3].map((cpa, index) => candidate(String(index), cpa, -1));
  const fallback = filterWindAis(ranked, { maxCpaNm: null, maxTcpaH: null });
  assert.deepEqual(fallback.map((item) => item.cpaNm), [0.1, 0.2, 0.3, 0.4, 0.7]);
  assert.equal(fallback.some((item) => item.cpaNm === 0.9), false);
  assert.equal(parseOptionalLimit(""), null);
  assert.equal(parseOptionalLimit("  "), null);
  assert.equal(parseOptionalLimit("1"), 1);
  assert.equal(parseOptionalLimit("-1"), null);
});

test("triangle size follows SOG, clamped", () => {
  const slow = aisTriangleSize(0);
  const fast = aisTriangleSize((20 * 1852) / 3600);
  const faster = aisTriangleSize((40 * 1852) / 3600);
  assert.equal(slow, 7);
  assert.equal(aisTriangleSize(null), 7);
  assert.equal(fast, 16);
  assert.equal(faster, 16);
  assert.ok(aisTriangleSize((10 * 1852) / 3600) > slow);
  assert.ok(aisTriangleSize((10 * 1852) / 3600) < fast);
});

test("relative bearing and course are measured from the boat heading", () => {
  const east = Math.PI / 2;
  assert.equal(relativeDegrees(east, 0), 90);
  assert.equal(relativeDegrees(east, east), 0);
  assert.equal(relativeDegrees(0, east), -90);
  assert.equal(relativeDegrees(null, 0), null);
  const marker = markerOf({
    relBearingDeg: 90,
    relCogDeg: 15,
    size: 10,
    color: "rgb(226, 59, 59)",
  });
  const markup = aisTriangleMarkup(marker);
  const moved = markup.match(/translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+)\)/);
  assert.ok(moved);
  assert.ok(Number(moved[1]) > 120);
  assert.ok(Math.abs(Number(moved[2]) - 120) < 1);
  assert.equal(Number(moved[3]), 90);
  const aimed = aisTriangleMarkup(markerOf({ relBearingDeg: -40, relCogDeg: 80 }));
  const turned = aimed.match(/rotate\(([-\d.]+)\)/);
  assert.ok(turned);
  assert.equal(Number(turned[1]), -40);
  assert.match(markup, /fill="transparent"/);
  assert.match(markup, /r="14"/);
  assert.equal(aisTriangleMarkup({ ...marker, relBearingDeg: null }), "");
});

test("the closest displayed target is selected until a tap or it leaves the set", () => {
  const own = { latitude: 38.933, longitude: 20.74, cogRad: 0, sogMps: 0.2, fixAt: 1_000 };
  const contacts = [
    contact("near", "Near", 0.2, 0, 3),
    contact("far", "Far", 0.8, Math.PI / 2, 8),
  ];
  const base = {
    contacts,
    own,
    limits: DEFAULT_AIS_LIMITS,
    now: 1_000,
    headingRad: 0,
    settings: { enabled: true, maxCpaNm: null, maxTcpaH: null },
  };
  const first = buildWindAis({ ...base, selectedId: null });
  assert.equal(first.focus?.id, "near");
  assert.deepEqual(aisInfoRows(first.focus).map(([label]) => label), ["Name", "MMSI", "CPA", "TCPA", "Range", "Bearing", "SOG", "COG"]);
  assert.equal(aisInfoRows(first.focus).find(([label]) => label === "MMSI")?.[1], "111");
  const picked = buildWindAis({ ...base, selectedId: "far" });
  assert.equal(picked.focus?.label, "Far");
  const gone = buildWindAis({ ...base, contacts: contacts.slice(0, 1), selectedId: "far" });
  assert.equal(gone.focus?.id, "near");
  assert.equal(buildWindAis({ ...base, settings: { ...base.settings, enabled: false }, selectedId: "near" }).markers.length, 0);
  assert.equal(resolveSelection(["far", "near"], [0.8, 0.2], "missing"), "near");
});

test("a click on the svg triangle, not an html element, switches the info box", () => {
  const { document, Event, Element, SVGElement, HTMLElement } = parseHTML(`<!doctype html><body><div id="root">${windInstrumentHtml()}</div></body>`);
  const previous = globalThis.Element;
  globalThis.Element = Element;
  const close = markerOf({ id: "near", label: "Near", mmsi: "111", cpaNm: 0.2, relBearingDeg: 20, relCogDeg: 40, size: 12, color: "rgb(226, 59, 59)" });
  const far = markerOf({ id: "far", label: "Far", mmsi: "222", cpaNm: 0.9, relBearingDeg: -40, relCogDeg: -10, size: 8, color: "rgb(122, 144, 163)" });
  try {
    paintWind(windModel([far, close]), document);
    assert.equal(document.getElementById("wind-ais-name")?.textContent, "Near");
    assert.equal(document.getElementById("wind-ais")?.hasAttribute("hidden"), false);
    const polygon = document.querySelector('[data-ais-target="far"] polygon');
    assert.ok(polygon instanceof SVGElement);
    assert.equal(polygon instanceof HTMLElement, false);
    polygon.dispatchEvent(new Event("click", { bubbles: true }));
    assert.equal(aisTargetIdFromClick(polygon), "far");
    assert.equal(document.getElementById("wind-ais-name")?.textContent, "Far");
    assert.match(document.querySelector('[data-ais-target="far"]')?.getAttribute("class") ?? "", /selected/);
    assert.match(document.getElementById("wind-ais-mmsi")?.textContent ?? "", /222/);
    assert.match(document.getElementById("wind-ais-facts")?.textContent ?? "", /CPA/);
    const circle = document.querySelector('[data-ais-target="near"] circle');
    assert.ok(circle);
    circle.dispatchEvent(new Event("click", { bubbles: true }));
    assert.equal(document.getElementById("wind-ais-name")?.textContent, "Near");
    paintWind(windModel([close]), document);
    assert.equal(document.getElementById("wind-ais-name")?.textContent, "Near");
  } finally {
    globalThis.Element = previous;
  }
});

test("AIS on the wind dial is stored on the device and can be turned off", () => {
  const memory = new Map<string, string>();
  const write = (key: string, value: string) => {
    memory.set(key, value);
  };
  const read = (key: string) => memory.get(key) ?? null;
  assert.equal(readWindAis(null).enabled, true);
  assert.equal(readWindAis(null).maxCpaNm, 1);
  assert.equal(readWindAis(null).maxTcpaH, 2);
  const turnedOff = windAisFromInput(DEFAULT_WIND_AIS, "wind-ais-enabled", "", false);
  assert.ok(turnedOff);
  saveWindAis(turnedOff, write);
  assert.equal(memory.has("sailboat-wind-ais"), true);
  assert.equal(loadWindAis(read).enabled, false);
  const cleared = windAisFromInput(loadWindAis(read), "wind-ais-cpa", "", false);
  assert.equal(cleared?.maxCpaNm, null);
  const hours = windAisFromInput(DEFAULT_WIND_AIS, "wind-ais-tcpa", "2", false);
  assert.equal(hours?.maxTcpaH, 2);
  assert.equal(windAisFromInput(DEFAULT_WIND_AIS, "other", "", false), null);

  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const previous = globalThis.document;
  globalThis.document = document;
  try {
    const view = renderConfig(configModel(), { enabled: true, maxCpaNm: 1, maxTcpaH: null });
    const toggle = view.querySelector<HTMLInputElement>("#wind-ais-enabled");
    assert.equal(toggle?.checked, true);
    assert.equal(view.querySelector<HTMLInputElement>("#wind-ais-cpa")?.value, "1");
    assert.equal(view.querySelector<HTMLInputElement>("#wind-ais-tcpa")?.value, "");
    assert.match(view.textContent ?? "", /1–5 targets with the smallest CPA/);
    const off = renderConfig(configModel(), { enabled: false, maxCpaNm: null, maxTcpaH: null });
    assert.equal(off.querySelector<HTMLInputElement>("#wind-ais-enabled")?.checked, false);
  } finally {
    globalThis.document = previous;
  }
});

test("home playback publishes several AIS targets the wind dial can show and tap", () => {
  const log = renderLog();
  const stamp = LOG_EPOCH_MS;
  const contacts = playbackContacts(log, stamp);
  assert.ok(contacts.length >= 5);
  for (const item of contacts) {
    assert.equal(typeof item.latitude, "number");
    assert.equal(typeof item.longitude, "number");
    assert.equal(typeof item.cogRad, "number");
    assert.equal(typeof item.sogMps, "number");
    assert.match(log, new RegExp(item.mmsi ?? "missing"));
  }
  assert.match(log, /navigation\.courseOverGroundTrue/);
  assert.match(log, /navigation\.speedOverGround/);
  const sample = sampleAt(0);
  const shown = buildWindAis({
    contacts,
    own: {
      latitude: sample.latitude,
      longitude: sample.longitude,
      cogRad: sample.cogRad,
      sogMps: sample.sogMps,
      fixAt: stamp,
    },
    limits: DEFAULT_AIS_LIMITS,
    now: stamp,
    headingRad: sample.headingRad,
    settings: DEFAULT_WIND_AIS,
    selectedId: null,
  });
  assert.ok(shown.markers.length >= 2);
  const sizes = shown.markers.map((marker) => marker.size);
  for (const marker of shown.markers) {
    assert.ok(marker.cpaNm < 1);
    assert.ok(marker.tcpaS != null && marker.tcpaS >= 0 && marker.tcpaS < 2 * 3600);
    assert.equal(typeof marker.sogMps, "number");
    assert.equal(typeof marker.cogRad, "number");
    assert.equal(typeof marker.relBearingDeg, "number");
    assert.equal(typeof marker.relCogDeg, "number");
    assert.match(aisTriangleMarkup(marker), /data-ais-target=/);
  }
  assert.ok(Math.max(...sizes) > Math.min(...sizes));
  assert.equal(shown.focus?.id, shown.markers.reduce((best, marker) => (marker.cpaNm < best.cpaNm ? marker : best)).id);
});


function markerOf(overrides: Partial<WindAisMarker> & { relBearingDeg?: number | null }): WindAisMarker {
  return {
    id: "near",
    label: "Near",
    mmsi: "111",
    cpaNm: 0.2,
    tcpaS: 600,
    rangeM: 400,
    bearingRad: 0.4,
    sogMps: 3,
    cogRad: 1,
    relBearingDeg: 20,
    relCogDeg: 40,
    color: "rgb(226, 59, 59)",
    size: 10,
    selected: false,
    ...overrides,
  };
}

function contact(id: string, name: string, northNm: number, cogRad: number, sogKn: number): AisContact {
  return {
    id,
    name,
    mmsi: id === "near" ? "111" : "222",
    latitude: 38.933 + northNm / 60,
    longitude: 20.74,
    cogRad,
    sogMps: (sogKn * 1852) / 3600,
    updatedAt: 1_000,
  };
}

function windModel(ais: WindAisMarker[]): WindModel {
  return {
    now: 1_000,
    staleAfterMs: 15_000,
    speedUnit: "kn",
    depthUnit: "m",
    depthReference: "belowTransducer",
    awa: null,
    alarming: false,
    readings: {},
    ais,
  };
}

function configModel(): ConfigModel {
  return {
    points: [],
    soundOn: false,
    night: false,
    boatName: "Boat",
    linkText: "Live",
    linkClass: "ok",
    simulated: true,
  };
}

function playbackContacts(log: string, stamp: number): AisContact[] {
  const contacts: AisContact[] = [];
  const prefix = `${stamp};I;`;
  for (const line of log.split("\n")) {
    if (!line.startsWith(prefix)) continue;
    const delta = JSON.parse(line.slice(prefix.length)) as {
      context?: string;
      updates?: Array<{ values?: Array<{ path: string; value: unknown }> }>;
    };
    const context = delta.context ?? "";
    if (!context.includes("mmsi:")) continue;
    const values = delta.updates?.[0]?.values ?? [];
    const value = (path: string) => values.find((item) => item.path === path)?.value;
    const position = value("navigation.position") as { latitude?: number; longitude?: number } | undefined;
    const name = value("name");
    contacts.push({
      id: context,
      name: typeof name === "string" ? name : undefined,
      mmsi: context.slice(context.lastIndexOf(":") + 1),
      latitude: position?.latitude,
      longitude: position?.longitude,
      cogRad: typeof value("navigation.courseOverGroundTrue") === "number" ? (value("navigation.courseOverGroundTrue") as number) : undefined,
      sogMps: typeof value("navigation.speedOverGround") === "number" ? (value("navigation.speedOverGround") as number) : undefined,
      updatedAt: stamp,
    });
  }
  return contacts;
}

const ALARM = (targetId: string, mmsi: string | null = null) => ({
  id: "ais-cpa",
  severity: "alarm",
  details: { targetId, mmsi: mmsi ?? targetId.split("mmsi:")[1] ?? null },
});

test("an active ais-cpa alarm lists targets with their level: warning or alarm", () => {
  assert.deepEqual(alarmedAisTargets([], []), []);
  assert.deepEqual(alarmedAisTargets([{ id: "awa-range", severity: "alarm" }]), []);
  // Warning-level ais-cpa: the named target and warning threats are warning level.
  const warned = alarmedAisTargets([{ ...ALARM("vessels.urn:mrn:imo:mmsi:111"), severity: "warning" }], [
    { targetId: "vessels.urn:mrn:imo:mmsi:222", mmsi: "222", level: "warning" },
  ]);
  assert.deepEqual(warned.map((item) => [item.mmsi, item.level]), [["111", "warning"], ["222", "warning"]]);
  // Alarm-level ais-cpa with a mixed set of threats.
  const marked = alarmedAisTargets([ALARM("vessels.urn:mrn:imo:mmsi:111")], [
    { targetId: "vessels.urn:mrn:imo:mmsi:111", mmsi: "111", level: "alarm" },
    { targetId: "vessels.urn:mrn:imo:mmsi:222", mmsi: "222", level: "alarm" },
    { targetId: "vessels.urn:mrn:imo:mmsi:333", mmsi: "333", level: "warning" },
  ]);
  const levels = Object.fromEntries(marked.map((item) => [item.mmsi, item.level]));
  assert.deepEqual(levels, { "111": "alarm", "222": "alarm", "333": "warning" });
  // Held alarm after data loss: no current threats, details still name the target.
  assert.deepEqual(alarmedAisTargets([ALARM("vessels.urn:mrn:imo:mmsi:111")]).map((item) => [item.mmsi, item.level]), [["111", "alarm"]]);
  // Alarm beats warning for the same target.
  assert.equal(aisTargetLevel({ id: "vessels.urn:mrn:imo:mmsi:111", mmsi: "111" }, [
    { id: "vessels.urn:mrn:imo:mmsi:111", mmsi: "111", level: "warning" },
    { id: "vessels.urn:mrn:imo:mmsi:111", mmsi: "111", level: "alarm" },
  ]), "alarm");
});

test("alarmed targets are red, every other AIS triangle is gray, and the data block gets a red border", () => {
  const own = { latitude: 38.933, longitude: 20.74, cogRad: 0, sogMps: 0.2, fixAt: 1_000 };
  const contacts = [
    { ...contact("near", "Near", 0.2, 0, 3), id: "vessels.urn:mrn:imo:mmsi:111", mmsi: "111" },
    { ...contact("far", "Far", 0.8, Math.PI / 2, 8), id: "vessels.urn:mrn:imo:mmsi:222", mmsi: "222" },
  ];
  const base = { contacts, own, limits: DEFAULT_AIS_LIMITS, now: 1_000, headingRad: 0, settings: { enabled: true, maxCpaNm: null, maxTcpaH: null }, selectedId: null };
  const alarmed = alarmedAisTargets([ALARM("vessels.urn:mrn:imo:mmsi:222")], [
    { targetId: "vessels.urn:mrn:imo:mmsi:222", mmsi: "222", level: "alarm" },
  ]);
  const built = buildWindAis({ ...base, alarmed });
  const byId = Object.fromEntries(built.markers.map((m) => [m.id, m]));
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:222"]?.color, AIS_ALARMED_COLOR);
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:222"]?.alarmed, true);
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:111"]?.color, AIS_IDLE_COLOR);
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:111"]?.alarmed, false);
  assert.match(aisTriangleMarkup(byId["vessels.urn:mrn:imo:mmsi:222"]!), new RegExp('fill="' + AIS_ALARMED_COLOR + '"'));

  const none = buildWindAis({ ...base, alarmed: alarmedAisTargets([]) });
  for (const marker of none.markers) {
    assert.equal(marker.color, AIS_IDLE_COLOR);
    assert.equal(marker.alarmed, false);
  }

  const { document, Event: DomEvent, Element, SVGElement, HTMLElement } = parseHTML('<!doctype html><body><div id="root">' + windInstrumentHtml() + "</div></body>");
  const previousElement = globalThis.Element;
  globalThis.Element = Element;
  void SVGElement; void HTMLElement;
  const box = () => document.getElementById("wind-ais")!;
  // Closest target (111) is shown by default and is not alarmed: normal border.
  paintWind(windModel(built.markers), document);
  assert.equal(document.getElementById("wind-ais-name")?.textContent, "Near");
  assert.equal(box().classList.contains("ais-alarmed"), false);
  // Select the alarmed target: red border.
  document.querySelector('[data-ais-target="vessels.urn:mrn:imo:mmsi:222"] polygon')!.dispatchEvent(new DomEvent("click", { bubbles: true }));
  assert.equal(document.getElementById("wind-ais-name")?.textContent, "Far");
  assert.equal(box().classList.contains("ais-alarmed"), true);
  // Alarm clears: border back to normal, triangle gray.
  paintWind(windModel(none.markers), document);
  assert.equal(box().classList.contains("ais-alarmed"), false);
  // Alarmed target leaves the dial: no target shown, no red border left behind.
  paintWind(windModel(built.markers), document);
  paintWind(windModel([]), document);
  assert.equal(box().hasAttribute("hidden"), true);
  assert.equal(box().classList.contains("ais-alarmed"), false);
  globalThis.Element = previousElement;
});

test("warning, alarm and normal targets are warning color, red and gray; a warning target gets no red border", () => {
  const own = { latitude: 38.933, longitude: 20.74, cogRad: 0, sogMps: 0.2, fixAt: 1_000 };
  const contacts = [
    { ...contact("near", "Near", 0.2, 0, 3), id: "vessels.urn:mrn:imo:mmsi:111", mmsi: "111" },
    { ...contact("far", "Far", 0.8, Math.PI / 2, 8), id: "vessels.urn:mrn:imo:mmsi:222", mmsi: "222" },
    { ...contact("mid", "Mid", 0.6, Math.PI, 6), id: "vessels.urn:mrn:imo:mmsi:333", mmsi: "333" },
  ];
  const base = { contacts, own, limits: DEFAULT_AIS_LIMITS, now: 1_000, headingRad: 0, settings: { enabled: true, maxCpaNm: null, maxTcpaH: null }, selectedId: null };
  const mixed = alarmedAisTargets([ALARM("vessels.urn:mrn:imo:mmsi:222")], [
    { targetId: "vessels.urn:mrn:imo:mmsi:222", mmsi: "222", level: "alarm" },
    { targetId: "vessels.urn:mrn:imo:mmsi:333", mmsi: "333", level: "warning" },
  ]);
  const byId = Object.fromEntries(buildWindAis({ ...base, alarmed: mixed }).markers.map((m) => [m.id, m]));
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:222"]?.color, AIS_ALARMED_COLOR);
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:333"]?.color, AIS_WARNING_COLOR);
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:333"]?.level, "warning");
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:333"]?.alarmed, false);
  assert.equal(byId["vessels.urn:mrn:imo:mmsi:111"]?.color, AIS_IDLE_COLOR);

  // Warning-only ais-cpa alarm: warning color, not red.
  const warnOnly = alarmedAisTargets([{ ...ALARM("vessels.urn:mrn:imo:mmsi:111"), severity: "warning" }]);
  const warned = buildWindAis({ ...base, alarmed: warnOnly });
  assert.equal(warned.markers.find((m) => m.mmsi === "111")?.color, AIS_WARNING_COLOR);
  assert.equal(warned.markers.find((m) => m.mmsi === "111")?.alarmed, false);

  const { document, Element } = parseHTML('<!doctype html><body><div id="root">' + windInstrumentHtml() + "</div></body>");
  const previousElement = globalThis.Element;
  globalThis.Element = Element;
  try {
    paintWind(windModel(warned.markers), document);
    assert.equal(document.getElementById("wind-ais-name")?.textContent, "Near");
    assert.equal(document.getElementById("wind-ais")?.classList.contains("ais-alarmed"), false);
  } finally {
    globalThis.Element = previousElement;
  }
});

test("the selected AIS target gets a dotted circle around its triangle, and only that target", () => {
  const close = markerOf({ id: "near", relBearingDeg: 20, size: 12, selected: true });
  const far = markerOf({ id: "far", relBearingDeg: -40, size: 8, selected: false });
  const selectedMarkup = aisTriangleMarkup(close);
  const ring = selectedMarkup.match(/<circle class="ais-select-ring" r="([\d.]+)"[^>]*>/);
  assert.ok(ring);
  assert.equal(Number(ring[1]), 17);
  assert.ok(selectedMarkup.indexOf("ais-select-ring") < selectedMarkup.indexOf("<polygon"));
  assert.doesNotMatch(aisTriangleMarkup(far), /ais-select-ring/);

  const { document, Element } = parseHTML('<!doctype html><body><div id="root">' + windInstrumentHtml() + "</div></body>");
  const previousElement = globalThis.Element;
  globalThis.Element = Element;
  try {
    paintWind(windModel([{ ...far, selected: true }, close]), document);
    const rings = document.querySelectorAll("circle.ais-select-ring");
    assert.equal(rings.length, 1);
    const ringOwner = rings[0]?.closest("[data-ais-target]");
    assert.match(ringOwner?.getAttribute("class") ?? "", /\bselected\b/);
    assert.equal(document.querySelectorAll(".ais-target.selected").length, 1);
    paintWind(windModel([]), document);
    assert.equal(document.querySelectorAll("circle.ais-select-ring").length, 0);
  } finally {
    globalThis.Element = previousElement;
  }
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.ais-select-ring\s*\{[^}]*stroke-dasharray:/);
  assert.doesNotMatch(css, /\.ais-target\.selected \.ais-triangle/);
});

test("the red data block border and triangle outline are styled for day and night", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.wind-ais\.ais-alarmed\s*\{[^}]*border:\s*2px solid #ff3b30/);
  assert.equal(AIS_ALARMED_COLOR, "#ff3b30");
  assert.equal(AIS_IDLE_COLOR, "#8a97a0");
  assert.equal(AIS_WARNING_COLOR, "var(--warn)");
  assert.match(css, /--warn: #f0c36a/);
  assert.match(css, /--warn: #ff8d78/);
});
