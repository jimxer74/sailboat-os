import { helpers } from "./dom.js";
import { COMPONENTS, DEFAULT, isDefault, move, parseLayouts, put, type Arrangement, type ComponentId, type Direction } from "./layout.js";
import { loadLayouts, saveLayouts } from "./preferences.js";
import type { PhysicalContext } from "./scenario.js";

const NAMES: Record<ComponentId, string> = { weather: "Weather", "anchor-alarm": "Anchor alarm", passage: "Passage idea", energy: "Energy", water: "Fresh water", fuel: "Fuel" };
const ARROWS: Record<Direction, string> = { up: "↑", down: "↓", left: "←", right: "→" };
/** The width at which a second column has room, as in styles.css. */
const WIDE = "(min-width: 64rem)";
/** A press that moves less than this is not a drag. */
const DRAG_PX = 5;
/** Dragging this close to the top or bottom scrolls the page. */
const EDGE_PX = 90;

type Drag = { id: ComponentId; strip: HTMLElement; pointer: number; startX: number; startY: number; x: number; y: number; moving: boolean; drop: { column: 0 | 1; before: ComponentId | null } | null };

/**
 * Lets the crew move the parts of the front page. Only the page elements move, never copies, so what is open or
 * chosen in them stays, and nothing here can reach the run or the anchor alarm.
 * Returns what to call after each render. Only a change of context or the crew can move anything.
 */
