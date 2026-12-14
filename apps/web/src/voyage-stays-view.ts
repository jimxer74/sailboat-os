import { cacheAge, downloadBatch, hour, parseBatch, type Forecast } from "./ionian-forecast";
import { stays, stayHours } from "./voyage-stays";

const stamp = (t: number) => new Date(t).toISOString().slice(0, 16);
const utc = (t: number) => stamp(t).replace("T", " ");
const key = "sailboat-corfu-stay-weather-v1";
const picks = "sailboat-corfu-stays-v1";
type Store = Pick<Storage, "getItem" | "setItem">;
type Rows = ReturnType<typeof stayHours>;

function peak(rows: Rows, field: "wind" | "waves", detailed = false) {
  const row = rows.filter(r => r[field] != null).sort((a, b) => b[field]! - a[field]!)[0];
  if (!row) return "Missing";
  const direction = field === "wind" ? row.windFrom : row.waveFrom;
  const value = row[field]!.toFixed(1) + (field === "wind" ? " kn" : " m");
  return value + (row[field] ? " " + (direction ?? "?") : "") + (detailed ? " · " + utc(row.time).slice(5) : "");
}

function comparison(samples: Rows[]) {
  if (!samples.some(rows => rows.length)) return "";
  return `<table><caption>Overnight comparison · Regional peaks</caption>
    <thead><tr><th>Stay</th><th>Wind</th><th>Waves</th><th>Flagged</th></tr></thead>
    <tbody>${samples.map((rows, i) => {
      const count = rows.filter(r => r.review.length).length;
      const flags = stays[i].sectors ? count + "/" + rows.length : "N/A";
      return `<tr><th>${stays[i].id === "gouvia" ? "Gouvia" : stays[i].name.split(" · ")[0].replace("Ormos ", "")}</th>
        <td>${peak(rows, "wind")}</td><td>${peak(rows, "waves")}</td>
        <td>${rows.some(r => r.gap) ? "Gaps" : flags}</td></tr>`;
    }).join("")}</tbody></table>`;
}

