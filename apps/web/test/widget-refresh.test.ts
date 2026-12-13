import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { Widget } from "@sailboat/layout";
import { genericBody } from "../src/generic-view.ts";
import { houseBatteriesBody } from "../src/house-batteries.ts";
import { bodyHoldsTextFocus, isTextEntry, replaceWidgetBody } from "../src/widget-refresh.ts";
import { paintWind, windInstrumentHtml, type WindModel } from "../src/wind.ts";

type Doc = ReturnType<typeof parseHTML>["document"];

/** An edit-mode widget like renderWidget builds it: tools strip with the name field first, then the body. */
function editWidget(type: string, bodyHtml = "<div class=\"generic\"><p>old</p></div>") {
  const { document } = parseHTML(
    `<!doctype html><html><body><article class="widget" data-widget="w1" data-type="${type}"><div class="widget-tools"><input class="widget-header-input" data-header-widget="w1" value="House"><button class="mini">Remove</button></div>${bodyHtml}</article></body></html>`,
  );
  const article = document.querySelector("article");
  const tools = document.querySelector(".widget-tools");
  const input = document.querySelector<HTMLInputElement>(".widget-header-input");
  assert.ok(article && tools && input);
  return { document, article, tools, input };
}

/** linkedom has no focus model, so give the document one, as a browser would. */
function focus(document: Doc, element: Element | null): void {
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => element });
}

/** Browsers blur a focused node when it is detached, even if it is re-added straight after. Record every detach. */
function watchDetach(article: Element, watched: Node[]): Node[] {
  const detached: Node[] = [];
  const record = (node: Node) => {
    for (const item of watched) if (node === item || node.contains(item)) detached.push(item);
  };
  const removeChild = article.removeChild.bind(article);
  const replaceChildren = article.replaceChildren.bind(article);
  (article as { removeChild: (node: Node) => Node }).removeChild = (node: Node) => {
    record(node);
    return removeChild(node);
  };
  (article as { replaceChildren: (...nodes: Node[]) => void }).replaceChildren = (...nodes: Node[]) => {
    for (const child of Array.from(article.childNodes)) record(child);
    replaceChildren(...nodes);
  };
  return detached;
}

const tankWidget: Widget = {
  id: "w1",
  type: "generic",
  kind: "simple",
  title: "Main fuel",
  bindings: [{ paths: ["tanks.fuel.main.currentLevel"], staleAfterS: 15 }],
  settings: { format: "percent", decimals: 1, style: "bar", thresholdSide: "low" },
} as Widget;

function screenModel(now: number, level: number) {
  return {
    now,
    readings: new Map([["tanks.fuel.main.currentLevel", { value: level, at: now }]]),
    house: { batteries: [] },
    paths: {},
  } as never;
}

test("live Signal K ticks on a #now generic widget keep the focused name field mounted with its text", () => {
  const { document, article, tools, input } = editWidget("generic");
  const previous = globalThis.document;
  globalThis.document = document as never;
  try {
    focus(document, input);
    const detached = watchDetach(article, [tools, input]);
    let typed = "House";
    const start = 1_000_000;
    // About 2.5 s of ticks every 100 ms while the owner keeps typing.
    for (let tick = 0; tick < 25; tick += 1) {
      typed += "x";
      input.value = typed;
      assert.equal(replaceWidgetBody(article, genericBody(tankWidget, screenModel(start + tick * 100, 0.5 + tick / 100))), true);
      assert.equal(document.activeElement, input);
      assert.equal(input.isConnected, true);
      assert.equal(input.value, typed);
      assert.equal(article.firstElementChild, tools);
    }
    assert.deepEqual(detached, []);
    assert.equal(article.querySelectorAll(".generic").length, 1);
    assert.equal(article.querySelectorAll(".widget-header-input").length, 1);
    assert.equal(article.querySelector("p")?.textContent === "old", false);
  } finally {
    globalThis.document = previous;
  }
});

