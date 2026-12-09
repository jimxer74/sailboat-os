import type { DeviceClass } from "@sailboat/layout";
import {
  evaluateAis,
  formatBearing,
  formatKnots,
  formatNm,
  formatTcpa,
  sortAisTracks,
  type AisContact,
  type AisLimits,
  type AisSortKey,
  type OwnShip,
} from "./ais";
import { readAisSort, writeAisSort } from "./ais-sort-pref";

const SORTS: { key: AisSortKey; label: string }[] = [
  { key: "tcpa", label: "TCPA" },
  { key: "cpa", label: "CPA" },
  { key: "range", label: "Range" },
  { key: "name", label: "Name" },
  { key: "sog", label: "SOG" },
];

export function aisBody(
  contacts: AisContact[],
  own: OwnShip,
  limits: AisLimits,
  now: number,
  device: DeviceClass,
): HTMLElement {
  const pref = readAisSort(device);
  const tracks = sortAisTracks(evaluateAis(contacts, own, limits, now), pref.key, pref.descending);
  const root = document.createElement("div");
  root.className = "ais";
  const sort = document.createElement("div");
  sort.className = "ais-sort";
  const menuButton = document.createElement("button");
  menuButton.type = "button";
  menuButton.className = "ais-sort-key";
  menuButton.setAttribute("aria-haspopup", "listbox");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.textContent = SORTS.find((item) => item.key === pref.key)?.label ?? "TCPA";
  const direction = document.createElement("button");
  direction.type = "button";
  direction.className = "ais-sort-dir";
  direction.setAttribute("aria-label", pref.descending ? "Descending" : "Ascending");
  direction.textContent = pref.descending ? "↓" : "↑";
  const menu = document.createElement("ul");
  menu.className = "ais-sort-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  for (const item of SORTS) {
    const option = document.createElement("li");
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "ais-sort-option";
    choice.textContent = item.label;
    choice.setAttribute("role", "option");
    choice.setAttribute("aria-selected", item.key === pref.key ? "true" : "false");
    choice.addEventListener("click", () => {
      writeAisSort(device, { key: item.key, descending: pref.descending });
      menu.hidden = true;
      menuButton.setAttribute("aria-expanded", "false");
      root.replaceWith(aisBody(contacts, own, limits, now, device));
    });
    option.append(choice);
    menu.append(option);
  }
  menuButton.addEventListener("click", () => {
    menu.hidden = !menu.hidden;
    menuButton.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
  });
  direction.addEventListener("click", () => {
    writeAisSort(device, { key: pref.key, descending: !pref.descending });
    root.replaceWith(aisBody(contacts, own, limits, now, device));
  });
  sort.append(menuButton, direction, menu);
  root.append(sort);
  if (tracks.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No AIS targets.";
    root.append(empty);
    return root;
  }
  const list = document.createElement("ul");
  list.className = "ais-list";
  for (const track of tracks) {
    const row = document.createElement("li");
    row.className = `ais-row${track.stale ? " is-stale" : ""}${track.approach === "none" ? "" : ` ais-${track.approach}`}`;
    row.append(
      cell("ais-name", track.label),
      cell("ais-range", `${formatNm(track.rangeM)} nm`),
      cell("ais-bearing", formatBearing(track.bearingRad)),
      cell("ais-cpa", `${formatNm(track.cpaM)} nm`),
      cell("ais-tcpa", formatTcpa(track.tcpaS)),
      cell("ais-sog", `${formatKnots(track.sogMps)} kn`),
      cell("ais-cog", formatBearing(track.cogRad)),
    );
    list.append(row);
  }
  root.append(list);
  return root;
}

function cell(className: string, text: string): HTMLElement {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}
