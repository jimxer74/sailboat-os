#!/usr/bin/env bash
# Build one offline chart pack for Sailboat OS.
#
# Usage: tools/charts/build-pack.sh <name> <minlon> <minlat> <maxlon> <maxlat> <maxzoom>
#
# Prerequisites:
#   curl, python3, gdal (gdal_translate, gdal_contour), tippecanoe, pmtiles
#   pmtiles: https://github.com/protomaps/go-pmtiles/releases
#
# The base map is extracted by bbox from the Protomaps daily build (HTTP ranges
# against that single archive, not openstreetmap.org tiles). Seamarks are an
# Overpass extract of OSM seamark:* tags. Contours are generated from the
# EMODnet Bathymetry 2024 DTM (CC BY 4.0). Nothing here is a navigation chart.
set -euo pipefail

if [[ $# -ne 6 ]]; then
  echo "Usage: $0 <name> <minlon> <minlat> <maxlon> <maxlat> <maxzoom>" >&2
  exit 2
fi

name="$1"
minlon="$2"
minlat="$3"
maxlon="$4"
maxlat="$5"
maxzoom="$6"

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/data/charts/$name"
work="$root/data/charts/.work-$name"
mkdir -p "$out" "$work"

for cmd in curl python3 gdal_translate gdal_contour tippecanoe pmtiles; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing $cmd. See README.md, Chart packs." >&2
    exit 1
  fi
done

if [[ ! -s "$out/base.pmtiles" ]]; then
  echo "Extracting Protomaps base ${minlon},${minlat},${maxlon},${maxlat} zoom ${maxzoom}"
  # A recent daily build listed at https://maps.protomaps.com/builds/. Override with PMTILES_BUILD.
  build_url="${PMTILES_BUILD:-https://build.protomaps.com/20261209.pmtiles}"
  pmtiles extract "$build_url" "$out/base.pmtiles" --bbox="$minlon,$minlat,$maxlon,$maxlat" --maxzoom="$maxzoom" --download-threads=8
fi

echo "Seamarks from a Geofabrik OSM extract (not a tile server)"
pbf="${OSM_PBF:-$work/region.osm.pbf}"
if [[ ! -s "$pbf" ]]; then
  curl -fL --retry 3 -o "$pbf" "https://download.geofabrik.de/europe/greece-latest.osm.pbf"
fi
osmium tags-filter "$pbf" n/seamark:type w/seamark:type -o "$work/seamarks.osm.pbf" --overwrite
osmium export "$work/seamarks.osm.pbf" -o "$work/seamarks.geojson" --overwrite -f geojson
python3 - "$work/seamarks.geojson" "$minlon" "$minlat" "$maxlon" "$maxlat" <<'PY'
import json, sys
path, minlon, minlat, maxlon, maxlat = sys.argv[1:]
minlon, minlat, maxlon, maxlat = map(float, (minlon, minlat, maxlon, maxlat))
data = json.load(open(path))
kept = []
for feature in data.get("features", []):
    props = feature.get("properties") or {}
    kind = None
    for key, value in props.items():
        if key == "seamark:type" or key.endswith("seamark:type"):
            kind = value
            break
    if not kind:
        continue
    geom = feature.get("geometry") or {}
    coords = geom.get("coordinates")
    if geom.get("type") == "Point" and isinstance(coords, list) and len(coords) >= 2:
        lon, lat = coords[0], coords[1]
    elif geom.get("type") == "LineString" and coords:
        lon, lat = coords[len(coords)//2][0], coords[len(coords)//2][1]
    else:
        continue
    if not (minlon <= lon <= maxlon and minlat <= lat <= maxlat):
        continue
    kept.append({
        "type": "Feature",
        "properties": {"kind": kind, "name": props.get("seamark:name") or props.get("name") or ""},
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
    })
json.dump({"type": "FeatureCollection", "features": kept}, open(path, "w"))
print(f"{len(kept)} seamarks")
PY
if [[ "$(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["features"]))' "$work/seamarks.geojson")" -gt 0 ]]; then
  tippecanoe -f -o "$out/seamarks.pmtiles" -l seamarks --maximum-zoom="$maxzoom" --drop-densest-as-needed "$work/seamarks.geojson"
else
  echo "No seamarks in this bbox. The pack will omit that layer." >&2
fi

echo "Contouring EMODnet Bathymetry 2024"
curl -fL --retry 3 -o "$work/bathy.nc" \
  "https://erddap.emodnet.eu/erddap/griddap/bathymetry_dtm_2024.nc?elevation%5B(${maxlat}):(${minlat})%5D%5B(${minlon}):(${maxlon})%5D"
gdal_contour -a elevation -fl -2 -5 -10 -20 -50 -100 -200 -500 "$work/bathy.nc" "$work/contours.geojson"
python3 - "$work/contours.geojson" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path))
for feature in data.get("features", []):
    props = feature.setdefault("properties", {})
    elev = props.get("elevation")
    if isinstance(elev, (int, float)) and elev < 0:
        props["elevation"] = abs(elev)
json.dump(data, open(path, "w"))
PY
tippecanoe -f -o "$out/contours.pmtiles" -l contours --maximum-zoom="$maxzoom" --no-tile-size-limit "$work/contours.geojson"

python3 - "$out/manifest.json" "$name" "$minlon" "$minlat" "$maxlon" "$maxlat" "$maxzoom" <<'PY'
import hashlib, json, os, sys
out, name, minlon, minlat, maxlon, maxlat, maxzoom = sys.argv[1:]
folder = os.path.dirname(out)
files = {}
sha256 = {}
for key, filename in (("base", "base.pmtiles"), ("seamarks", "seamarks.pmtiles"), ("contours", "contours.pmtiles")):
    path = os.path.join(folder, filename)
    if os.path.exists(path):
        files[key] = filename
        h = hashlib.sha256()
        with open(path, "rb") as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b""):
                h.update(chunk)
        sha256[key] = h.hexdigest()
json.dump({
    "name": name[:1].upper() + name[1:],
    "bbox": [float(minlon), float(minlat), float(maxlon), float(maxlat)],
    "maxzoom": int(maxzoom),
    "layers": list(files),
    "attribution": "Base © OpenStreetMap, Protomaps. Seamarks © OpenStreetMap. Contours: EMODnet Bathymetry 2024 (CC BY 4.0). Not for navigation.",
    "licence": "OpenStreetMap ODbL; EMODnet Bathymetry CC BY 4.0",
    "built": __import__("datetime").date.today().isoformat(),
    "files": files,
    "sha256": sha256,
}, open(out, "w"), indent=2)
print(open(out).read())
PY

echo "Pack written to $out"
echo "To publish: node tools/charts/package-pack.mjs \"$out\" --out dist/chart-publish"
