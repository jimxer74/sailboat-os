import { cacheAge } from "./ionian-forecast";
import type { Budget, Cost, WeatherRequest } from "./voyage-weather-contract";
import type { WeatherService } from "./voyage-weather-service";

const stamp = (ms: number) => new Date(ms).toLocaleString(undefined, { timeZoneName: "short" }) +
  " (" + new Date(ms).toISOString() + ")";

export function budgetText(status: Budget | null) {
  if (!status || !Array.isArray(status.allowances) || status.allowances.length !== 4 ||
      !status.allowances.every(a => Number.isSafeInteger(a.remaining) && a.remaining >= 0))
    return "Quota Unknown · service or clock unavailable. Cached calculations remain free.";
  const left = status.allowances.map(a => a.window + " " + a.remaining).join(" · ");
  const reason = [
    status.providerUntil ? "Provider backoff until " + stamp(status.providerUntil) : "",
    status.binding.length ? "Local quota blocked · " + status.binding.join(", ") : "",
    status.admissibleAt === null ? "Too large for one minute" :
      status.admissibleAt > status.now ? "Earliest retry " + stamp(status.admissibleAt) : "",
  ].filter(Boolean);
  return [...reason, "Shared units remaining · " + left + ". Rechecked at download."].join(". ");
}

/** Cost and saved coverage for one plan, from the shared service. Never requests weather. */
export function weatherQuote(doc: Document, service: Pick<WeatherService, "now" | "quote">, mayDownload: () => boolean) {
  const { now } = service;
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
  let newest = 0;
  function reset() {
    pending?.abort();
    clearTimeout(timer);
    panel.hidden = pair.hidden = true;
    select.replaceChildren();
  }
  /** Resolves with the server's cost, or undefined when it cannot be shown. */
  async function show(plan: WeatherRequest, requested?: number): Promise<Cost | undefined> {
    reset();
    pending = new AbortController();
    const signal = pending.signal;
    const { points, currents } = plan;
    panel.hidden = false;
    title.textContent = "Checking stored forecasts…";
    layers.textContent = status.textContent = budget.textContent = "";
    select.parentElement!.hidden = true;
    try {
      const { cost, coverage: match, budget: allowance } = await service.quote(plan, signal);
      if (signal.aborted) return;
      newest = Math.max(0, ...match.matches.filter(hit => !hit.projected).map(hit => hit.retrieved));
      layers.textContent = [points.length + " points", "5-day wind, direction, experimental gusts, waves and period",
      currents && "currents", !cost.omitted && ("Wind ensemble " + (cost.ensemble ? "on" : "off") + " (+" + points.length * 8 + " units when on)"), cost.replay && "separate 2-day pair",
      cost.omitted && "Ensemble omitted to stay below the minute cap"].filter(Boolean).join(" · ");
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
          hit && "Latest usable sample " + stamp(hit.horizon) + ". Hourly coverage checked during planning.", match.unavailable && "Forecast storage on the SailboatOS computer unavailable."].filter(Boolean).join(" ");
        pair.hidden = !mayDownload() || !hit?.pairUntil || now() >= hit.pairUntil;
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
      budget.textContent = budgetText(allowance);
      return cost;
    } catch (error) {
      if (signal.aborted) return;
      title.textContent = "Saved weather Unknown";
      status.textContent = error instanceof Error ? error.message : "";
    }
  }
  reset();
  return { panel, pair, show, reset, selection: () => select.value || undefined,
    /** Newest matching forecast shown with the cost, so a newer one from another device is not bought twice. */
    newest: () => newest };
}
