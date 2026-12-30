/** The few page helpers that both the app and its simulation controls use. */
export function helpers(doc: Document) {
  const get = <T extends HTMLElement>(id: string): T => doc.getElementById(id) as T;
  const make = (tag: string, text = "", className = ""): HTMLElement => {
    const element = doc.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const list = (id: string, tag: string, lines: string[]) => get(id).replaceChildren(...lines.map((line) => make(tag, line)));
  return { get, make, list };
}