function outlook(rows: ReturnType<typeof stayHours>, bay: boolean) {
  if (!rows.length) return "";
  const reading = (value: number | null | undefined, from?: string) =>
    value == null ? "Missing" : value.toFixed(1) + (value ? " " + (from ?? "?") : "");
  const gaps = rows.filter(r => r.gap).length;
  const matches = rows.filter(r => r.review.length);
  const first = matches[0];
  const review = !bay ? "Berth exposure unknown" : first ?
    `Review ${matches.length} of ${rows.length} samples · First ${first.review.join(" and ")} from an open sector at ${utc(first.time).slice(5)} UTC` :
    gaps ? "Exposure unresolved." : "No flagged directions. Other exposure possible.";
  return `<p class="stay-notice">${gaps ? "Incomplete · " + gaps + " samples with gaps. " : ""}${review}</p>
    <p>Peak wind · ${peak(rows, "wind", true)}<br>Peak waves · ${peak(rows, "waves", true)}</p>
    <details><summary>Hourly conditions · UTC</summary>
      <table><thead><tr><th>Date / hour</th><th>Wind kn</th><th>Waves m</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th>${utc(r.time).slice(5, 13)}</th>
        <td>${reading(r.wind, r.windFrom)}${r.review.includes("wind") ? " ⚑" : ""}</td>
        <td>${reading(r.waves, r.waveFrom)}${r.review.includes("waves") ? " ⚑" : ""}</td></tr>`).join("")}</tbody></table>
      <small>⚑ Direction to review · ? Direction missing</small></details>`;
}

export function staysView(doc: Document, request = fetch, now = Date.now, store?: Store) {
  const panel = doc.createElement("details");
  panel.className = "voyage-stays";
  panel.innerHTML = `<summary>Where to stay in Corfu · 2 anchorages & 1 marina</summary>
    <p class="stay-choice" role="status"></p>
    <p>Compare a possible overnight stay. Your choices do not move the route endpoint. Approximate locations only. Never use for navigation.</p>
    <div class="stay-inputs">
      <label>Arrival UTC<input type="datetime-local" name="stay-time"></label>
      <label>Stay (hours)<input type="number" min="1" max="24" value="12" name="stay-hours"></label>
    </div>
    <button type="button" class="stay-eta" disabled>Choose a forecast route to copy its ETA</button>
    <button type="button" class="stay-refresh">Refresh stay forecasts</button>
    <p class="stay-state" role="status"></p>
    <div class="stay-comparison"></div>
    <p>Regional sea forecasts can be identical across sites. Wind and waves are shown by direction of origin. Flags highlight broad open sectors even in light conditions. Local shelter, gusts, holding, depths, restrictions and berth availability remain unverified.</p>
    <div class="stay-list"></div>
    <small>Refresh sends these three fixed locations to <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · DWD ICON Global wind and GWAM significant waves · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · Non-commercial bench use.</small>`;
  const arrival = panel.querySelector<HTMLInputElement>("[name=stay-time]")!;
  const duration = panel.querySelector<HTMLInputElement>("[name=stay-hours]")!;
  const copy = panel.querySelector<HTMLButtonElement>(".stay-eta")!;
  const refresh = panel.querySelector<HTMLButtonElement>(".stay-refresh")!;
  const state = panel.querySelector(".stay-state")!;
  const summary = panel.querySelector(".stay-choice")!;
  const list = panel.querySelector(".stay-list")!;
  arrival.value = stamp(Math.floor(now() / (24 * hour)) * 24 * hour + 42 * hour);
  let batch: Forecast[] | undefined;
  let eta: number | undefined;
  let message = "";
  let choices = ["", ""];
  let expiry: number | undefined;
  try {
    store ??= doc.defaultView?.localStorage;
    const saved = JSON.parse(store?.getItem(picks) ?? "null");
    if (Array.isArray(saved) && saved.length === 2 && saved.every(id => id === "" || stays.some(p => p.id === id)) &&
        (!saved[0] || saved[0] !== saved[1])) choices = saved;
    const raw = store?.getItem(key);
    if (raw) batch = parseBatch(JSON.parse(raw), stays, true, 3);
  } catch { message = "Local data unavailable. "; }

  const cards = stays.map(place => {
    const card = doc.createElement("article");
    const link = (url: string, label: string) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
    card.innerHTML = `<small>${place.sectors ? "Anchorage" : "Marina"}</small><h2>${place.name}</h2>
      <p>${place.sectors ? "Review wind and waves from " + place.sectors.join(" · ") : "Check berth and approach with the marina."}</p>
      <div class="stay-outlook"></div>
      <nav>${link("https://www.navily.com/" + place.navily, "Navily")}
      ${link("https://www.google.com/maps/search/?api=1&query=" + place.latitude + "%2C" + place.longitude, "Google Maps")}
      ${link(place.source, place.sectors ? "Bay guide" : "Marina office")}</nav>`;
    for (const [index, label] of ["First choice", "Backup"].entries()) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        const other = 1 - index;
        if (choices[other] === place.id) choices[other] = choices[index];
        choices[index] = choices[index] === place.id ? "" : place.id;
        let saved = false;
        try { store?.setItem(picks, JSON.stringify(choices)); saved = !!store; } catch { /* Session only. */ }
        selection(saved ? "Saved locally." : "Session only.");
      });
      card.append(button);
    }
    list.append(card);
    return card;
  });
  function selection(note = "") {
    const names = choices.map(id => stays.find(p => p.id === id)?.name ?? "Undecided");
    summary.textContent = `First choice · ${names[0]} · Backup · ${names[1]} ${note}`;
    cards.forEach((card, i) => card.querySelectorAll("button").forEach((button, j) =>
      button.setAttribute("aria-pressed", String(choices[j] === stays[i].id))));
  }
  function render() {
    doc.defaultView?.clearTimeout(expiry);
    const start = Date.parse(arrival.value + "Z");
    const length = Number(duration.value);
    const time = now();
    const retrieved = batch?.[0].retrieved;
    const invalid = !Number.isFinite(start) || start < time || !Number.isInteger(length) || length < 1 || length > 24;
    const fresh = retrieved !== undefined && time >= retrieved && time < retrieved + cacheAge;
    state.textContent = message + (invalid ? "Choose a future arrival and 1–24 whole hours." :
      !fresh ? (batch ? "Stay forecast expired. Refresh to compare." : "Refresh for a three-day forecast.") :
      `Downloaded ${utc(retrieved)} UTC · Stay ends ${utc(start + length * hour)} UTC. Hourly samples bracket your stay.`);
    const samples = stays.map((place, i) => batch && fresh && !invalid ? stayHours(place, batch[i], start, length, time) : []);
    panel.querySelector(".stay-comparison")!.innerHTML = comparison(samples);
    cards.forEach((card, i) => {
      const rows = samples[i];
      card.querySelector(".stay-outlook")!.innerHTML = outlook(rows, !!stays[i].sectors);
    });
    if (fresh && !invalid) {
      expiry = doc.defaultView?.setTimeout(render, Math.min(start + 1, retrieved + cacheAge) - time);
      (expiry as unknown as { unref?: () => void } | undefined)?.unref?.();
    }
  }
  copy.addEventListener("click", () => {
    if (eta === undefined) return;
    arrival.value = stamp(eta);
    render();
  });
  arrival.addEventListener("input", render);
  duration.addEventListener("input", render);
  refresh.addEventListener("click", async () => {
    refresh.disabled = true;
    message = "Refreshing… ";
    render();
    try {
      const result = await downloadBatch(stays, request, now, true, false, false, 3);
      batch = result.forecasts;
      message = "Session only. ";
      try {
        if (store) { store.setItem(key, result.serialized); message = ""; }
      } catch { /* Preserve the previous local snapshot. */ }
    } catch { message = "Refresh failed. "; }
    refresh.disabled = false;
    render();
  });
  selection();
  render();
  return { panel, setETA(time?: number) {
    eta = time;
    copy.disabled = time === undefined;
    copy.textContent = time === undefined ? "Choose a forecast route to copy its ETA" : "Copy route ETA · " + utc(time) + " UTC";
  } };
}
