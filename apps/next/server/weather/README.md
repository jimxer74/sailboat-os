# Offline planning weather inspection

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
