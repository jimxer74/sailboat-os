import { STREAM_STALE_MS } from "@sailboat/data-quality";
import { describeCurrent, readNumber } from "./header-status";
import { formatDataAge } from "./signalk";
import type { ScreenModel, ScreenReading } from "./screen";

const STALE_MS = STREAM_STALE_MS;

export function houseBatteriesBody(model: ScreenModel, title = "House current"): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "house-batteries";
  const heading = document.createElement("h2");
  heading.className = "widget-header";
  heading.textContent = title;
  wrap.append(heading);

  const bank = document.createElement("p");
  bank.className = "current-line";
  const bankReading = readingFor(model, model.house.currentPath);
  const bankText = currentLine(bankReading, model.now);
  bank.textContent = `Bank ${bankText.text}`;
  bank.dataset.direction = bankText.direction;
  if (bankText.stale) bank.classList.add("is-stale");
  wrap.append(bank);

  const list = document.createElement("ul");
  list.className = "battery-list";
  if (model.house.batteries.length === 0) {
    const item = document.createElement("li");
    item.textContent = "Per-battery current not available";
    list.append(item);
  }
  for (const battery of model.house.batteries) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = battery.label;
    const value = document.createElement("span");
    const shown = currentLine(readingFor(model, battery.path), model.now);
    value.textContent = shown.text;
    value.dataset.direction = shown.direction;
    if (shown.stale) value.classList.add("is-stale");
    item.append(name, value);
    list.append(item);
  }
  wrap.append(list);

  const note = document.createElement("p");
  note.className = "hint";
  note.textContent = "Positive current is charging. A missing battery stays not available.";
  wrap.append(note);
  return wrap;
}

function readingFor(model: ScreenModel, path: string | null | undefined): ScreenReading | undefined {
  if (!path) return undefined;
  return model.readings.get(path);
}

function currentLine(reading: ScreenReading | undefined, now: number): { text: string; direction: string; stale: boolean } {
  const held = typeof reading?.value === "number" && Number.isFinite(reading.value) ? reading.value : null;
  const fresh = readNumber(reading, now, STALE_MS);
  const described = describeCurrent(held);
  if (described.direction === "missing") return { text: "not available", direction: "missing", stale: true };
  if (fresh == null && reading) {
    return { text: `${described.words} · ${formatDataAge(now - reading.at)}`, direction: described.direction, stale: true };
  }
  return { text: described.words, direction: described.direction, stale: false };
}
