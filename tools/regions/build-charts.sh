#!/usr/bin/env bash
# Build every chart pack listed in a region manifest (fat shore machine).
#
# Usage:
#   OSM_PBF=/data/greece-latest.osm.pbf tools/regions/build-charts.sh tools/regions/greece-aegean.json
#
# Prerequisites: same as tools/charts/build-pack.sh (curl, python3, gdal, tippecanoe, osmium, pmtiles).
set -euo pipefail

manifest="${1:?Usage: $0 <region.json>}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

if [[ ! -f "$manifest" ]]; then
  echo "Missing manifest $manifest" >&2
  exit 2
fi

if [[ -z "${OSM_PBF:-}" ]]; then
  echo "Set OSM_PBF to a Geofabrik extract that covers the region (e.g. greece-latest.osm.pbf)." >&2
  exit 2
fi
if [[ ! -s "$OSM_PBF" ]]; then
  echo "OSM_PBF file missing or empty: $OSM_PBF" >&2
  exit 2
fi

maxzoom="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("maxzoom",14))' "$manifest")"
mapfile -t packs < <(python3 - "$manifest" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
for pack in data.get("packs", []):
    b = pack["bbox"]
    print(f'{pack["id"]}|{b[0]}|{b[1]}|{b[2]}|{b[3]}')
PY
)

mkdir -p data/charts/artifacts
for row in "${packs[@]}"; do
  IFS='|' read -r id minlon minlat maxlon maxlat <<<"$row"
  echo "=== Building chart pack $id ($minlon $minlat $maxlon $maxlat z$maxzoom) ==="
  OSM_PBF="$OSM_PBF" tools/charts/build-pack.sh "$id" "$minlon" "$minlat" "$maxlon" "$maxlat" "$maxzoom"
  node tools/charts/package-pack.mjs "data/charts/$id" --out data/charts/artifacts
done

echo
echo "Done. Copy sha256 from data/charts/artifacts/*.catalog.json into tools/charts/catalog.json"
echo "Then run: node tools/regions/prepare.mjs $manifest"
echo "Never use for navigation."
