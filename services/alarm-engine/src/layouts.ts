import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadLayout, type Layout } from "@sailboat/layout";

export type LayoutHistoryItem = { id: string; savedAt: string };

export type LayoutRead = {
  layout: Layout | null;
  invalid: boolean;
  history: LayoutHistoryItem[];
};

export function createLayoutStore(directory: string) {
  return {
    read(): LayoutRead {
      mkdirSync(directory, { recursive: true });
      const history = listHistory(directory);
      let raw: string;
      try {
        raw = readFileSync(join(directory, "current.json"), "utf8");
      } catch {
        return { layout: null, invalid: false, history };
      }
      try {
        const loaded = loadLayout(JSON.parse(raw));
        if (loaded.fallback) return { layout: null, invalid: true, history };
        return { layout: loaded.layout, invalid: false, history };
      } catch {
        return { layout: null, invalid: true, history };
      }
    },
    write(layout: Layout): void {
      mkdirSync(directory, { recursive: true });
      const currentPath = join(directory, "current.json");
      try {
        const previous = readFileSync(currentPath, "utf8");
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        writeFileSync(join(directory, `${stamp}.json`), previous);
      } catch {
        // The first save has no previous file to keep.
      }
      writeFileSync(currentPath, JSON.stringify(layout, null, 2));
      trimHistory(directory);
    },
    rollback(id: string): Layout | null {
      if (!/^[0-9T-]+$/.test(id)) return null;
      const path = join(directory, `${id}.json`);
      let raw: string;
      try {
        raw = readFileSync(path, "utf8");
      } catch {
        return null;
      }
      const loaded = loadLayout(JSON.parse(raw));
      if (loaded.fallback) return null;
      this.write(loaded.layout);
      return loaded.layout;
    },
  };
}

function listHistory(directory: string): LayoutHistoryItem[] {
  let names: string[] = [];
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".json") && name !== "current.json")
    .sort()
    .reverse()
    .slice(0, 20)
    .map((name) => {
      const id = name.replace(/\.json$/, "");
      return { id, savedAt: id.replace(/-/g, ":").replace("T", "T") };
    });
}

function trimHistory(directory: string): void {
  const names = readdirSync(directory)
    .filter((name) => name.endsWith(".json") && name !== "current.json")
    .sort();
  while (names.length > 20) {
    const oldest = names.shift();
    if (!oldest) break;
    try {
      unlinkSync(join(directory, oldest));
    } catch {
      break;
    }
  }
}
