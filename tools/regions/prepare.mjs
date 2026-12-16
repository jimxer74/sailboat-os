#!/usr/bin/env node
/**
 * Region prepare — capability report for extending SailboatOS to a new area.
 *
 * Usage:
 *   node tools/regions/prepare.mjs tools/regions/greece-aegean.json
 *   npm run region:prepare -- tools/regions/greece-aegean.json
 *
 * Checks: coast coverage (Codex index), installed charts, optional weather probe,
 * writes a report and prints build-pack commands. Does not run GDAL/tippecanoe
 * (those stay on a fat shore machine via tools/regions/build-charts.sh).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function loadRegionManifest(file) {
  const raw = readFileSync(file, "utf8");
  const json = JSON.parse(raw);
  if (!json || json.version !== 1 || !json.id || !Array.isArray(json.packs)) {
    throw new Error("Invalid region manifest (need version 1, id, packs)");
  }
  return json;
}

export function bboxInside(outer, inner) {
  return outer.west <= inner[0] && outer.south <= inner[1]
    && outer.east >= inner[2] && outer.north >= inner[3];
}

export async function checkCoast(manifest, regions) {
  const bbox = manifest.bbox;
  const covering = regions.filter(r => bboxInside(r, bbox));
  const samples = [];
  for (const pack of manifest.packs) {
    const mid = {
      latitude: (pack.bbox[1] + pack.bbox[3]) / 2,
      longitude: (pack.bbox[0] + pack.bbox[2]) / 2,
    };
    samples.push({ pack: pack.id, mid, inRegion: covering.length > 0 });
  }
  return {
    ok: covering.length > 0,
    regions: covering.map(r => r.name),
    declared: manifest.coast?.status || "unknown",
    samples,
  };
}

export async function loadCoastRings(coastlineFn, point) {
  try {
    const rings = await coastlineFn({ mid: point, radius: 0.25, scale: 1 });
    return { ok: true, rings: rings.length };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function chartStatus(manifest, chartsDir) {
  return manifest.packs.map(pack => {
    const dir = path.join(chartsDir, pack.id);
    const artifact = path.join(chartsDir, "artifacts", `${pack.id}.zip`);
    const installed = existsSync(path.join(dir, "manifest.json"));
    const packaged = existsSync(artifact);
    return {
      id: pack.id,
      name: pack.name,
      bbox: pack.bbox,
      installed,
      packaged,
      buildCmd: `OSM_PBF="$OSM_PBF" tools/charts/build-pack.sh ${pack.id} ${pack.bbox.join(" ")} ${manifest.maxzoom || 14}`,
      packageCmd: `npm run charts:package -- data/charts/${pack.id} --out data/charts/artifacts`,
    };
  });
}

export async function probeWeather(samples, fetchImpl = fetch) {
  const results = [];
  for (const sample of samples || []) {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(sample.latitude));
    url.searchParams.set("longitude", String(sample.longitude));
    url.searchParams.set("hourly", "wind_speed_10m,wind_direction_10m");
    url.searchParams.set("forecast_days", "2");
    url.searchParams.set("wind_speed_unit", "kn");
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) {
        results.push({ ...sample, ok: false, error: `HTTP ${response.status}` });
        continue;
      }
      const json = await response.json();
      const hours = json?.hourly?.wind_speed_10m?.length ?? 0;
      results.push({ ...sample, ok: hours > 0, hours });
    } catch (error) {
      results.push({
        ...sample,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

export function buildReport(manifest, { coast, charts, weather, rings }) {
  const lines = [
    `# Region prepare — ${manifest.name}`,
    "",
    `Id: \`${manifest.id}\``,
    `Bbox: [${manifest.bbox.join(", ")}]`,
    `Generated: ${new Date().toISOString()}`,
    "",
    "## Routing / coast",
    "",
    coast.ok
      ? `- Covered by detailed region(s): **${coast.regions.join(", ")}**`
      : "- **Not covered** by a detailed voyage-coast region — ask Codex before relying on land checks.",
    `- Manifest coast status: \`${coast.declared}\``,
  ];
  if (rings?.length) {
    lines.push("", "Sample coastline loads:");
    for (const row of rings) {
      lines.push(row.ok
        ? `- ${row.pack}: ${row.rings} rings near pack centre`
        : `- ${row.pack}: FAILED — ${row.error}`);
    }
  }
  lines.push("", "## Chart packs", "");
  for (const pack of charts) {
    lines.push(
      `### ${pack.name} (\`${pack.id}\`)`,
      `- Installed: ${pack.installed ? "yes" : "no"}`,
      `- Artifact zip: ${pack.packaged ? "yes" : "no"}`,
      `- Build: \`${pack.buildCmd}\``,
      `- Package: \`${pack.packageCmd}\``,
      "",
    );
  }
  lines.push("## Weather probe", "");
  if (!weather?.length) {
    lines.push("- Skipped.");
  } else {
    for (const w of weather) {
      lines.push(w.ok
        ? `- ${w.name}: OK (${w.hours} hourly wind samples)`
        : `- ${w.name}: FAIL — ${w.error || "no data"}`);
    }
  }
  lines.push(
    "",
    "## Next steps",
    "",
    "1. On a fat Linux/macOS machine with GDAL, tippecanoe, osmium, pmtiles:",
    "   `OSM_PBF=/path/to/greece-latest.osm.pbf tools/regions/build-charts.sh tools/regions/greece-aegean.json`",
    "2. Copy `data/charts/artifacts/*.zip` to the boat (or build there).",
    "3. Merge sha256 from each `*.catalog.json` into `tools/charts/catalog.json`.",
    "4. Boat: Charts → Download (or Install from inbox).",
    "5. Routing already uses Mediterranean coast — no app rebuild required for land checks in this bbox.",
    "",
    "Never use for navigation.",
    "",
  );
  return lines.join("\n");
}

async function main(argv) {
  const file = path.resolve(argv[0] || path.join(root, "tools/regions/greece-aegean.json"));
  const skipWeather = argv.includes("--skip-weather");
  const manifest = loadRegionManifest(file);
  const chartsDir = process.env.CHARTS_DIR || path.join(root, "data/charts");

  const { regions } = await import(pathToFileURL(path.join(root, "apps/web/src/voyage-coast-index.ts")).href);
  const { coastline } = await import(pathToFileURL(path.join(root, "apps/web/src/voyage-corridor.ts")).href);

  const coast = await checkCoast(manifest, regions);
  const charts = chartStatus(manifest, chartsDir);
  const rings = [];
  for (const pack of manifest.packs) {
    const mid = {
      latitude: (pack.bbox[1] + pack.bbox[3]) / 2,
      longitude: (pack.bbox[0] + pack.bbox[2]) / 2,
    };
    rings.push({ pack: pack.id, ...await loadCoastRings(coastline, mid) });
  }
  const weather = skipWeather ? [] : await probeWeather(manifest.weather?.samples || []);

  const report = buildReport(manifest, { coast, charts, weather, rings });
  const outDir = path.join(root, "tools/regions/out");
  mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${manifest.id}-report.md`);
  writeFileSync(outFile, report);
  console.log(report);
  console.log(`Wrote ${outFile}`);

  const missingCharts = charts.filter(c => !c.installed && !c.packaged);
  if (missingCharts.length) {
    console.log(`\n${missingCharts.length} chart pack(s) still need building on a GIS machine.`);
    process.exitCode = 0; // coast may be fine; chart gap is expected here
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
