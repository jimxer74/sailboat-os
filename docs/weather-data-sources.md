# Marine weather models and data sources

**29 December 2026 status:** [Weather caching and quota management](features/weather-cache-and-quota-management.md) WC-01–05 merged in v0.1. Retain cache coherence, quota, provider and entitlement requirements when reusing relevant code; no new acquisition authorization. ROADMAP determines next-version priorities; the dated Codex assignment is superseded.

**Status: historical provider research (13 December 2026); partial point-source implementation exists.** Current runtime and authorization are described in [Voyage implementation status](features/voyage-implementation-status.md). Provider facts below were recorded at the research date, not newly verified; broader gridded sources remain proposals.

This page records which weather and marine data sources could feed SailboatOS, what each one offers, and under what licence. It adds no code, dependency or service. Forecasts are advisory information. Onboard alarms keep running on the live Signal K bus alone and never depend on a forecast.

Related: [product concept](product-concept.md), [ROADMAP](../ROADMAP.md).

The earlier [voyage planner trial](voyage-demo.md#forecast-coverage-and-offline-use) searched paths and departure times with locally cached Open-Meteo wind, wave and optional surface currents. The supported MapLibre planner now uses sampled passage points; five-day sustained wind/waves and optional currents/ensemble are available in source. The authorized local Windows playback path adds consent-based download/cache and bounded eligible two-day gusts; ordinary gust activation remains disabled. See the [current status](features/voyage-implementation-status.md) for scope, provenance, coverage and unresolved verification. No change to provider terms, access approval or historical research evidence.

The optional [wind ensemble comparison](voyage-demo.md#compare-wind-ensemble-forecasts) uses the [Open-Meteo Ensemble API](https://open-meteo.com/en/docs/ensemble-api) with `models=icon_eu`. The bench check retrieved all 40 DWD wind members at 21 Ionian locations. Member zero uses the unsuffixed fields and the remaining speed and direction pairs use `_member01` through `_member39`. Forecast skill and calibration remain unverified.

## Executive summary

Two kinds of source matter, and they serve different jobs.

- **Point APIs (JSON)** return a forecast for one coordinate. They suit the dashboard, anchorages and the Watchkeeper. Open-Meteo and MET Norway are the open, keyless candidates.
- **Gridded fields (GRIB2, NetCDF, Zarr)** cover an area over time. Voyage Intelligence needs them to evaluate alternate routes across space and time. ECMWF Open Data, NOAA, DWD and Copernicus Marine publish them as open data.

For the HR38 in Preveza (Ionian), the strongest open marine sources are **Copernicus Marine** (about 4 km Mediterranean waves and currents, free registration) and **ECMWF Open Data** (global wind, waves and ensembles, CC BY 4.0). **Open-Meteo** is the easiest keyless point source, but its free tier is limited to non-commercial use.

## Comparison table

| Source | Models and variables | Resolution / Mediterranean coverage | Format | Cost and licence | Best fit in SailboatOS |
| --- | --- | --- | --- | --- | --- |
| [Open-Meteo](https://open-meteo.com/en/docs/marine-weather-api) Forecast, Marine and Ensemble APIs | Forecast: 30+ models including ECMWF IFS (9 km open data since 1 October 2025) and AIFS, DWD ICON, NOAA GFS, Météo-France ARPEGE/AROME. Marine: wave, wind-wave and swell height, period and direction (secondary swell for some models, tertiary for GFS Wave), sea surface temperature, sea level, ocean current velocity and direction. Marine models: Météo-France Wave and Ocean Currents (0.083°), DWD EWAM (0.05°, Europe), DWD GWAM (0.25°), ECMWF WAM (9 km and 0.25°), GFS Wave (0.25° and 0.16°). | 1–2 km regional to 9–11 km global. Currents about 8 km; the page says they are "not suitable for coastal navigation". | JSON over HTTP | Free tier: no key, non-commercial only, 600 calls/min, 5,000/h, 10,000/day, 300,000/month. Data CC BY 4.0. Paid plans: Standard 1M, Professional 5M, Enterprise 50M+ calls/month (prices not captured). Server code AGPL-3.0, self-hostable. | Point cache for dashboard, anchorage and Watchkeeper. Only keyless source found that gives waves, currents and ensembles in one JSON shape. |
| [MET Norway](https://api.met.no/doc/TermsOfService) (api.met.no) | Locationforecast (global, Nordic and Arctic prioritised). Oceanforecast (waves) covers the Norwegian Sea, North Sea and Barents Sea only. | Nordic 2.5 km (MEPS). Elsewhere ECMWF about 9 km. | JSON | Free, CC BY 4.0 with attribution. Identifying User-Agent required. | Open wind and weather fallback, and Nordic or Baltic passages. Oceanforecast does not cover the Mediterranean. |
| [Copernicus Marine (CMEMS)](https://data.marine.copernicus.eu/product/MEDSEA_ANALYSISFORECAST_WAV_006_017/description) | Mediterranean waves `MEDSEA_ANALYSISFORECAST_WAV_006_017` (dataset `cmems_mod_med_wav_anfc_4.2km_PT1H-i`): hourly, WAM Cycle 6, 10-day forecast, two cycles a day. Mediterranean physics `MEDSEA_ANALYSISFORECAST_PHY_006_013`, currents `cmems_mod_med_phy-cur_anfc_4.2km_PT15M-i` (also hourly 2D and 3D, daily, de-tided). Global products also exist. | About 4 km (1/24°), whole Mediterranean. | NetCDF or ARCO Zarr through the `copernicusmarine` CLI and Python Toolbox | Free registration, free of charge, no volume or bandwidth quota. The registration page says commercial use is allowed. | Best Mediterranean wave and current grids for Voyage Intelligence. |
| [ECMWF Open Data](https://www.ecmwf.int/en/forecasts/datasets/open-data) | IFS HRES (0.25°, plus 0.1° from 20 October 2026), IFS ensemble (control and perturbed), AIFS deterministic and ensemble (0.25° only). Wave streams `wave` and `waef` (`swh`, `mwd`, `mwp`, `pp1d`, `mp2` and others). Surface `10u`, `10v`, `10fg`, mean sea level pressure and others. | Global. Steps every 3 h to 144 h, then every 6 h to 360 h (00/12 UTC runs). 06/18 UTC runs reach 144 h. | GRIB2 | CC BY 4.0, commercial use allowed with attribution. Rolling archive of the last 12 runs only (about 2–3 days). Mirrored on AWS, Azure and GCP. | Primary global gridded wind, wave and ensemble source for routing. |
| [NOAA NOMADS / AWS Open Data](https://registry.opendata.aws/noaa-gfs-bdp-pds/) | GFS, GEFS (21 members, 16 days, four runs a day), GFS-Wave, RTOFS (1/12° global HYCOM ocean model: currents, temperature, salinity, up to 8 days). | Global. GFS base grid about 28 km. | GRIB2 (NOMADS partial HTTP and grib filter), AWS S3 | Open to the public, attribution requested, no claim of NOAA endorsement. NOMADS grib filter asks for a 10 s wait between looped fetches. | Keyless fallback, independent second model, ensemble and current source. RTOFS detail in the Mediterranean was not checked. |
| [DWD Open Data](https://opendata.dwd.de/weather/nwp/v1/m/) | ICON global, ICON-EU, ICON-D2 and the matching `-eps` ensembles. Wave models cwam, ewam and gwam under `weather/maritime/wave_models/`. | ICON global 13 km, ICON-EU 7 km, ICON-D2 2.2 km. ICON-D2 covers Germany, Austria and Switzerland, so it does not reach Preveza. | GRIB2 over HTTPS | Free. DWD gives no availability guarantee. | European mesoscale wind and wave GRIB without a third party. |
| [Météo-France](https://portail-api.meteofrance.fr/) | ARPEGE (global stretched grid, about 5 km over France) and AROME (about 1.3 km, about 2 days). | ARPEGE covers Europe and the Mediterranean. AROME covers France and neighbouring areas, so probably not the Ionian. | GRIB2, GeoTIFF or PNG | Portal says free and freely reusable. Access needs a portal account. | Optional. Open-Meteo already serves ARPEGE and AROME. |
| [Poseidon (HCMR)](https://poseidon.hcmr.gr/components/forecasting-components/waves) | WAM Cycle 4 waves: Mediterranean 0.1° with a 1/30° Aegean nest, 5-day forecasts. Also POM ocean circulation and a regional atmospheric model. | The Aegean nest spans 30.4–41° N and 19.5–30° E, so Preveza (about 38.95° N, 20.75° E) is inside it. | Web maps and an Android app | No public API, THREDDS or OPeNDAP found. Data terms not found. | Do not build on it. Use Copernicus Marine for comparable Mediterranean waves. |
| [OpenSkiron / openWRF](https://openskiron.org/en/) | WRF-ARW GRIBs with gusts, thunderstorm indicators and WAM waves. Also ICON-EU 7 km GRIBs. | 12 km (5 days) and 4 km (2 days) regional files, including Aegean 12 km and an Ionian Islands 4 km set. | GRIB2 (`.grb.bz2`), plus small wind-only "minimal" files for Saildocs email | No licence or terms found. | Optional user-imported GRIB only. |
| [Windy Point Forecast API](https://api.windy.com/point-forecast/docs) | arome, icon, iconD2, iconEu, gfs. Sea models: gfsWave, iconWave, iconEuWave, cmems (currents). **No ECMWF**, for licensing reasons. | Point | JSON (POST) | Testing tier: 500 requests/day, data randomly shuffled and modified, not for production. Professional: 10,000 requests/day. Third-party listings report €990/year; the official pricing page showed no price. | Optional bring-your-own-key plugin. |
| [Stormglass](https://stormglass.io/pricing/) | Multi-model marine API with an automatic source selector. Wind, waves, tides, currents. | Global point | JSON, API key | €0: 10 requests/day, non-commercial. €19/month: 500/day. €49: 5,000/day. €129: 25,000/day. | Optional bring-your-own-key plugin, for example for tides. |
| [PredictWind](https://help.predictwind.com/en/articles/9749094-faq-predictwind-api) | Not available to developers. | Not available | Not available | **No public API.** The FAQ says API access is not on the roadmap. Only map embedding is offered. | Cannot be integrated. At most a link out. |
| [OpenWeatherMap](https://openweathermap.org/price) | General weather, One Call. | Global point | JSON, API key | One Call: 1,000 free calls a day, then US$0.0015 per call. | Basic fallback only. No marine wave or current product found on the pages read. |
| [Tomorrow.io](https://www.tomorrow.io/weather-api/) | General weather, 60+ data layers advertised, free tier advertised. | Global point | JSON, API key | Free tier advertised. Rate limits not extracted. | Not marine-focused. Low priority. |
| [Meteomatics](https://www.meteomatics.com/en/api/available-parameters/marine-parameters/wave-period/) | Broad catalogue including marine parameters such as wave period. | Global | API | Official page could not be fetched. A third-party listing (unverified) describes a 14-day trial and quote-based pricing. | Enterprise. Not suitable for an open v0. |
| [Spire Maritime](https://spire.com/) | Maritime weather and ocean data. | Global | API | No public price list. Sold by commercial agreement (third-party summary). | Enterprise. Not suitable for an open v0. |

## 1. Point and dashboard APIs

### Open-Meteo

- **Forecast API**: many national models behind one JSON format. `best_match` picks a high-resolution model for the coordinates.
- **Marine API**: hourly waves up to 16 days, split into wind waves and swell, plus currents and sea level. Currents come from numerical models at about 0.08° and are weak near coasts.
- **Ensemble API**: models include ICON EPS, GFS Ensemble, ECMWF IFS 0.25° and 9 km ensembles, AIFS ensembles, UK Met Office and Google WeatherNext 2. Which of these give useful spread over the Mediterranean was not checked.
- **Limits and licence**: the free API needs no key, but the terms restrict it to non-commercial use and set the rate limits in the table. Personal and open-source non-commercial use is listed as allowed. Subscription or advertising products count as commercial.
- **Self-hosting**: the server runs in Docker (`ghcr.io/open-meteo/open-meteo`) and pulls model data from Open-Meteo's S3 mirror (`https://openmeteo.s3.amazonaws.com/data/`). It needs at least 8 GB RAM (16 GB recommended) and 100 GB or more of fast storage. That does not fit the Raspberry Pi 4 core, but it is plausible on the laptop or a later Jetson-class node. An `open-meteo sync` command can copy the database to other nodes.

### MET Norway

Locationforecast is a clean open fallback for wind and weather. Oceanforecast is limited to northern waters, so it adds nothing for the Ionian.

Terms of service to design for:

- Send an identifying User-Agent with the application name and a contact.
- Keep traffic below 20 requests per second.
- Truncate coordinates to at most 4 decimals. Newer products reject 5 or more decimals with 403.
- Do not repeat identical requests before the time in the `Expires` header, or longer if the product says so.
- Spread scheduled requests with random jitter instead of firing on the hour.
- Do not refetch just because a mobile position moved a few metres, and do not poll while the app is not in use.
- No service guarantee. A 203 status means the product version is deprecated.
- Do not use "Yr" in a product name. Attribute under CC BY 4.0.

## 2. Gridded GRIB2 and NetCDF sources for Voyage Intelligence

### ECMWF Open Data

- IFS and AIFS subsets, deterministic and ensemble, with wave fields.
- **Resolution**: 0.25°, plus a finer 0.1° for IFS streams from 20 October 2026. Both come from the same roughly 9 km model. The 0.1° data is split into surface and pressure-level files and is published about two hours after the 0.25° data. AIFS stays at 0.25°.
- **Subsetting**: each file has an `.index`, so a client can download single fields with HTTP byte-range requests. The `ecmwf-opendata` Python client can select the source (ECMWF, AWS, Azure or Google).
- **Archive**: only the latest 12 runs. SailboatOS must cache the runs it wants to keep.
- **Licence**: CC BY 4.0.

### Copernicus Marine (CMEMS)

- Mediterranean waves at about 4 km, hourly, 10 days ahead.
- Mediterranean currents at about 4 km, available at 15-minute, hourly and daily steps, including de-tided daily currents.
- The Toolbox (`copernicusmarine` CLI or Python) subsets by area, time and variable and writes NetCDF or Zarr. It can also be called from other languages.
- Registration is free. Downloads have no stated quota.

### NOAA NOMADS and AWS

- GFS and GFS-Wave for global wind and waves, GEFS for 21-member ensembles, and RTOFS for global currents.
- NOMADS can cut a regional subset with the grib filter or with partial HTTP transfers. AWS S3 buckets are an alternative.
- Public, keyless, and open for use.

### DWD Open Data

- ICON-EU (7 km) and ICON-EU-EPS cover Europe and the Mediterranean. EWAM covers European seas.
- **Path change**: the NWP tree now lives under `weather/nwp/v1/m/`, for example `weather/nwp/v1/m/icon-eu/p/<PARAM>/`. Older tutorials that use paths such as `icon-eu/grib/` will break. Wave data is under `weather/maritime/wave_models/{cwam,ewam,gwam}/`. Those wave directories carry 2023 dates, and whether they still receive current files was not checked.

### Météo-France

- ARPEGE and AROME are offered through the API portal as GRIB2. The portal says the data is free and freely reusable.
- `donnees.meteofrance.fr` returned HTTP 500 during this research, so the access flow was not verified.
- Using the same models through Open-Meteo avoids a separate account.

## 3. Greece and Mediterranean high-resolution specials

### Poseidon (HCMR)

Poseidon runs Mediterranean and Aegean wave, ocean and atmospheric models, and its Aegean wave nest includes Preveza. No machine-readable public access was found. Its pages and app show maps. HCMR is also involved in the Copernicus Mediterranean wave system, so Copernicus Marine is the practical route to comparable data.

### OpenSkiron / openWRF

OpenSkiron publishes WRF GRIBs made for sailors, with 12 km and 4 km regional files, including Aegean and Ionian areas, and wind-only minimal files for email delivery through Saildocs. Search-index snapshots from March to May 2026 show these files. **The site did not answer from the research machine on 13 December 2026 (timeout), so whether it is up today is unverified.** It is run by a single operator, and no licence or terms were found.

Recommendation: accept OpenSkiron files only as a GRIB that the user imports, and never make it a dependency.

### Practical resolution for the Ionian

Open-Meteo's `best_match`, ICON-EU and ECMWF give roughly 7–9 km. About 4 km detail for waves and currents comes from Copernicus Marine, and for wind from OpenSkiron if the user supplies it.

## 4. Commercial and bring-your-own-key options

- **Windy Point Forecast API**: excludes ECMWF. The free Testing tier returns shuffled data, so it cannot feed real comparisons. The repo's Windy links are for visual review only and do not use the API.
- **Stormglass**: marine-focused, but the free tier is 10 requests a day and non-commercial.
- **PredictWind**: no public API, confirmed on its own FAQ. Only map embedding is offered.
- **OpenWeatherMap**: general weather with a free daily allowance. No marine wave or current products found.
- **Tomorrow.io, Meteomatics, Spire Maritime**: general or enterprise offerings. Details are thin or third-party, as marked in the table.

None of these belong in the core. They could be optional adapters that the user enables with their own key.

## 5. Recommended layered strategy for SailboatOS

### Layer 0: keyless point cache

- Open-Meteo (Forecast, Marine, Ensemble) as the default point source, with MET Norway as an open fallback for wind and weather.
- Cache JSON locally per anchorage and per route point, one entry per model.
- Store provenance with each entry: provider, model, model run time if known, fetch time and licence. Mark entries with the data-quality states (`valid`, `stale`, `missing`, `invalid`, `estimated`) and never turn a missing value into zero.
- Refresh on a schedule or on manual request, not on every GPS movement. Respect each provider's caching rules.
- Show the CC BY attribution in the app.

### Layer 1: gridded and ensemble pipeline for Voyage Intelligence

- ECMWF Open Data first, then NOAA GFS, GEFS and GFS-Wave, then DWD ICON-EU and EWAM.
- Copernicus Marine for Mediterranean waves and currents.
- Download bounding-box and variable subsets only, and keep regional GRIB2 or NetCDF files on disk.
- Use ensemble members (IFS ENS, AIFS ENS, GEFS, ICON-EPS) for forecast spread instead of a single line.
- **Bandwidth (estimate, not measured)**: a 10° × 10° Ionian window at 0.25° holds about 1,700 grid points. Wind, gust and pressure over the roughly 85 ECMWF steps should be on the order of 1 MB per run when subset. Point caches are smaller. OpenSkiron minimal wind-only files are about 1 MB. This should be checked with real downloads before relying on it over 4G or satellite.

### Layer 2: optional add-ons

- Bring-your-own-key adapters for Windy or Stormglass.
- Import of a GRIB the user supplies, such as an OpenSkiron file.
- All off by default. Nothing in the core depends on them. PredictWind can only be linked.

### Where it runs

- **Raspberry Pi 4 core**: the point cache and small GRIB subsets.
- **Laptop, later Jetson**: heavy GRIB and NetCDF processing, routing and a self-hosted Open-Meteo.
- **Offline**: keep the last good cached run and show its age. Forecasts need an uplink to arrive, and routing must degrade to "forecast stale or missing".

## 6. Licensing caveats, unverified items and sources

### Licensing caveats

- Open-Meteo's free tier is non-commercial. If SailboatOS is ever sold or carries advertising, Layer 0 needs a paid key or self-hosting. Self-hosting the server falls under AGPL-3.0, which matters only if a modified server is offered over a network.
- ECMWF, MET Norway and the Open-Meteo data are CC BY 4.0 and need attribution. NOAA asks for attribution.
- Copernicus Marine registration is free and says commercial use is allowed. The licence annex mentioned a free-of-charge-until date that was not resolved, so re-check it before long-term reliance.
- Stormglass and Windy free tiers are for evaluation or testing, not production.

### Unverified or not checked

- Whether OpenSkiron is online today, and its licence.
- Poseidon data access and terms.
- Météo-France portal access flow.
- Open-Meteo paid plan prices.
- Windy Professional price (third-party figure only).
- Tomorrow.io limits, and Meteomatics and Spire pricing (third-party summaries only).
- Whether ECMWF ensemble wave fields are part of the 0.1° set.
- Which Open-Meteo ensembles give useful spread over the Mediterranean.
- RTOFS detail in the Mediterranean.
- Whether the DWD maritime wave directories are current.
- The bandwidth estimate in Layer 1.

### Verified source links

- Open-Meteo: [Marine API](https://open-meteo.com/en/docs/marine-weather-api), [Ensemble API](https://open-meteo.com/en/docs/ensemble-api), [ECMWF API](https://open-meteo.com/en/docs/ecmwf-api), [DWD API](https://open-meteo.com/en/docs/dwd-api), [Météo-France API](https://open-meteo.com/en/docs/meteofrance-api), [pricing](https://open-meteo.com/en/pricing), [terms](https://open-meteo.com/en/terms), [self-hosting](https://github.com/open-meteo/open-meteo/blob/main/docs/getting-started.md)
- MET Norway: [terms of service](https://api.met.no/doc/TermsOfService), [Locationforecast](https://docs.api.met.no/doc/locationforecast/datamodel), [Oceanforecast](https://docs.api.met.no/doc/oceanforecast/datamodel)
- Copernicus Marine: [Mediterranean waves](https://data.marine.copernicus.eu/product/MEDSEA_ANALYSISFORECAST_WAV_006_017/description), [Mediterranean physics](https://data.marine.copernicus.eu/product/MEDSEA_ANALYSISFORECAST_PHY_006_013/description), [Toolbox](https://help.marine.copernicus.eu/en/articles/7949409-copernicus-marine-toolbox-introduction), [registration](https://help.marine.copernicus.eu/en/articles/4220332-how-to-register-for-copernicus-marine-service)
- ECMWF: [Open Data](https://www.ecmwf.int/en/forecasts/datasets/open-data), [ecmwf-opendata client](https://github.com/ecmwf/ecmwf-opendata)
- NOAA: [GFS on AWS](https://registry.opendata.aws/noaa-gfs-bdp-pds/), [GEFS on AWS](https://registry.opendata.aws/noaa-gefs/), [RTOFS on AWS](https://registry.opendata.aws/noaa-rtofs/), [NOMADS grib filter](https://nomads.ncep.noaa.gov/info.php?page=gribfilter)
- DWD: [NWP open data](https://opendata.dwd.de/weather/nwp/v1/m/), [wave models](https://opendata.dwd.de/weather/maritime/wave_models/), [open data server](https://www.dwd.de/EN/ourservices/opendata/opendata.html)
- Météo-France: [API portal](https://portail-api.meteofrance.fr/)
- Poseidon: [home](https://poseidon.hcmr.gr/), [waves](https://poseidon.hcmr.gr/components/forecasting-components/waves)
- OpenSkiron: [home](https://openskiron.org/en/)
- Windy: [Point Forecast docs](https://api.windy.com/point-forecast/docs), [pricing](https://api.windy.com/point-forecast/pricing)
- Stormglass: [pricing](https://stormglass.io/pricing/), [docs](https://docs.stormglass.io/)
- PredictWind: [API FAQ](https://help.predictwind.com/en/articles/9749094-faq-predictwind-api)
- OpenWeatherMap: [pricing](https://openweathermap.org/price)
- Tomorrow.io: [weather API](https://www.tomorrow.io/weather-api/)
