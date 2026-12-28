import { cacheAge, type Point } from "./ionian-forecast";
import { acquisition, lookup, type Archive } from "./voyage-weather-cache";

type Status = { units: number; now: number; providerUntil: number | null; admissibleAt: number | null;
  allowances: { window: string; remaining: number }[]; binding: string[] };

const stamp = (ms: number) => new Date(ms).toLocaleString(undefined, { timeZoneName: "short" }) +
  " (" + new Date(ms).toISOString() + ")";

export async function budgetText(units: number, signal: AbortSignal, request = fetch) {
  try {
    // Zero debit headers also fail closed against an older loopback server.
    const response = await request("/weather-budget", {
      method: "POST", mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store",
      headers: { "X-Weather-Quote": String(units), "X-Weather-Units": "0", "X-Weather-Until": "0" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
    });
    if (response.status !== 200) throw Error();
    const status: Status = await response.json();
    if (status.units !== units || status.allowances.length !== 4 ||
      !status.allowances.every(a => Number.isSafeInteger(a.remaining) && a.remaining >= 0)) throw Error();
    const left = status.allowances.map(a => a.window + " " + a.remaining).join(" · ");
    const reason = [
      status.providerUntil ? "Provider backoff until " + stamp(status.providerUntil) : "",
      status.binding.length ? "Local quota blocked · " + status.binding.join(", ") : "",
      status.admissibleAt === null ? "Too large for one minute" :
        status.admissibleAt > status.now ? "Earliest retry " + stamp(status.admissibleAt) : "",
    ].filter(Boolean);
    return [...reason, "Local units remaining · " + left + ". Rechecked at download."].join(". ");
  } catch { return "Quota Unknown · local service or clock unavailable. Cached calculations remain free."; }
}

export function weatherQuote(doc: Document, archive: Archive, storage: Pick<Storage, "getItem">,
    now = Date.now, request = fetch) {
  const panel = doc.createElement("section");
  panel.className = "desktop-quote";
  panel.innerHTML = '<strong></strong><p></p><label>Saved acquisition <select></select></label>' +
    '<p role="status"></p><small></small>';
  const title = panel.querySelector("strong")!;
  const layers = panel.querySelector("p")!;
  const select = panel.querySelector("select")!;
  const status = panel.querySelector<HTMLElement>("[role=status]")!;
  const budget = panel.querySelector("small")!;
  const pair = doc.createElement("button");
  pair.type = "button";
  panel.append(pair);
  let pending: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function reset() {
    pending?.abort();
    clearTimeout(timer);
    panel.hidden = pair.hidden = true;
    select.replaceChildren();
  }
  async function show(points: Point[], currents: boolean, ensemble: boolean, window: boolean, requested?: number) {
    reset();
    pending = new AbortController();
    const signal = pending.signal;
    const cost = acquisition(points.length, currents, ensemble, window);
    panel.hidden = false;
    title.textContent = "Checking stored forecasts…";
    layers.textContent = [points.length + " points", "5-day wind, direction, experimental gusts, waves and period",
      currents && "currents", !cost.omitted && ("Wind ensemble " + (cost.ensemble ? "on" : "off") + " (+" + points.length * 8 + " units when on)"), cost.replay && "separate 2-day pair",
      cost.omitted && "Ensemble omitted to stay below the minute cap"].filter(Boolean).join(" · ");
    status.textContent = "Cache only · 0 units. Full download · " + cost.units + " estimated units.";
    budget.textContent = "";
    select.parentElement!.hidden = true;
    try {
      const match = await lookup(archive, storage, points, currents, cost.ensemble, window, now(), signal);
      if (signal.aborted) return;
      const paint = () => {
        const hit = match.matches.find(h => h.id === select.value) ?? match.hit;
        const expired = hit && now() >= hit.retrieved + cacheAge;
        const beyond = hit && requested && requested > hit.horizon;
        title.textContent = expired ? "Expired · recalculate coverage" : beyond ? "Requested time beyond saved forecast" : hit ?
          (hit.gaps ? "Partial forecast" : "Cache hit") + " · " + match.covered + "/" + points.length + " points" :
          "Fresh download needed · " + match.covered + "/" + points.length + " matching points";
        status.textContent = [hit ? hit.message : match.reason,
          hit && "Retrieved " + stamp(hit.retrieved) + " · expires " + stamp(hit.retrieved + cacheAge),
          "Cache only · 0 units. Full fresh batch · " + cost.units + " estimated units.",
          hit && "Latest usable sample " + stamp(hit.horizon) + ". Hourly coverage checked during planning.", match.unavailable && "Storage access limited."].filter(Boolean).join(" ");
        pair.hidden = !hit?.pairUntil || now() >= hit.pairUntil;
        pair.textContent = "Add missing 2-day replay pair and calculate · " + points.length * 2 + " units";
        clearTimeout(timer);
        if (hit && !expired) timer = setTimeout(paint,
          Math.max(1, (pair.hidden ? hit.retrieved + cacheAge : hit.pairUntil!) - now()));
      };
      for (const hit of match.matches) {
        const option = doc.createElement("option");
        option.value = hit.id;
        option.textContent = new Date(hit.retrieved).toISOString() + " · " + hit.id.slice(0, 8) + (hit.projected ? " · subset" : "") +
          (hit.gaps ? " · partial" : "");
        option.selected = hit === match.hit;
        select.append(option);
      }
      select.onchange = paint;
      select.parentElement!.hidden = match.matches.length < 2;
      paint();
      const quote = await budgetText(cost.units, signal, request);
      if (!signal.aborted) budget.textContent = quote;
    } catch {
      if (!signal.aborted) title.textContent = "Cache Unknown · storage or coordinates unavailable";
    }
  }
  reset();
  return { panel, pair, show, reset, selection: () => select.value || undefined };
}
