# Anchorage and marina data sources

**Status: Research & Design Reference — Not Implemented** (Verified 14 December 2026).

This page records which anchorage and marina data sources could feed SailboatOS, what each one offers, and under what licence. It adds no code, dependency or service. Anchorage and marina information is advisory. The skipper checks it against charts, pilot books and the conditions at the time.

Related: [weather data sources](weather-data-sources.md), [product concept](product-concept.md), [ROADMAP](../ROADMAP.md).

The question behind this page: Navily is the go-to app for anchorages and marinas on the HR38. Are there other ways, or perhaps an API through Navily, to get anchorage information? The cruising plan is the Med (Ionian first), then the Atlantic and back to northern Europe (Finland).

## Executive summary

No public or partner API for Navily was found, and Navily's terms of use do not allow copying its data without written permission. Linking out to Navily is explicitly allowed. **OpenStreetMap / OpenSeaMap** is the only source found that clearly allows pulling the data into SailboatOS and caching it offline. **mivport** is an open (ODbL) candidate with a Signal K plugin and offline downloads. **ActiveCaptain** has a developer API on approval, but its reuse terms for third-party apps are unclear. Navily and noforeignland fit as deep links only. The skipper's own notes complete the picture.

## 1. Navily

- **API**: no public API, partner API, data export, affiliate or B2B feed, or Garmin, Raymarine or Navionics integration was found in searches or on Navily's own pages. This does not prove that no partner arrangement exists, but nothing public turned up.
- **Terms of use** ([General Terms of Use and Sale](https://www.navily.com/cgu), last updated July 2026):
  - Article 11.1: "All reproduction, use or adaptation, in any form possible, of all or part of these elements, without obtaining prior written agreement from Navily, are strictly prohibited."
  - Article 11.4: reproduction of the NavilyApp "whether in its entirety or partially, on electronic support is prohibited."
  - Article 11.5.1 allows hyperlinks to Navily's content, provided the pages are not embedded ("Not engaging in deep linking, i.e. the NavilyApp pages must not be embedded into the pages of other websites, but may be posted in a new window"), the source is mentioned, and the use is personal, associative or professional rather than commercial.
- **Conclusion**: scraping or reusing Navily data is not permitted without Navily's written consent, and it is not a recommended path. A link that opens Navily in a new window or in the Navily app, with the source named, fits the terms.
- **Anchorage information listed in the terms (Article 2.3)**: photos, name, GPS position, anchoring permitted or forbidden, buoys, anchorage at a dock, lines ashore, wind and swell protection, seabed type (sand, algae, rocks, mud, seagrass), nearby activities and services, and ratings and comments. The Navily Score is a percentage that combines user-reported wind and swell protection, a weather forecast and the average boater score.
- **Offline**: the app has an offline mode, available with Navily Premium only. Whole areas can be downloaded, up to about the size of Corsica ([offline mode blog post, May 2021](https://blog.navily.com/en/blog/new-offline-mode-on-navily/), [Navily Premium](https://www.navily.com/navily-premium)).

## Comparison table

| Source | Coverage | Access method | Licence or cost | Offline | Source |
| --- | --- | --- | --- | --- | --- |
| Navily | Global community app, strong in the Med | No public API found. Link out only | Proprietary. Reuse needs prior written consent | In the Navily app with Premium | [Terms](https://www.navily.com/cgu), [Premium](https://www.navily.com/navily-premium) |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) / [OpenSeaMap](https://www.openstreetmap.org/wiki/OpenSeaMap) | Worldwide, including Med, Atlantic and Baltic. Detail varies by region (not measured) | Overpass API or regional extracts. Tags `leisure=marina`, `seamark:type=anchorage`, `seamark:seabed_area:surface` for bottom type | ODbL: free, attribution required, share-alike | Good: cache extracts locally | [Anchorage tag](https://wiki.openstreetmap.org/wiki/Tag:seamark:type=anchorage), [marina tag](https://wiki.openstreetmap.org/wiki/Tag:leisure%3Dmarina), [seabed tagging](https://wiki.openstreetmap.org/wiki/Seamarks/INT-1_Section_J) |
| mivport (Signal K plugin `signalk-mivport`) | Says "worldwide". Ionian coverage unconfirmed | Plugin downloads areas (places, reviews, photos) by country or box, and follows changes | Data ODbL; plugin GPL-2.0 | Yes, by design | [npm](https://www.npmjs.com/package/signalk-mivport) |
| ActiveCaptain Community (Garmin) | Worldwide | Free bounding-box API after approval in Garmin's Developer Portal | Free to approved developers. Developer terms not read | Plugins store points locally | [Developer page](https://activecaptain.garmin.com/en-CA/Developer), [Garmin Developers](https://developer.garmin.com/active-captain/web/) |
| Signal K plugins for ActiveCaptain: `signalk-activecaptain-structured`, `signalk-crows-nest` | Same as ActiveCaptain. Crow's Nest also adds OpenSeaMap via Overpass and the worldwide NGA World Port Index | Publish as notes or structured waypoints | MIT code. The structured plugin's readme warns ActiveCaptain's community API "has no published terms for third-party apps, and Garmin can change or block it" | Stored points work offline | [structured](https://www.npmjs.com/package/signalk-activecaptain-structured), [Crow's Nest](https://www.npmjs.com/package/signalk-crows-nest) |
| noforeignland | Global cruiser community: Med, Atlantic, Baltic (user reviews say so; detail unconfirmed) | Only a Boat API Key for uploading the boat's track. No places API or KML export found. The Signal K plugin only uploads the track | Free. Terms allow downloading for personal caching, but forbid republishing without written permission and any "systematic or automated data collection" | The app appears to offer offline access; unconfirmed | [Terms](https://www.noforeignland.com/legal/terms), [Signal K plugin](https://github.com/noforeignland/nfl-signalk) |
| Navionics community edits | Worldwide | No export or API found. Inside Garmin's Navionics app only | Proprietary | In-app only | [Garmin support](https://support.garmin.com/en-US/?faq=aDlzRMZSgl8n5oq8Q1Brz6) |
| Marinas.com | Mainly US (impression, not checked) | Public API (beta), for example `api.marinas.com/v1/points/{id}`, with anchorage lookups | Attribution required; cache up to 24 h; "don't recreate our database"; no selling. Formal terms limit free use to non-commercial, free, public apps | Limited by the 24 h cache guidance | [Developers](https://marinas.com/developers), [terms](https://marinas.com/developers/terms), [attribution](https://marinas.com/developers/attribution) |
| MarineTraffic Ports Database | Worldwide ports, marinas, anchorages | Web list with Export button, max 500 records per search. Paid API not checked | Reuse terms not checked | Possible from an export, if terms allow | [Ports Database](https://support.marinetraffic.com/en/articles/9552788-ports-database) |
| Mooringo, Pick a Pier, Dockwa, Savvy Navvy, SeaPeople | Marina booking, or apps | No public data API found | – | – | [Mooringo](https://mooringo.com/harbour/), [SeaPeople](https://seapeopleapp.com/features) |
| Imray *Greek Waters Pilot* (Rod and Lucinda Heikell) | Greece, 450+ harbours and anchorages (15th edition, 2025) | Book. Whether a digital edition exists is unconfirmed | Copyrighted | Paper copy | [Noonsite](https://www.noonsite.com/book/greek-waters-pilot/) |
| Eagleray Greece pilot, vol. 3 (Ionian) | Ionian. Has holding, shelter and danger notes | Printed book | Copyrighted | Paper copy | [sailingissues.com](https://sailingissues.com/eagleray.html) |
| Vierassatamat.fi (Finnish guest harbours), Satamaopas (printed) | Finland, including Åland | Website only. No API or open licence found | Unconfirmed | – | [Vierassatamat.fi](https://www.vierassatamat.fi/), [Satamaopas 2025](https://saaristouutiset.fi/satamaopas-2025/) |
| Gästhamnsguiden | Sweden, 400+ guest harbours | Website and app. No API found | Unconfirmed | – | [About Gästhamnsguiden](https://www.gasthamnsguiden.se/en/about-gasthamnsguiden/) |
| Traficom open data, Satamapassi | Finland | No guest-harbour dataset found | Unconfirmed | – | – |

## 2. Signal K storage

The [Signal K Resources API](https://github.com/SignalK/signalk-server/blob/HEAD/docs/develop/rest-api/resources_api.md) stores routes, waypoints, **notes** and **regions**, and allows user-defined resource types. It supports queries by bounding box, distance from the vessel and zoom level, which suits imported points of interest. Existing plugins publish anchorages and marinas this way: Crow's Nest as `notes`, and `signalk-activecaptain-structured` as structured waypoints.

## 3. Recommended approach for SailboatOS

1. **Open base**: import OSM / OpenSeaMap marinas, anchorages and seabed areas into Signal K notes or regions, and cache them offline. Use regional extracts or Overpass, and show the ODbL credit ("© OpenStreetMap contributors"). Crow's Nest shows one way to do this.
2. **Worth trying**: mivport, whose ODbL data and offline downloads suit the boat. First check how well it covers the Ionian.
3. **Optional**: ActiveCaptain, either through Garmin's approved developer API or one of the existing plugins. Its terms are unclear, so treat it as add-on detail.
4. **Navily and noforeignland**: deep link out only. An "Open in Navily" button can sit on each anchorage. Do not copy their data unless they agree in writing.
5. **Skipper's own notes**: the skipper's own anchorage notes and ratings, stored on the boat as Signal K notes. Facts written down from a pilot book are the skipper's own observations; copying the book's text is not allowed.
6. **Not usable as data**: the pilot books and the commercial harbour guides, unless their owners give permission.

Imported sources keep their provenance (source, licence, fetch time) and the data-quality states (`valid`, `stale`, `missing`, `invalid`, `estimated`). A missing value is never turned into zero. Advisory anchorage content stays visually distinct from deterministic alarms, and nothing here pushes routes or waypoints to the chartplotter.

## 4. Data useful for anchoring decisions

- Holding and bottom type.
- Shelter or protection by wind direction.
- Depth.
- Swell exposure.
- Reviews and recent reports.
- Local rules: anchoring permitted or forbidden, buoys, lines ashore.

OSM mainly gives positions, names and some seabed type. The rich shelter and review detail is mostly in Navily, noforeignland and the pilot books, which is why linking out plus the skipper's own notes makes sense.

## 5. Unconfirmed items

- Any Navily partner API or integration.
- A noforeignland places API, export or KML download.
- Offline use in the noforeignland app.
- A digital edition of the Imray *Greek Waters Pilot*.
- Finnish and Swedish guest-harbour open data (Traficom, vierassatamat.fi, Gästhamnsguiden), and what "Satamapassi" refers to.
- MarineTraffic reuse terms.
- mivport coverage of the Ionian, and OSM / OpenSeaMap coverage density by region.
- Marinas.com coverage outside the US.
- Garmin ActiveCaptain developer terms.
