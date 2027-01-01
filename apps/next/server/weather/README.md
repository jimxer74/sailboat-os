# Offline planning weather inspection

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
