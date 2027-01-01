# Planning weather inspection

## #206 · Explicit Ionian area trial

This supersedes the two-point-only limit for the new area control. In the normal local app, select all nine combinations of 39.11°, 39.23°, 39.35° N and 20.03°, 20.18°, 20.33° E, or either six-point half sharing the middle meridian. These are sample requests roughly 13 km apart within the study box. They establish no native resolution or coverage.

The loopback-only area bridge on 5180 calls the existing owner playback service on 8080. Check uses its quote and a pinned read on a hit. It verifies the local file digest, limits the projection to requested positions and keeps the original returned coordinates. Partial matches from different acquisitions are never stitched. Opening a layer, moving the map or changing the hour cannot dispatch. If the service is absent use archived inspection.

On a miss the owner can explicitly approve two five-day hourly sea requests after seeing the exact points, time span, estimated quota units and transfer terms. One short-lived quote, a same-origin confirmation and a fresh budget, backoff and cache check precede a batch. One fixed trial receipt is shared across areas for ledger deduplication. No retry, new provider runtime, second cache or hard byte ceiling. Only use free noncommercial access under [Open-Meteo terms](https://open-meteo.com/en/terms). Credit Open-Meteo and DWD ICON/GWAM under CC BY 4.0.

For #207, valid hours and returned wind vectors are descriptive only. Issue, run, native cadence and cell support remain unverified. Offsets, missing samples and shared returned points prevent inferring a continuous wind field from the request box. No route, fan, ETA or window input is authorized. Keep `routeEligible=false`.

## #202 · Current forecast on the Plan map

In Plan, open the wind button, then change Archived forecast to Current forecast. The original two-point option reads the existing playback cache on this computer. The owner approved one ordinary batch on 1 January 2027 for noncommercial use. The shared playback service quoted four units and received two successful responses. That approval is spent.

GET `/weather-archive/current/list` selects the two-point request below and future whole UTC hours of unexpired acquisitions. GET `/weather-archive/current/<id>/<UTC ms>` rechecks the verified file and its eligibility at read time. A missing layer stays unknown. The display clears at the earlier of the selected hour and six-hour acquisition expiry. Only returned points appear, even when both requests resolve to the same point. No routing or simulation input. The historical endpoints below remain available after expiry.

Only the newest eligible acquisition can be read in Current mode. If it is replaced or removed, the next hour read clears the display. Past hours drop out of the control. When the selected hour passes, use **Check saved forecast again** to reopen the latest local forecast at its first future hour. This never contacts a provider.

## #201 · Archived hours on the Plan map

`archive-service.ts` runs in the app's own server (dev and preview). GET `/weather-archive/list` gives id, retrieval, expiry, valid UTC hours and bounds of each verified acquisition. GET `/weather-archive/<id>/<UTC ms>` gives one `WeatherHour` in historical-inspection mode. Both answer only loopback connections with a local host name and the same origin. No raw file, no current mode, no provider, no writing. `WeatherHour` now carries `attribution`, which has to be shown, and the qualification `reasons`. Its status is `current-forecast` in current mode.

## #198 · One descriptive forecast hour

From the checkout containing the private playback files, run `node --import tsx apps/next/server/weather/offline.mjs --historical`. This prints counts only for the oldest verified acquisition at the first whole UTC hour on or after retrieval. The existing disk reader verifies the stored digest before stripping it. The example recomputes it only for that trusted row. Never manufacture a digest for unverified input.

For Plan, import `inspectWeatherHour` and `WeatherHour` from the server weather index. Pass a trusted version-1 checksummed row, mode (`"historical-inspection"` explicitly or `"current"`) and one whole UTC hour in milliseconds. Use the actual assessment clock. Clear results on unavailable, selection changes and expiry. Current mode excludes expired acquisitions and past hours. Label historical views **Archived Open-Meteo forecast**, with retrieval, validity, expiry and attribution. No simulator, observed weather or live feed is involved.

Plot only returned points per layer. Each cell retains requested occurrences and offsets. Matching values share one marker within this acquisition, layer and hour. Suppress conflicting or missing samples and omit null fields. At most 93 cells per layer and 96 KiB of JSON. Wind at 10 m uses knots, east/north components point toward motion, and wind and wave directions are expected FROM in degrees clockwise from true north. Significant wave height is in metres. Period is seconds of unspecified type. Model names are requests only. `gustKn` is the reported value for display only (owner direction, 1 January 2027). Its interval is unverified, and `gusts` stays null because nothing is qualified. No current, verified issue/run, native footprint, interpolation or whole-leg coverage. Route use still requires qualified model provenance, continuous spatial and temporal support and qualified gust and current data.

### Proposed ordinary acquisition only

Use the owner playback service's `quote` with `{"points":[{"latitude":39.23,"longitude":20.03},{"latitude":39.23,"longitude":20.06}],"currents":false,"ensemble":false,"window":true}`. Reuse a suitable hit. On a miss the smallest standard desktop batch is two five-day hourly sea requests (120 hours from the provider's UTC day start). Inspect hours 12, 13 and 14 UTC on the following UTC day. The exact URLs come from `expectedSources(points).wind` and `.waves` (ICON Global wind, direction and bundled gusts, GWAM height, direction and period). No gust replay or ensemble.

The 1 January 2027 read-only quote found zero points covered, four estimated units, no backoff or binding limit and no debit. Requote and check the owner role, noncommercial access, attribution, cache, shared budget and backoff immediately before any separately approved batch. Expect tens of KiB of JSON. The existing service does not enforce a hard transfer ceiling. Agree the transfer terms before dispatch and stop if a required cap cannot be enforced. No acquisition is authorized here.

