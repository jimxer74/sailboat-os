import { renderContingencies } from "./voyage-avoidance";
import {
  buildCompareTable, canCompareOptions,
  type CompareCell, type CompareTable,
} from "./voyage-wizard-compare";
import type { ResultCard } from "./voyage-wizard-results";
import { cardSailplans, knownSailplans, sailInventory, type WindAt } from "./voyage-sailplan";
import { sailplanRows } from "./voyage-sailplan-compare";

function appendBar(doc: Document, cell: CompareCell) {
  if (cell.fraction === undefined) return null;
  const track = doc.createElement("div");
  track.className = "wz-cmp-bar";
  track.setAttribute("aria-hidden", "true");
  const fill = doc.createElement("span");
  fill.className = "wz-cmp-bar-fill" + (cell.cls ? " " + cell.cls : "");
  fill.style.width = Math.max(0, Math.min(1, cell.fraction)) * 100 + "%";
  track.append(fill);
  return track;
}

function renderTable(doc: Document, table: CompareTable, onSelect: (id: string) => void) {
  const wrap = doc.createElement("div");
  wrap.className = "wz-cmp-scroll";
  wrap.setAttribute("role", "region");
  wrap.setAttribute("tabindex", "0");
  wrap.setAttribute("aria-label", "Route options comparison");

  const el = doc.createElement("table");
  el.className = "wz-cmp-table";
  const caption = doc.createElement("caption");
  caption.textContent = "Compare route options. Columns are options; rows show passage measures and advisory evidence. Mix bars match each option’s share; totals and peaks scale across options.";
  el.append(caption);

  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  const corner = doc.createElement("th");
  corner.scope = "col";
  corner.className = "wz-cmp-sticky";
  corner.textContent = "Measure";
  headRow.append(corner);
  table.columns.forEach((col, i) => {
    const th = doc.createElement("th");
    th.scope = "col";
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "wz-cmp-option" + (col.selected ? " wz-cmp-option-on" : "");
    btn.setAttribute("aria-pressed", String(col.selected));
    btn.setAttribute("data-option", col.id);
    btn.textContent = (i + 1) + ". " + col.label;
    btn.addEventListener("click", () => onSelect(col.id));
    th.append(btn);
    headRow.append(th);
  });
  thead.append(headRow);
  el.append(thead);

  const tbody = doc.createElement("tbody");
  for (const row of table.rows) {
    if (row.kind === "section") {
      const tr = doc.createElement("tr");
      tr.className = "wz-cmp-section";
      const th = doc.createElement("th");
      th.scope = "row";
      th.className = "wz-cmp-sticky";
      th.textContent = row.label;
      tr.append(th);
      for (let i = 0; i < table.columns.length; i++) {
        const td = doc.createElement("td");
        td.className = "wz-cmp-section-pad" + (table.columns[i]?.selected ? " wz-cmp-cell-on" : "");
        tr.append(td);
      }
      tbody.append(tr);
      continue;
    }
    const tr = doc.createElement("tr");
    tr.className = "wz-cmp-metric";
    tr.setAttribute("data-row", row.id);
    const th = doc.createElement("th");
    th.scope = "row";
    th.className = "wz-cmp-sticky";
    th.textContent = row.label;
    tr.append(th);
    row.cells.forEach((cell, i) => {
      const td = doc.createElement("td");
      td.className = "wz-cmp-cell" + (table.columns[i]?.selected ? " wz-cmp-cell-on" : "");
      const stack = doc.createElement("div");
      stack.className = "wz-cmp-stack";
      const bar = appendBar(doc, cell);
      if (bar) stack.append(bar);
      const text = doc.createElement("span");
      text.className = "wz-cmp-value" + (cell.breach ? " wz-cmp-breach" : "");
      text.textContent = cell.text;
      stack.append(text);
      td.append(stack);
      tr.append(td);
    });
    tbody.append(tr);
  }
  el.append(tbody);
  wrap.append(el);
  return wrap;
}

export type CompareView = HTMLElement & {
  open: boolean;
  /** With wind, the table also compares placeholder sailplans per option. */
  setCards(cards: ResultCard[], windAt?: WindAt): void;
  show(): void;
  hide(): void;
  onSelect(listener: (id: string) => void): void;
  onClose(listener: () => void): void;
};

