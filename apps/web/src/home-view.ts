import type { LauncherItem } from "./home";

export function renderHome(items: readonly LauncherItem[]): HTMLElement {
  const root = document.createElement("div");
  root.className = "home";
  const grid = document.createElement("div");
  grid.className = "home-grid";
  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "home-tile";
    button.dataset.page = item.id;
    button.append(pageIcon(item.icon), tileLabel(item.name));
    grid.append(button);
  }
  root.append(grid);
  return root;
}

function tileLabel(name: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = name;
  return span;
}

function pageIcon(icon: string): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "32");
  svg.setAttribute("height", "32");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", iconPath(icon));
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.8");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("stroke-linecap", "round");
  svg.append(path);
  return svg;
}

function iconPath(icon: string): string {
  switch (icon) {
    case "wind":
      return "M4 8h10a3 3 0 1 0-3-3M4 12h14a3 3 0 1 1-3 3M4 16h7";
    case "alarm":
      return "M12 7v5l3 2M6 5 4 3M18 5l2-2M5 19a7 7 0 1 0 14 0 7 7 0 0 0-14 0";
    case "anchor":
      return "M12 4v14M8 8h8M12 18a6 6 0 0 1-6-6M12 18a6 6 0 0 0 6-6";
    case "map":
      return "M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2V6zM9 4v14M15 6v14";
    case "engine":
      return "M4 14h4l2-6h8v8h-3M10 16H6M14 8v8";
    case "voyage":
      return "M12 3v12H4L12 3zM15 7l5 8h-5zM2 18h20l-4 3H6z";
    case "watch":
      return "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z";
    case "health":
      return "M3 12h4l2-6 4 12 2-6h6";
    case "log":
      return "M7 4h10v16H7zM10 8h4M10 12h4M10 16h3";
    default:
      return "M4 10l8-6 8 6v9H4v-9z";
  }
}
