/**
 * Live Signal K ticks refresh a widget's body in place. The edit-mode tools strip,
 * which holds the widget name field, must never be detached: removing and re-adding
 * a focused input blurs it, so the owner loses the field mid-word (worst on phones).
 */

const TOOLS_CLASS = "widget-tools";

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

function isTools(node: Node): boolean {
  return isElement(node) && node.classList.contains(TOOLS_CLASS);
}

/** A field the owner can type into or pick from. Buttons do not count. */
export function isTextEntry(node: Element | null | undefined): boolean {
  if (!node) return false;
  const tag = node.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag !== "input") return false;
  const type = (node.getAttribute("type") ?? "text").toLowerCase();
  return !["button", "submit", "reset", "checkbox", "radio", "file", "range", "image", "color", "hidden"].includes(type);
}

/**
 * True when the owner is typing in a field inside the widget body (not the tools strip).
 * Replacing the body then would take the field away, so the tick is skipped for that widget.
 */
export function bodyHoldsTextFocus(article: Element): boolean {
  const active = article.ownerDocument?.activeElement ?? null;
  if (!active || !isTextEntry(active) || !article.contains(active)) return false;
  for (const child of Array.from(article.childNodes)) {
    if (isTools(child) && child.contains(active)) return false;
  }
  return true;
}

/**
 * Replace everything in the widget except the edit tools strip, which stays mounted
 * where it is. Returns false (and changes nothing) when a body field holds text focus.
 */
export function replaceWidgetBody(article: Element, ...body: (Node | null | undefined)[]): boolean {
  if (bodyHoldsTextFocus(article)) return false;
  for (const child of Array.from(article.childNodes)) {
    if (!isTools(child)) article.removeChild(child);
  }
  for (const node of body) if (node) article.appendChild(node);
  return true;
}
