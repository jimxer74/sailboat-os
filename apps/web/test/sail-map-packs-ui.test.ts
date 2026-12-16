import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { test } from "node:test";
import { formatProgress, openChartPacksPanel } from "../src/sail-map-packs-ui.ts";

async function flush() {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

test("chart packs panel lists installed and catalog entries", async () => {
  const { document: doc } = parseHTML("<!doctype html><html><body></body></html>");

  const fetchImpl = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/charts") || url.includes("/charts?")) {
      return new Response(JSON.stringify([{
        id: "ionian",
        name: "Ionian",
        bbox: [19, 38, 21, 40],
        maxzoom: 12,
        layers: ["base"],
        attribution: "© test",
        files: { base: "base.pmtiles" },
      }]), { status: 200 });
    }
    if (url.includes("/charts/catalog")) {
      return new Response(JSON.stringify({
        version: 1,
        updated: "2026-12-16",
        packs: [
          {
            id: "ionian",
            name: "Ionian",
            bbox: [19, 38, 21, 40],
            approxMb: 180,
            licence: "open",
            attribution: "©",
          },
          {
            id: "sicily",
            name: "Sicily",
            bbox: [12, 36, 16, 39],
            approxMb: 220,
            licence: "open",
            attribution: "©",
            downloadUrl: "/charts/artifacts/sicily.zip",
          },
          {
            id: "orphan",
            name: "Orphan",
            bbox: [1, 2, 3, 4],
            approxMb: 10,
            licence: "open",
            attribution: "©",
            downloadUrl: "",
          },
        ],
      }), { status: 200 });
    }
    if (url.includes("/charts/inbox")) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    return new Response("no", { status: 404 });
  };

  const dialog = openChartPacksPanel(doc as unknown as Document, { fetchImpl });
  assert.ok(dialog.hasAttribute("open") || (dialog as HTMLDialogElement).open);
  await flush();
  const text = dialog.textContent ?? "";
  assert.match(text, /Ionian/);
  assert.match(text, /Sicily/);
  assert.match(text, /Local boat artifact/);
  assert.match(text, /No URL yet/);
  assert.match(text, /Install from inbox/);
  assert.match(text, /Never use for navigation/);
  assert.match(text, /Not for navigation/);
});

test("chart packs panel flags catalog offline while showing installed packs", async () => {
  const { document: doc } = parseHTML("<!doctype html><html><body></body></html>");
  const fetchImpl = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/charts/catalog")) return new Response("down", { status: 503 });
    if (url.includes("/charts/inbox")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
    if (url.endsWith("/charts") || url.includes("/charts?")) {
      return new Response(JSON.stringify([{
        id: "ionian",
        name: "Ionian",
        bbox: [19, 38, 21, 40],
        maxzoom: 12,
        layers: ["base"],
        attribution: "©",
        files: { base: "base.pmtiles" },
      }]), { status: 200 });
    }
    return new Response("no", { status: 404 });
  };
  const dialog = openChartPacksPanel(doc as unknown as Document, { fetchImpl });
  await flush();
  const offline = dialog.querySelector(".chart-packs-offline") as HTMLElement;
  assert.equal(offline.hidden, false);
  assert.match(offline.textContent ?? "", /Catalog unreachable/);
  assert.match(dialog.textContent ?? "", /Ionian/);
  assert.match(dialog.textContent ?? "", /Catalog offline/);
});

test("formatProgress reports MB and percent when total is known", () => {
  assert.match(formatProgress(5 * 1024 * 1024, 10 * 1024 * 1024), /5\.0 \/ 10\.0 MB \(50%\)/);
  assert.match(formatProgress(1024 * 1024, 0), /1\.0 MB/);
});
