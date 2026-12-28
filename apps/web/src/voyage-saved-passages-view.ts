import { describeSettings } from "./voyage-wizard-settings";
import { validity, type passageStore, type Passage, type Plan } from "./voyage-saved-passages";

const utc = (ms: number) => new Date(ms).toISOString();
const location = (p: Passage["track"][number]) => p.latitude + "°, " + p.longitude + "°";

export function savedPassagesView(doc: Document, store: ReturnType<typeof passageStore>,
    current: () => Passage, now: () => number,
    // Opens a review. Browsing, opening or saving a plan never starts it.
    active?: { start(plan: Plan, index: number): void; next(plan: Plan, index: number): void; changed(): void }) {
  function element<K extends keyof HTMLElementTagNameMap>(tag: K, content = "") {
    const node = doc.createElement(tag);
    node.textContent = content;
    return node;
  }
  function button(label: string, run: () => void) {
    const b = element("button", label);
    b.type = "button";
    b.addEventListener("click", run);
    return b;
  }
  const root = element("section");
  root.className = "vl-library";
  const panel = element("div");
  panel.hidden = true;
  const toggle = button("Saved passages", () => {
    if (panel.hidden) open();
    else close();
  });
  const save = button("Save passage", () => {
    open();
    name.focus();
  });
  save.className = "vl-save";
  save.hidden = true;
  const message = element("p");
  message.setAttribute("role", "status");
  const name = element("input");
  name.maxLength = 80;
  name.placeholder = "Passage name";
  name.setAttribute("aria-label", "Passage name");
  const create = button("Save as new passage", () => void commit({ name: name.value }));
  const editor = element("div");
  const selected = element("p");
  editor.append(selected, name, create);
  const library = element("div"), record = element("article");
  const reload = button("Reload library", open);
  panel.append(element("h2", "Saved passages"), element("p", "Desktop playback · This browser only · Read-only records for review. Never use for navigation."),
    editor, message, reload, record, library, button("Close library", close));
  root.append(toggle, panel);
  let plans: Plan[] = [];
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const badges = new Map<HTMLElement, Passage>();
  function updateExpiry() {
    clearTimeout(timer);
    const at = now();
    let next = Infinity;
    for (const [node, passage] of badges) {
      node.textContent = validity(passage, at);
      for (const time of [passage.forecast?.expires, passage.horizon])
        if (time && time > at) next = Math.min(next, time);
    }
    if (Number.isFinite(next)) timer = setTimeout(updateExpiry, Math.min(next - at, 2147483647));
  }
  function close() {
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    badges.clear();
    clearTimeout(timer);
  }
  function error(e: unknown) {
    message.textContent = e instanceof Error ? e.message : "Storage unavailable. Reload the library.";
    message.className = "vl-error";
  }
  function open() {
    if (pending) return;
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    message.textContent = "";
    message.className = "";
    plans = [];
    paint();
    try { plans = store.browse(); paint(); }
    catch (e) { error(e); }
    panel.scrollIntoView?.({ block: "nearest" });
  }
  async function commit(target: { name: string } | { planId: string }, archive = false) {
    if (pending) return;
    pending = true;
    message.textContent = "";
    try {
      plans = await store.change(archive && "planId" in target ? target : { ...target, passage: current() });
      name.value = "";
      message.className = "";
      message.textContent = archive ? "Passage archived." : "Passage saved.";
      if (!panel.hidden) paint();
      active?.changed();
    } catch (e) { error(e); }
    finally { pending = false; }
  }
  function show(plan: Plan, index: number) {
    const p = plan.revisions[index];
    const f = p.forecast;
    const badge = element("strong");
    const previous = record.querySelector("strong");
    if (previous) badges.delete(previous);
    badges.set(badge, p);
    const detail = element("details");
    detail.append(element("summary", "Track and leg times · latitude, longitude · UTC"));
    const list = element("ol");
    p.legs.forEach((leg, i) => {
      const wind = leg.windKn === null ? "Unknown" : leg.windKn + " kn";
      const wave = leg.waveM === null ? "Unknown" : leg.waveM + " m";
      list.append(element("li", location(p.track[i]) + " → " + location(p.track[i + 1]) +
        " · " + utc(leg.start) + " → " + utc(leg.end) + " · wind " + wind + " · waves " + wave));
    });
    detail.append(list);
    record.replaceChildren(element("h3", plan.name + " · revision " + (index + 1) + " · read only"), badge,
      element("p", p.label + " · " + p.mode + " · " + utc(p.departure) + " → " + utc(p.arrival)),
      element("p", "Calculated " + utc(p.calculated) + " · saved " + utc(p.saved)),
      element("p", f ? "Open-Meteo · " + f.source + " · retrieved " + utc(f.retrieved) + " · expires " + utc(f.expires) :
        "Forecast Unknown · " + (p.settings.weather ? "missing or inconsistent retrieval evidence" : "weather off")),
      element("p", p.horizon ? "Forecast horizon " + utc(p.horizon) : "Forecast horizon Unknown · unavailable"),
      element("p", p.source + " " + p.assumptions + " " + p.polar),
      element("p", "Requested settings and trip limits · " + describeSettings(p.settings)),
      element("p", "Historical samples only. Missing leg values mean no supported sample. HR38 vessel limits Unknown."),
      ...p.evidence.map(line => element("p", line)),
      element("p", "Waypoints · " + p.waypoints.map(location).join(" → ")), detail);
    updateExpiry();
    record.scrollIntoView?.({ block: "nearest" });
  }
  function paint() {
    record.replaceChildren();
    library.replaceChildren();
    badges.clear();
    if (!plans.length) library.append(element("p", "No saved passages to display."));
    for (const plan of plans) {
      const row = element("section");
      row.append(element("h3", plan.name + (plan.archived ? " · archived" : "")));
      plan.revisions.forEach((p, index) => {
        const badge = element("span");
        badges.set(badge, p);
        const line = element("div");
        line.append(button("Open revision " + (index + 1), () => show(plan, index)),
          ...(active && !plan.archived ? [button("Start revision " + (index + 1) + "…", () => { close(); active.start(plan, index); }),
            button("Set revision " + (index + 1) + " as next", () => { close(); active.next(plan, index); })] : []),
          element("span", "Departure " + utc(p.departure) + " · calculated " + utc(p.calculated)), badge);
        row.append(line);
      });
      if (!plan.archived) {
        const revise = button("Save selected result as new revision", () => void commit({ planId: plan.planId }));
        revise.className = "vl-revise";
        revise.hidden = save.hidden;
        row.append(revise, button("Archive", () => void commit({ planId: plan.planId }, true)));
      }
      library.append(row);
    }
    updateExpiry();
  }
  function sync(available: boolean, label = "") {
    selected.textContent = "Selected result · " + label;
    save.hidden = editor.hidden = !available;
    for (const b of library.querySelectorAll<HTMLElement>(".vl-revise")) b.hidden = !available;
  }
  close();
  sync(false);
  return { root, save, sync, destroy: close };
}