**#188 historical attempt.** The approved two-point request returned HTTP 400. The shared ledger retained the two-unit reservation and there is no receipt. The request now sends `elevation=nan,nan` because [Open-Meteo checks the elevation count against the coordinate count](https://github.com/open-meteo/open-meteo/blob/cb8253f6b00bbf22edcbca460421ab85a434cae3/Sources/App/Helper/ForecastapiQuery.swift#L366-L375). The corrected URL has only been tested offline. Keep the existing reservation and disabled policy. Any further attempt needs separate approval of the corrected request and cost.

## #184 · One historical ICON Global verification

**Disabled in the installed app.** No production policy is configured. To exercise the full owner action with fake transport, run `node --import tsx --test apps/next/test/passage-weather-capture.test.ts` at the repository root. Tests use temporary directories and in-process requests. Atomic publication requires a filesystem that permits hard links.

The [Single Runs API](https://open-meteo.com/en/docs/single-runs-api) takes the [forecast parameters](https://open-meteo.com/en/docs) plus initialization time. The [pricing table](https://open-meteo.com/en/pricing) lists open access subject to [noncommercial use and attribution](https://open-meteo.com/en/terms). Confirm eligibility before enabling. Availability of this specific historical run remains unverified. No paid fallback.

- Exact quote via owner-loopback POST `/voyage-weather/single-run-quote` with JSON `{}`, same origin and `X-Voyage-Weather: 1`. The server fixes the 15 December 2026 00:00 UTC cycle, positions 20.03° E and 20.06° E at 39.23° N, 10 m wind speed, direction and gusts. Inspect leads 78–81 from the returned run. Estimate two location units for one request. The quote reads the shared budget without a debit. Disabled quotes return no token.
- Only after separate owner approval of the exact request and cost, an enabled owner would submit one POST to `/voyage-weather/single-run-capture` with the same headers, the quote's `token`, `request`, `initializedAt` and `units`, plus `consent: true` and `noncommercial: true`. The latest token expires after 60 seconds. No URL choice, retry or refresh. The service rechecks admission, reserves before transport, retains failed debits and honors provider backoff. Limit 15 seconds and 512 KiB decoded bytes. Only a compact diagnostic is returned.
- The service owns one exclusive, write-once `voyage-weather/single-run-v1.json` outside playback-v1, containing version 1 and the [#180 receipt and SHA-256 binding](../../src/passage-weather/README.md). The response is limited to 512 KiB and the serialized file to 1 MiB plus 4 KiB for envelope and escaping. Flushed temporary bytes are published by hard link without replacement. A storage failure after dispatch retains the debit. An occupied slot blocks future dispatch. The fixed reservation ID also prevents repeat spending while retained by the ledger. No playback eviction or second ledger writer.
- Historical verification cannot establish publication, marine run provenance, whole-edge coverage or actual routing eligibility. Open-Meteo / DWD ICON, CC BY 4.0.

From the full Windows repository root with dependencies installed and an existing playback archive, run

```powershell
node --import tsx apps/next/server/weather/offline.mjs
node --import tsx --test apps/next/test/passage-weather*.test.ts
```

The first command checks the example draft from [#158](../../src/passage-draft/README.md) at the next UTC hour through 24 hours later. It uses the v0.1 snapshot reader, cache lookup and quote engine with storage mutations, ledger access and transport disabled. It prints counts and an estimated cost. No listener or app changes. There is no live action to enable.

On 30 December 2026 the read-only local check found four intact entries and zero covered vertices for the 17 vertices and 31 directed candidates. The estimated window cost was 51 units, with zero spent. Individual checksummed imports against this demand were expired and spatially incomplete. No raw responses or personal coordinates are needed in logs.

## Contract for Plan

- Keep actual planning separate from replay. On explicit inspection supply Inquiry with mode "actual-planning", the draft origin, destination and marginM plus independent inclusive whole UTC hours first and last (up to 120). Use the full Ionian practice box only. No replay clock, simulated departures, model settings, resource assumptions or observed positions are copied. Endpoints and bends are deduplicated for the wind, waves and currents quote. No ensembles or separate two-day gust pair.
- In an authorized local owner context inject only quote and read from the shared service into weatherSession. Call inspect(input) for a PlanningWeather result. It checks access through the injected service, pins the selected acquisition and rechecks its unmodified primary through [qualification](../../src/passage-weather/README.md). For a single local disk row use inspectArchive(input,row) with version and digest. Never send raw archives to the UI. No HTTP route or access grant is added here.
- Show cache match, covered vertices, time bounds, estimated cost and reasons separately. Exact and projected describe the legacy lookup only. The service clock gates availability and expiry. Cancel and clear on edits, reset, tab change or unmount. Ignore AbortError and clear on other errors. Cancellation discards late results, including work already running on the service.
- acquisitionDecision reports consent, budget, provider backoff or qualification blockers. It cannot authorize or dispatch acquire or refresh. Offline budget is unavailable. A future acquisition needs explicit owner consent to the quote, the existing service reservation and backoff checks, and verified provenance first.
- routeEligible is always false and estimate always null. No archived provider contract establishes model issue/run, current model, gust suitability and continuous whole-edge support. The existing study projection accepts only simulated whole-edge forecasts. Keep real estimates unassessed until a distinct verified basis and engine input are supported. Never relabel a cache row as simulated or assume that a vertex match covers a leg.