export function mountArrange(doc: Document): (context: PhysicalContext) => void {
  const { get, make } = helpers(doc);
  const view = doc.defaultView;
  const query = view?.matchMedia?.(WIDE) ?? null;
  const layouts = parseLayouts(loadLayouts());
  const columns = [get("column-1"), get("column-2")] as const;
  const sections = Object.fromEntries(COMPONENTS.map((id) => [id, doc.querySelector(`[data-component="${id}"]`)!])) as unknown as Record<ComponentId, HTMLElement>;
  const strips = {} as Record<ComponentId, HTMLElement>;
  let context: PhysicalContext | null = null;
  let current: Arrangement = DEFAULT;
  let arranging = false;
  let drag: Drag | null = null;

  const wide = () => query?.matches ?? false;
  const shown = () => new Set(COMPONENTS.filter((id) => !sections[id].hidden));
  const top = (id: ComponentId) => sections[id].getBoundingClientRect?.().top ?? 0;

  function place(): void {
    columns.forEach((column, side) =>
      current[side]!.forEach((id, index) => {
        if (column.children[index] !== sections[id]) column.insertBefore(sections[id], column.children[index] ?? null);
      }),
    );
  }

  function refresh(): void {
    const visible = shown();
    // One part cannot be arranged.
    if (visible.size < 2) arranging = false;
    if (!arranging) endDrag(false);
    get("arrange").hidden = visible.size < 2;
    get("arrange").setAttribute("aria-pressed", String(arranging));
    get("arrange-bar").hidden = !arranging;
    // A column whose parts are all hidden here takes no room, except as a place to drop one.
    columns.forEach((column, side) => (column.hidden = !current[side]!.some((id) => visible.has(id)) && !(arranging && wide())));
    get("columns").dataset.split = String(columns.every((column) => !column.hidden));
    get("arrange-reset").setAttribute("aria-disabled", String(isDefault(current)));
    for (const id of COMPONENTS) {
      strips[id].hidden = !arranging;
      for (const button of strips[id].querySelectorAll<HTMLElement>("button")) {
        const direction = button.dataset.move as Direction;
        const sideways = direction === "left" || direction === "right";
        // One button leads to the other column.
        button.hidden = sideways && (!wide() || (direction === "left") !== current[1].includes(id));
        button.setAttribute("aria-disabled", String(move(current, id, direction, visible, wide()) === null));
      }
    }
  }

  function change(next: Arrangement, moved: ComponentId | null): void {
    const focused = doc.activeElement as HTMLElement | null;
    const from = moved && top(moved);
    current = next;
    // The default is not saved, so a later version's default is used too.
    if (isDefault(next)) delete layouts[context!];
    else layouts[context!] = next;
    saveLayouts(layouts);
    place();
    refresh();
    if (!moved) return;
    // Moving an element drops its focus. The one moved also stays under the finger, so it can be pressed again.
    if (focused && focused !== doc.activeElement) (focused.hidden ? strips[moved].querySelector<HTMLElement>("button:not([hidden])") : focused)?.focus({ preventScroll: true });
    view?.scrollBy?.(0, top(moved) - from!);
    const visible = shown();
    const lists = current.map((ids) => ids.filter((id) => visible.has(id)));
    const list = wide() ? lists.find((ids) => ids.includes(moved))! : lists.flat();
    get("arrange-said").textContent = `${NAMES[moved]}${wide() && lists[1]!.length ? `, ${list === lists[0] ? "left" : "right"} column` : ""}, ${list.indexOf(moved) + 1} of ${list.length}`;
  }

  /** Where the dragged part would go: before the first one whose middle is below the pointer. */
  function aim({ id, x, y }: Drag): Drag["drop"] {
    const visible = shown();
    const others = current.map((ids) => ids.filter((other) => visible.has(other) && other !== id));
    const below = (other: ComponentId) => {
      const box = sections[other].getBoundingClientRect();
      return box.top + box.height / 2 > y;
    };
    if (wide()) {
      const column = x >= columns[1].getBoundingClientRect().left ? 1 : 0;
      return { column, before: others[column]!.find(below) ?? null };
    }
    const before = others.flat().find(below) ?? null;
    const last = others[1]!.length ? 1 : 0;
    return { column: before === null ? last : others[0]!.includes(before) ? 0 : 1, before };
  }

  function showDrop(): void {
    for (const element of [...Object.values(sections), ...columns]) delete element.dataset.drop;
    if (!drag?.drop) return;
    const { id, drop } = drag;
    if (drop.before) sections[drop.before].dataset.drop = "before";
    else {
      const visible = shown();
      const last = current[drop.column].filter((other) => visible.has(other) && other !== id).at(-1);
      (last ? sections[last] : columns[drop.column]).dataset.drop = "after";
    }
  }

  function follow(): void {
    if (!drag?.moving) return;
    // The menu covers the bottom, and the header the top.
    const height = doc.querySelector(".menu")?.getBoundingClientRect().top ?? view!.innerHeight;
    const above = (doc.querySelector(".top")?.getBoundingClientRect().bottom ?? 0) + EDGE_PX - drag.y;
    const under = drag.y - (height - EDGE_PX);
    if (above > 0 || under > 0) view!.scrollBy(0, above > 0 ? -Math.min(14, above / 5) : Math.min(14, under / 5));
    drag.drop = aim(drag);
    showDrop();
    view!.requestAnimationFrame(follow);
  }

  function endDrag(keep: boolean): void {
    if (!drag) return;
    const { id, strip, pointer, drop, moving } = drag;
    drag = null;
    delete sections[id].dataset.dragged;
    showDrop();
    if (strip.hasPointerCapture?.(pointer)) strip.releasePointerCapture(pointer);
    if (!keep || !moving || !drop) return;
    const next = put(current, id, drop.column, drop.before);
    if (JSON.stringify(next) !== JSON.stringify(current)) change(next, id);
  }

  for (const id of COMPONENTS) {
    const strip = make("div", "", "strip");
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", `Move ${NAMES[id]}`);
    // The part below shows what it is.
    strip.append(make("span", "⠿", "grip"));
    strip.firstElementChild!.setAttribute("aria-hidden", "true");
    for (const direction of Object.keys(ARROWS) as Direction[]) {
      const button = make("button", ARROWS[direction]);
      button.setAttribute("type", "button");
      button.dataset.move = direction;
      button.setAttribute("aria-label", `Move ${NAMES[id]} ${direction}`);
      button.addEventListener("click", () => {
        const next = move(current, id, direction, shown(), wide());
        if (next) change(next, id);
      });
      strip.append(button);
    }
    strip.addEventListener("pointerdown", (event) => {
      if (drag || !event.isPrimary || event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
      strip.setPointerCapture(event.pointerId);
      drag = { id, strip, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moving: false, drop: null };
    });
    strip.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (drag.moving || Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < DRAG_PX) return;
      drag.moving = true;
      sections[id].dataset.dragged = "true";
      follow();
    });
    strip.addEventListener("pointerup", (event) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (drag.moving) drag.drop = aim(drag);
      endDrag(true);
    });
    for (const type of ["pointercancel", "lostpointercapture"] as const) strip.addEventListener(type, () => endDrag(false));
    strips[id] = strip;
    sections[id].prepend(strip);
  }
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape") endDrag(false);
  });

  const setArranging = (on: boolean) => {
    arranging = on;
    get("arrange-said").textContent = "";
    refresh();
  };
  get("arrange").addEventListener("click", () => setArranging(!arranging));
  get("arrange-done").addEventListener("click", () => {
    setArranging(false);
    get("arrange").focus({ preventScroll: true });
  });
  get("arrange-reset").addEventListener("click", () => {
    if (!isDefault(current)) change(DEFAULT, null);
  });
  query?.addEventListener("change", () => {
    endDrag(false);
    refresh();
  });

  return (now) => {
    if (now !== context) {
      endDrag(false);
      context = now;
      current = layouts[now] ?? DEFAULT;
      place();
    }
    refresh();
  };
}