/** Full-panel comparison table opened from step 3. */
export function renderCompareView(doc: Document): CompareView {
  let cards: ResultCard[] = [];
  let windAt: WindAt | undefined;
  let open = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const selectListeners: ((id: string) => void)[] = [];
  const closeListeners: (() => void)[] = [];

  const root = doc.createElement("section");
  root.className = "wz-compare";
  root.hidden = true;
  root.setAttribute("aria-labelledby", "wz-cmp-title");
  root.innerHTML =
    '<div class="wz-cmp-toolbar">' +
    '<h2 id="wz-cmp-title" class="wz-cmp-title" tabindex="-1">Compare options</h2>' +
    '<button type="button" class="wz-cmp-close">Close comparison</button>' +
    "</div>" +
    '<p class="wz-cmp-note">Advisory only · Bars compare one measure at a time and do not rank a route. Never use for navigation.</p>' +
    '<p class="wz-cmp-note">Vessel capability margins need verified HR38 limits. None are recorded, so they read Unknown. Your maximum wind and wave settings are trip limits and are not used here.</p>' +
    '<p class="wz-cmp-note wz-cmp-sailplan-note" hidden></p>' +
    '<div class="wz-cmp-body"></div>';

  const body = root.querySelector(".wz-cmp-body")!;
  const sailplanNote = root.querySelector<HTMLElement>(".wz-cmp-sailplan-note")!;
  sailplanNote.textContent = "Sailplans use invented placeholder boat speeds, wind ranges and sail-change times, not measured HR38 data. Do not use them to choose a route or sails. Sails aboard: " + sailInventory.join(" · ") + ".";
  const closeBtn = root.querySelector<HTMLButtonElement>(".wz-cmp-close")!;

  /** One option per turn, updating text in place so focus and scroll stay put. */
  function calculate() {
    const next = cards.find(card => !knownSailplans(card, windAt));
    body.querySelector(".wz-cmp-scroll")?.setAttribute("aria-busy", String(!!next));
    if (!next) return;
    timer = setTimeout(() => {
      cardSailplans(next, windAt);
      for (const row of sailplanRows(cards.map(card => knownSailplans(card, windAt)))) {
        if (row.kind !== "metric") continue;
        body.querySelectorAll("[data-row='" + row.id + "'] .wz-cmp-value").forEach((cell, i) => { cell.textContent = row.cells[i].text; });
      }
      calculate();
    }, 30);
  }

  function paint() {
    clearTimeout(timer);
    const sailplans = !!windAt && cards.some(card => card.weatherUsed);
    sailplanNote.hidden = !sailplans;
    body.replaceChildren();
    if (!cards.length) {
      const empty = doc.createElement("p");
      empty.className = "wz-cmp-empty";
      empty.textContent = "No route options to compare yet.";
      body.append(empty);
      return;
    }
    const table = buildCompareTable(cards);
    if (sailplans) table.rows.push(...sailplanRows(cards.map(card => knownSailplans(card, windAt))));
    body.append(renderTable(doc, table, id => selectListeners.forEach(l => l(id))));
    if (cards.some(card => card.weatherUsed)) body.append(renderContingencies(doc));
    if (sailplans) calculate();
  }

  function show() {
    open = true;
    root.hidden = false;
    paint();
    root.querySelector<HTMLElement>(".wz-cmp-title")?.focus();
  }

  function hide() {
    open = false;
    clearTimeout(timer);
    root.hidden = true;
  }

  closeBtn.addEventListener("click", () => {
    hide();
    closeListeners.forEach(l => l());
  });

  return Object.defineProperties(Object.assign(root, {
    setCards(next: ResultCard[], wind?: WindAt) {
      cards = next;
      windAt = wind;
      if (open) paint();
    },
    show,
    hide,
    onSelect(listener: (id: string) => void) { selectListeners.push(listener); },
    onClose(listener: () => void) { closeListeners.push(listener); },
  }), {
    open: { get: () => open },
  }) as CompareView;
}

export { canCompareOptions, buildCompareTable };