test("compound widget ticks (house batteries, AIS, alarms) also leave the name field in place", () => {
  for (const type of ["houseBatteries", "aisTargets", "alarms"]) {
    const { document, article, tools, input } = editWidget(type, "<div><h2>old</h2><ul><li>a</li></ul></div>");
    const previous = globalThis.document;
    globalThis.document = document as never;
    try {
      focus(document, input);
      const detached = watchDetach(article, [tools, input]);
      input.value = `${type} name`;
      for (let tick = 0; tick < 10; tick += 1) {
        const body = type === "houseBatteries" ? houseBatteriesBody(screenModel(tick, 1)) : document.createElement("div");
        body.dataset.tick = String(tick);
        replaceWidgetBody(article, body);
      }
      assert.deepEqual(detached, [], type);
      assert.equal(input.isConnected, true, type);
      assert.equal(input.value, `${type} name`, type);
      assert.equal(article.firstElementChild, tools, type);
      assert.equal(article.children.length, 2, type);
      assert.equal(article.lastElementChild?.getAttribute("data-tick"), "9", type);
    } finally {
      globalThis.document = previous;
    }
  }
});

test("outside edit mode the body is replaced as before, and a typed body field pauses that widget only", () => {
  const { document } = parseHTML(`<!doctype html><html><body><article data-type="generic"><div class="generic">old</div></article><article data-type="alarms"><div><input id="note" type="text"></div></article></body></html>`);
  const [plain, withField] = Array.from(document.querySelectorAll("article"));
  assert.ok(plain && withField);
  const next = document.createElement("div");
  next.textContent = "new";
  assert.equal(replaceWidgetBody(plain, next), true);
  assert.equal(plain.textContent, "new");
  const field = document.getElementById("note");
  focus(document, field);
  assert.equal(bodyHoldsTextFocus(withField), true);
  assert.equal(replaceWidgetBody(withField, document.createElement("p")), false);
  assert.equal(field?.isConnected, true);
  assert.equal(isTextEntry(document.createElement("button")), false);
  const checkbox = document.createElement("input");
  checkbox.setAttribute("type", "checkbox");
  assert.equal(isTextEntry(checkbox), false);
  assert.equal(isTextEntry(document.createElement("input")), true);
});

test("a #wind tick repaints the dial without touching the name field", () => {
  const { document, article, tools, input } = editWidget("windDial", `<div class="wind-stack"><div class="wind-card"><div class="widget-wind">${windInstrumentHtml()}</div></div></div>`);
  const previousElement = globalThis.Element;
  globalThis.Element = (parseHTML("<p></p>") as unknown as { Element: typeof Element }).Element;
  try {
    focus(document, input);
    const detached = watchDetach(article, [tools, input]);
    input.value = "Wind rose";
    const stack = article.querySelector(".wind-stack");
    assert.ok(stack);
    for (let tick = 0; tick < 10; tick += 1) {
      const model: WindModel = {
        now: tick * 200,
        staleAfterMs: 15_000,
        speedUnit: "kn",
        depthUnit: "m",
        depthReference: "transducer",
        awa: null,
        alarming: false,
        readings: { awa: { value: 0.5 + tick / 50, at: tick * 200 }, aws: { value: 6, at: tick * 200 } },
      } as WindModel;
      paintWind(model, stack);
    }
    assert.deepEqual(detached, []);
    assert.equal(input.isConnected, true);
    assert.equal(input.value, "Wind rose");
    assert.equal(document.activeElement, input);
  } finally {
    globalThis.Element = previousElement;
  }
});

test("updateLive never rebuilds a widget article wholesale", () => {
  const source = readFileSync(new URL("../src/screen.ts", import.meta.url), "utf8");
  const start = source.indexOf("export function updateLive");
  const end = source.indexOf("\nfunction findWidget");
  assert.ok(start > 0 && end > start);
  const body = source.slice(start, end);
  assert.doesNotMatch(body, /article\.replaceChildren|article\.innerHTML|article\.textContent\s*=/);
  assert.match(body, /replaceWidgetBody\(article, widget \? genericBody/);
  for (const type of ["aisCompound", "houseBatteriesBody", "alarmsCompound"]) assert.match(body, new RegExp(`replaceWidgetBody\\(article, ${type}`));
});
