export type HeaderChip = {
  id: string;
  label: string;
  text: string;
  stale: boolean;
  direction?: string;
};

/** Numeric chips only. The strip is rebuilt because the set and order can change. */
export function paintHeader(host: HTMLElement, chips: readonly HeaderChip[]): void {
  host.replaceChildren();
  for (const chip of chips) {
    const span = document.createElement("span");
    span.className = "chip";
    const label = document.createElement("span");
    label.className = "k";
    label.textContent = chip.label;
    const value = document.createElement("strong");
    value.textContent = chip.text;
    value.classList.toggle("is-stale", chip.stale);
    if (chip.direction && chip.direction !== "missing") value.dataset.direction = chip.direction;
    span.append(label, value);
    host.append(span);
  }
}
