# PLAN-05A · Offline snapshot qualification

**No archived acquisition qualified for route estimates.** This adapter reads one immutable primary response at a time. It does not open a cache, request a provider, accept a route or produce an engine forecast. The geographic study stays synthetic.

## Read-only Windows audit

Four playback-v1 snapshot files were read directly, bypassing cache operations that could touch usage or eviction state. For each file the adapter checked version 1 and SHA-256 of the original raw string, ID, retrieval binding, envelope origin, ordered request key and exact primary source strings. The audit used the original request points and all 120 hourly timestamps, with the assessment clock set to the recorded retrieval instant to isolate provenance from ageing. It did not backdate an issue time. No raw file, location, user identifier or token was copied to Git.

| Snapshot in audit order | Requested points | Wind / wave / current cells | Missing required numeric samples | Cells with known run IDs | Exact returned locations |
|---|---:|---:|---:|---:|---:|
| A | 45 | 45 / 45 / 45 | 0 | 0 | 0 |
| B | 63 | 63 / 63 / 63 | 0 | 0 | 0 |
| C | 63 | 63 / 63 / 63 | 0 | 0 | 0 |
| D | 66 | 66 / 66 / 66 | 0 | 0 | 0 |

All four passed the raw digest and source checks. Each had ICON Global wind and gusts, GWAM waves and an unpinned current model. No ensemble or separate candidate pair was present. All 711 cells lacked verified model issuance and run identity. Cell offsets can be legitimate grid selection, but exact point coverage and continuous edge coverage cannot be inferred. No earlier forecast was substituted.

## Handoff

Run `node --import tsx --test apps/next/test/passage-weather.test.ts` from the repository root. Call `await qualify(snapshot, { now, points, first, last })` with UTC milliseconds, inclusive whole-hour validity bounds and requested point occurrences. The existing [shared snapshot](../../../web/src/voyage-weather-contract.ts) supplies id, raw and retrieved. For disk rows pass version and sha256 as well. The digest identifies exact bytes and detects mismatch with supplied storage metadata. It cannot authenticate provider claims. Future acquisitions expose no payload. Inspect reasons before using any fields. Expired and incomplete evidence is diagnostic only.

- The narrow supported envelope is the five-day desktop primary shape. [Source construction](../../../web/src/ionian-forecast.ts), [cohort checks](../../../web/src/voyage-gust-provider.ts) and [cache limits](../../../web/src/voyage-weather-cache.ts) remain authoritative for v0.1. No legacy network runtime is imported. Maximum 4 MiB of serialized characters, 93 points and 120 hours. Expiry is six hours after retrieval. The stored retrieval timestamp is the acquisition availability gate. Separate provider receipt and issue metadata are unavailable. A generated response duration, retrieval, first valid hour or run-like string cannot establish issuance.
- Native time is UTC Unix seconds. Wind and current speed and preceding-hour gust maxima use knots, wave height metres and period seconds. Expected wind and wave directions are FROM and current TOWARD, degrees. The audit distinguishes expected semantics from explicit fixture evidence. The five-day gust source retains research-only status. Do not shift the preceding-hour maximum into the following hour. No interpolation, extrapolation or conversion of missing fields to zero.
- Only a deliberately labelled synthetic primary with explicit fixture metadata can return supported-synthetic-points. Each model needs a consistent run and issue across cells. Independent models need not share a run string. Test values cover exact returned points and valid timestamps only. They are never whole-edge evidence. The synthetic metadata schema is invented for contract tests, not a provider API. Both outcomes have routeEligible false.

## Next acquisition boundary

A provider-supported way to bind model issue, run, direction and native spatial/temporal support to these exact returned cells remains **unverified**. No live query was made. First qualify an explicitly documented run-specific response or immutable provider manifest against a captured response for each model, including the current model. Keep receipt and issuance separate and bind the evidence to the exact source, acquisition digest, cell IDs and valid hours. Until then keep actual estimates unavailable. Only after qualification define a bounded whole-edge sampling rule and verify every encountered interval, including gust interval ends.

Reuse the shared [weather service](../../../../scripts/weather-service.mjs), [immutable snapshots](../../../../scripts/weather-snapshots.mjs) and [quota ledger](../../../../scripts/weather-budget.mjs). Read through the existing access checks. For new evidence, quote exact layers and points, obtain owner consent, reserve before dispatch, retain failed debits and provider backoff, and preserve the original snapshot on refresh failure. No second cache, budget, background refresh or simulation connection is needed.
