# Extending coverage to a new sailing area

Status: **v0.1 region pipeline reference** (2026-12-16). Earlier agent assignments superseded. Reuse relevant contracts only when selected through ROADMAP; no additional provider calls authorized.

## Greece · Peloponnese · Crete · Aegean (this release)

| Capability | Status |
| --- | --- |
| **Routing land** | Already covered by Mediterranean detailed coast (`voyage-coast-index`). Verified ring loads for Athens, Crete, Cyclades, Navarino. **No new coast chunks required.** |
| **Chart packs** | Catalogued and ready to build. This Windows boat PC lacks GDAL/tippecanoe/pmtiles — run `build-charts.sh` on a fat Linux/macOS machine. Ionian pack may already be installed. |
| **Weather** | Open-Meteo on demand (no regional zip). `region:prepare` probes sample points. |

Manifest: [`tools/regions/greece-aegean.json`](../../tools/regions/greece-aegean.json).

### What you do

**1. Capability report (any machine with Node)**

```bash
npm run region:prepare -- tools/regions/greece-aegean.json
```

Writes `tools/regions/out/greece-aegean-report.md`.

**2. Build chart packs (fat machine)**

```bash
curl -fL -o /data/greece-latest.osm.pbf \
  https://download.geofabrik.de/europe/greece-latest.osm.pbf

OSM_PBF=/data/greece-latest.osm.pbf \
  tools/regions/build-charts.sh tools/regions/greece-aegean.json
```

Produces `data/charts/<id>/` and `data/charts/artifacts/<id>.zip` for ionian, peloponnese, crete, aegean-cyclades, aegean-north, dodecanese.

**3. Catalog digests**

Copy each `sha256` / `approxMb` from `data/charts/artifacts/<id>.catalog.json` into [`tools/charts/catalog.json`](../../tools/charts/catalog.json).

**4. Boat install**

Copy artifacts onto the boat → Charts → **Download**, or inbox install.  
Routing works as soon as you plan inside the Mediterranean bbox — **no app rebuild** for land checks.

## Design rules

- One **region manifest**, three products (chart / coast / weather probe) — never one mega binary.
- Chart install does not claim routing safety; coast coverage is reported separately.
- Not for navigation.

See also [chart-packs.md](chart-packs.md), [multi-region-routing-validation.md](multi-region-routing-validation.md).
