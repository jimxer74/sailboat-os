import { corridor, nearbyPoints, PointConflict, type Corridor } from "./voyage-corridor";
import type { Point } from "./ionian-forecast";
import { position } from "./voyage-manoeuvres";
import { picker, places } from "./voyage-picker";
export { projection } from "./voyage-picker";

export function coordinatePair(text: string) {
  const match = text.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)$/);
  if (!match) return;
  const latitude = Number(match[1]), longitude = Number(match[2]);
  if (Math.abs(latitude) <= 80 && Math.abs(longitude) <= 180) return { latitude, longitude };
}

export function endpointView(doc: Document, invalidate: () => void, apply: (grid?: Corridor) => void) {
  const panel = doc.createElement("fieldset");
  panel.className = "voyage-endpoints";
  panel.innerHTML = `<legend>1 · Passage points</legend>
    <div class="trip-mode" role="group" aria-label="Passage type">
      <button type="button" class="new-trip">New custom passage</button>
      <button type="button" class="resume-trip" hidden>Back to my passage</button>
      <button type="button" class="demo-trip">Preveza → Corfu demo</button>
      <p class="trip-mode-note"></p>
    </div>
    <div class="endpoint-layout">
      <details open class="endpoint-map"><summary>Choose points on the map</summary>
        <div class="pick-target" role="group" aria-label="Point to set"></div>
        <p class="pick-hint" aria-live="polite"></p>
        <div class="picker-tools">
          <button type="button" class="zoom-in" aria-label="Zoom in">+</button>
          <button type="button" class="zoom-out" aria-label="Zoom out">−</button>
          <button type="button" class="map-reset">Fit passage</button>
        </div>
        <svg viewBox="0 0 410 405" role="img" aria-label="North-up endpoint picker with land outlines"></svg>
        <p class="map-info"></p>
        <p>Choose the point to set. Drag to pan, zoom with the buttons or mouse wheel, and tap to place a point.</p>
        <label>Find coordinates or a local place<input class="place-search" type="search" placeholder="e.g. 39.20, 20.10"></label>
        <div class="place-list"></div>
        <small>Ionian land © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · ODbL 1.0 · Other areas use Natural Earth</small>
      </details>
      <div class="endpoint-entry">
        <div class="endpoint-pair"></div>
        <button class="add-via" type="button">+ Add waypoint</button>
        <p>Paste a latitude, longitude pair into either field. Negative south and west. Allow 0.1 NM between points and 300 NM total, within 80° latitude. Up to two waypoints, passed in order.</p>
        <label class="shore-margin">Shore margin (NM) <input name="shore-margin" type="number" value="0" min="0" max="2" step="any"></label>
        <p>For custom passages only. Zero checks for land crossings without extra clearance. Applies to every leg and point.</p>
        <div class="endpoint-actions">
          <button type="button" class="apply-trip">Plan these points</button>
          <button type="button" class="swap-trip">Swap A and B</button>
        </div>
        <p role="status"></p>
        <div class="point-choices"></div>
        <p class="trip-preview" aria-live="polite"></p>
        <button type="button" class="see-options" hidden>Compare route options ↓</button>
        <a class="navily" href="https://www.navily.com/" target="_blank" rel="noopener noreferrer">Check destinations on Navily ↗</a>
      </div>
    </div>`;
  const inputs = panel.querySelector(".endpoint-pair")!;
  const targets = panel.querySelector(".pick-target")!;
  const add = panel.querySelector<HTMLButtonElement>(".add-via")!;
  const status = panel.querySelector("p[role]")!;
  const defaults = [position(0, 4), position(12, 4)];
  let active = 1;
  let ready = false;
  let custom = false;
  let stash: { points: Point[]; margin: string } | undefined;
  const hint = panel.querySelector(".pick-hint")!;
  const nameOf = (i: number, count: number) => !i ? "A · Departure" : i === count - 1 ? "B · Arrival" : "Waypoint " + i;
  function syncMode() {
    panel.querySelector(".trip-mode-note")!.textContent = custom ?
      "Custom passage · Your points. The demo stays one tap away and keeps your points." :
      "Built-in Preveza → Corfu demo · Choose New custom passage to enter your own points.";
    panel.querySelector<HTMLButtonElement>(".demo-trip")!.setAttribute("aria-pressed", String(!custom));
    panel.querySelector<HTMLButtonElement>(".resume-trip")!.hidden = custom || !stash;
  }
  function read() {
    return Array.from(inputs.children, row => {
      const [lat, lon] = row.querySelectorAll("input");
      return { latitude: lat.value.trim() ? Number(lat.value) : NaN, longitude: lon.value.trim() ? Number(lon.value) : NaN };
    });
  }
  function select(index: number) {
    active = index;
    targets.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === active)));
    hint.textContent = "Setting " + nameOf(active, inputs.childElementCount) + " · Tap the map or edit its coordinates.";
    if (ready) map.draw();
  }
  function populate(points: Point[], focus: number) {
    targets.replaceChildren();
    inputs.replaceChildren();
    points.forEach((point, i) => {
      const end = i === points.length - 1;
      const label = !i ? "Departure" : end ? "Arrival" : "Waypoint " + i;
      const id = !i ? 0 : end ? 1 : i + 1;
      const name = nameOf(i, points.length);
      const row = doc.createElement("div");
      row.innerHTML = `<b>${name}</b>
        <label>Latitude<input aria-label="${label} latitude" name="lat-${id}" type="number" step="any"></label>
        <label>Longitude<input aria-label="${label} longitude" name="lon-${id}" type="number" step="any"></label>`;
      const [lat, lon] = row.querySelectorAll("input");
      lat.value = Number.isFinite(point.latitude) ? String(+point.latitude.toFixed(7)) : "";
      lon.value = Number.isFinite(point.longitude) ? String(+point.longitude.toFixed(7)) : "";
      if (i && !end) {
        const remove = doc.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove " + label.toLowerCase();
        remove.addEventListener("click", () => {
          populate(read().filter((_, j) => i !== j), points.length - 2);
          change();
        });
        row.append(remove);
      }
      row.addEventListener("paste", event => {
        const pair = coordinatePair(event.clipboardData?.getData("text") ?? "");
        if (!pair) return;
        event.preventDefault();
        lat.value = String(pair.latitude);
        lon.value = String(pair.longitude);
        select(!i && !inputs.children[1].querySelector("input")!.value ? 1 : i);
        change();
        map.showPoints();
      });
      inputs.append(row);
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = "Set " + name;
      button.addEventListener("click", () => {
        if (i !== active && inputs.querySelector("[aria-invalid]")) clearIssue();
        select(i);
      });
      targets.append(button);
    });
    add.disabled = points.length >= 4;
    select(focus);
  }
  populate(defaults, 1);
  let offered: { index: number; points: Point[] } | undefined;
  // Map letters and the matching buttons share one path, so both apply exactly the same coordinates.
  function useChoice(point: Point) {
    if (!offered) return;
    const fields = inputs.children[offered.index].querySelectorAll("input");
    fields[0].value = String(point.latitude);
    fields[1].value = String(point.longitude);
    change();
    map.showPoints();
    panel.querySelector<HTMLButtonElement>(".apply-trip")!.focus();
  }
  const map = picker(panel, read, p => {
    if (offered?.points.includes(p)) return useChoice(p);
    const [lat, lon] = inputs.children[active].querySelectorAll("input");
    lat.value = p.latitude.toFixed(5);
    lon.value = p.longitude.toFixed(5);
    if (!active && !inputs.children[1].querySelector("input")!.value) select(1);
    change();
  }, () => active);
  ready = true;
  const choices = panel.querySelector(".point-choices")!;
  function clearIssue() {
    offered = undefined;
    choices.replaceChildren();
    inputs.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
    map.highlight();
  }
  async function showIssue(error: PointConflict) {
    const index = error.index;
    select(index);
    panel.querySelector("details")!.open = true;
    const fields = inputs.children[index].querySelectorAll("input");
    fields.forEach(input => input.setAttribute("aria-invalid", "true"));
    map.highlight(index);
    const alternatives = await nearbyPoints(read(), error, Number(margin.value));
    if (!alternatives.length) {
      status.textContent += " No sampled alternative within 4 NM meets the point checks. Choose another location on the map.";
      return;
    }
    offered = { index, points: alternatives.map(c => c.point) };
    map.highlight(index, offered.points, alternatives.at(-1)!.nm);
    const hint = doc.createElement("p");
    hint.textContent = "Nearby points pass the map and margin checks. Depth and access are unchecked. Tap a letter on the map or use a button to replace the highlighted point, then plan again.";
    choices.append(hint);
    alternatives.forEach(({ point, nm, bearing }, i) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = `Use ${String.fromCharCode(88 + i)} · ${nm} NM at ${bearing}° · ${point.latitude}, ${point.longitude}`;
      button.addEventListener("click", () => {
        if (choices.contains(button)) useChoice(point);
      });
      choices.append(button);
    });
  }
  function change() {
    custom = true;
    syncMode();
    clearIssue();
    invalidate();
    status.textContent = "Points changed. Choose Plan these points to search.";
    map.draw();
  }
  const margin = panel.querySelector<HTMLInputElement>("[name=shore-margin]")!;
  margin.addEventListener("input", change);
  inputs.addEventListener("input", change);
  panel.querySelector(".new-trip")!.addEventListener("click", () => {
    stash = undefined;
    const empty = { latitude: NaN, longitude: NaN };
    populate([empty, empty], 0);
    panel.querySelector("details")!.open = true;
    map.refreshArea();
    search.value = "";
    matches();
    change();
  });
  add.addEventListener("click", () => {
    const points = read();
    points.splice(-1, 0, { latitude: NaN, longitude: NaN });
    populate(points, points.length - 2);
    change();
  });
  const search = panel.querySelector<HTMLInputElement>(".place-search")!;
  function matches() {
    const list = panel.querySelector(".place-list")!;
    list.replaceChildren();
    const term = search.value.toLowerCase().trim();
    if (!term) return;
    const pair = coordinatePair(term);
    const results = pair ? [{ ...pair, name: "Use " + pair.latitude + ", " + pair.longitude }] :
      places.filter((p, i) => (p.name + (i >= 2 ? " Corfu" : "")).toLowerCase().includes(term));
    for (const place of results) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = place.name;
      button.addEventListener("click", () => {
        const points = read();
        points[active] = place;
        populate(points, !active && !Number.isFinite(points[1].latitude) ? 1 : active);
        map.center(place);
        change();
      });
      list.append(button);
    }
    if (!list.childElementCount) list.textContent = "No local match. Enter coordinates or use the map.";
  }
  search.addEventListener("input", matches);
  matches();
  panel.querySelector(".map-reset")!.addEventListener("click", map.showPoints);
  async function plan() {
    clearIssue();
    invalidate();
    panel.disabled = true;
    status.textContent = "Checking coastline…";
    custom = true;
    syncMode();
    try {
      const points = read();
      const missing = points.findIndex(p => !Number.isFinite(p.latitude + p.longitude));
      if (missing >= 0) {
        select(missing);
        throw Error("Enter both coordinates for " + (missing === 0 ? "departure" : missing === points.length - 1 ? "arrival" : "waypoint " + missing) + ".");
      }
      const grid = await corridor(points[0], points.at(-1)!, points.slice(1, -1), margin.value.trim() ? Number(margin.value) : NaN);
      map.fit(grid);
      status.textContent = `${grid.miles.toFixed(1)} NM ${grid.stops.length ? "via waypoints" : "direct"} · ${grid.gates.length > grid.stops.length ? "Wider detour around mapped land." : "Mapped land check."} · ${grid.clearance} NM shore margin`;
      apply(grid);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not load coastline.";
      if (error instanceof PointConflict) {
        try { await showIssue(error); }
        catch { status.textContent += " Nearby point search unavailable. Pick another point on the map."; }
      }
    } finally { panel.disabled = false; }
  }
  panel.querySelector(".apply-trip")!.addEventListener("click", plan);
  panel.querySelector(".swap-trip")!.addEventListener("click", () => {
    const reversed = read().reverse();
    populate(reversed, reversed.length - 1);
    map.draw();
    void plan();
  });
  panel.querySelector(".demo-trip")!.addEventListener("click", () => {
    // Keep the skipper's own points so switching back restores them unchanged.
    if (custom) stash = { points: read(), margin: margin.value };
    custom = false;
    syncMode();
    clearIssue();
    populate(defaults, 1);
    margin.value = "0";
    map.fit();
    status.textContent = "";
    apply();
  });
  panel.querySelector(".resume-trip")!.addEventListener("click", () => {
    if (!stash) return;
    const { points, margin: kept } = stash;
    populate(points, points.length - 1);
    margin.value = kept;
    change();
    map.showPoints();
    status.textContent = "Your points are restored. Choose Plan these points to search.";
    panel.querySelector<HTMLButtonElement>(".apply-trip")!.focus();
  });
  syncMode();
  const jump = panel.querySelector<HTMLButtonElement>(".see-options")!;
  jump.addEventListener("click", () => panel.parentElement?.querySelector(".planner-status")?.scrollIntoView({ block: "center" }));
  return Object.assign(panel, { points: read, tracks: map.tracks, isCustom: () => custom, preview(path: Point[] = [], text = "") {
    map.preview(path);
    panel.querySelector(".trip-preview")!.textContent = text;
    jump.hidden = !path.length;
  } });
}
