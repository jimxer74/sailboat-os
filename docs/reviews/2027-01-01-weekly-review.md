# SailboatOS — Weekly Development Review #003

**Review date:** 1 January 2027  
**Reporting period:** 25–31 December 2026  
**Latest reviewed revision:** [aee15462](https://github.com/jimxer74/sailboat-os/commit/aee15462caeec2463d447810335ba8818baffa04)  
**Archive note:** Markdown rendition of the delivered 1 January report, archived after the original run. Findings and statuses are historical as of that review, not a fresh audit.

| Indicator | Reported result |
| --- | --- |
| Commits since previous reviewed revision | 503 (see limitations) |
| Next-version development | Advancing rapidly |
| Latest Next CI | Passed |
| Real-weather routing | Blocked |

## 1. Executive assessment

This has been a transformational development week for SailboatOS. The project has moved from extending the original concept demonstrator toward building a coherent next-generation yacht operating system.

The most significant achievement is the combination of contextual UI development and deterministic analytical capabilities into a usable development application.

**The principal technical bottleneck is now qualified real-world weather data, rather than UI development or synthetic routing algorithms.**

The next major milestone should be calculating and comparing a user-defined passage using actual, traceable wind and wave forecasts.

I would prioritize that milestone over further expansion of simulation infrastructure.

## 2. Strategic direction — major change from last week

The [previous weekly review](https://github.com/jimxer74/sailboat-os/blob/main/docs/reviews/2026-12-25-weekly-review.md) recommended completing integration of the original Voyage planner.

That recommendation has been superseded by your December 29 architectural decision.

| Previous direction | Current direction |
|--------|--------|
| Extend the existing application | Clean-slate contextual application |
| Integrate existing experimental features | Selectively reuse qualified capabilities |
| Feature-oriented screens | Sailing-process-oriented experience |
| Existing simulation framework | Richer, variable scenarios |
| Legacy integration and parity | Preserve v0.1 independently |
| Feature completion as primary objective | Practical skipper decision support |

The change is documented in [PR #86](https://github.com/jimxer74/sailboat-os/pull/86), [ROADMAP.md](https://github.com/jimxer74/sailboat-os/blob/aee15462/ROADMAP.md) and [AGENTS.md](https://github.com/jimxer74/sailboat-os/blob/aee15462/AGENTS.md).

### New primary experience

**Stay**

Weather protection, resources, cruising opportunities and life aboard.

**Plan**

Explore destinations, departure windows, routes and passage tradeoffs.

**Sail**

Active passage, watchkeeping, anticipation and arrival preparation.

Stay and Plan have received substantial implementation work. Sail remains the next major experience area to develop.

## 3. Development delivered this week

### Contextual UI and resource intelligence

| PR | Delivered capability |
|--------|--------|
| [#88](https://github.com/jimxer74/sailboat-os/pull/88) | Contextual at-anchor UI and simulation |
| [#90](https://github.com/jimxer74/sailboat-os/pull/90) | Battery and freshwater projections |
| [#93](https://github.com/jimxer74/sailboat-os/pull/93) | Conditional solar and demand schedules |
| [#95](https://github.com/jimxer74/sailboat-os/pull/95) | Resource autonomy presentation |
| [#99](https://github.com/jimxer74/sailboat-os/pull/99) | Independent resource components and Energy Now |
| [#102](https://github.com/jimxer74/sailboat-os/pull/102) | Configurable component placement |
| [#107](https://github.com/jimxer74/sailboat-os/pull/107) | Predictive energy trends |
| [#111](https://github.com/jimxer74/sailboat-os/pull/111) | Fuel and engine-hour presentation |
| [#115](https://github.com/jimxer74/sailboat-os/pull/115) | Solar charging performance assessment |
| [#136](https://github.com/jimxer74/sailboat-os/pull/136) | Unified Stay experience |

This is particularly well aligned with the earlier vision of integrating weather, energy, water, fuel and cruising decisions.

The resource calculations remain conditional on simulated or qualified fixture inputs. Actual onboard prediction accuracy has not been established.

### Strategic cruising and opportunity intelligence

| PR | Delivered capability |
|--------|--------|
| [#114](https://github.com/jimxer74/sailboat-os/pull/114) | Strategic cruising intent and revisions |
| [#118](https://github.com/jimxer74/sailboat-os/pull/118) | Cruising goal settings |
| [#119](https://github.com/jimxer74/sailboat-os/pull/119) | Forecast revision comparison |
| [#123](https://github.com/jimxer74/sailboat-os/pull/123) | Passage opportunities |
| [#128](https://github.com/jimxer74/sailboat-os/pull/128) | Expected arrival water and fuel reserves |
| [#131](https://github.com/jimxer74/sailboat-os/pull/131) | Departure opportunity windows |
| [#134](https://github.com/jimxer74/sailboat-os/pull/134) | Explicit departure selection |

These are meaningful steps toward the original Intelligent First Mate concept, without prematurely requiring an LLM.

### Passage planning

**Deterministic route alternatives**

Bounded route search, polar-based timing, current models, sail/motor comparisons and resource projections.

[#139](https://github.com/jimxer74/sailboat-os/pull/139) · [#144](https://github.com/jimxer74/sailboat-os/pull/144) · [#148](https://github.com/jimxer74/sailboat-os/pull/148)

---

**Passage comparison and inspection**

Wind and wave distributions, encounter timelines, point-of-sail presentation and comparison of alternatives.

[#145](https://github.com/jimxer74/sailboat-os/pull/145) · [#147](https://github.com/jimxer74/sailboat-os/pull/147) · [#181](https://github.com/jimxer74/sailboat-os/pull/181)

---

**Geographical planning**

Offline Ionian coastline screening, interactive maps, ordered waypoints and editable passage drafts.

[#152](https://github.com/jimxer74/sailboat-os/pull/152) · [#169](https://github.com/jimxer74/sailboat-os/pull/169) · [#172](https://github.com/jimxer74/sailboat-os/pull/172) · [#174](https://github.com/jimxer74/sailboat-os/pull/174)

---

**Temporal planning**

Optional departure and arrival constraints, remembered drafts and departure timelines.

[#177](https://github.com/jimxer74/sailboat-os/pull/177) · [#179](https://github.com/jimxer74/sailboat-os/pull/179) · [#190](https://github.com/jimxer74/sailboat-os/pull/190) · [#191](https://github.com/jimxer74/sailboat-os/pull/191)

The analytical foundation is becoming substantial. However, the geographical planning scenarios still rely on invented weather and vessel performance assumptions.

## 4. Functional maturity

Verification below refers to bounded software, fixture or CI evidence, not operational certification.

| Capability | Current maturity |
|--------|--------|
| Next-version application | Implemented; CI verified |
| Contextual Stay experience | Implemented |
| Configurable layouts | Implemented |
| Energy and freshwater projections | Implemented; fixture evidence |
| Fuel autonomy | Implemented; simulated |
| Electrical Signal K replay | Implemented; fixture evidence |
| Strategic cruising intent | Implemented |
| Departure opportunity analysis | Implemented; synthetic weather |
| Route search and polar calculations | Implemented; synthetic models |
| Offline Ionian geographical study | Implemented; bounded evidence |
| Interactive passage drafts | Implemented |
| Wave exposure comparison | Implemented; model limitations |
| Real forecast validation adapter | Implemented; synthetic tests |
| Controlled real forecast capture | Implemented; disabled |
| Actual real-weather Next routing | Not established |
| Live onboard Signal K integration | Unverified |
| Next-version operational Watchkeeper | Planned |
| Local conversational AI | Planned |
| Self-learning vessel model | Planned |
| Autonomous steering | Not authorized |

## 5. Main blocker: real-weather routing

(Highest development priority)

The work in [#183](https://github.com/jimxer74/sailboat-os/pull/183) and [#185](https://github.com/jimxer74/sailboat-os/pull/185) has created a defensible foundation for acquiring and qualifying real forecasts.

It has not yet established a usable real-weather routing capability.

### Specific findings

The source implementation in `apps/next/src/passage-weather/single-run.ts` validates explicit ICON Global forecast-run identities, request coordinates and response metadata.

The documented limitations include:

- No matching real Single Runs capture was available in the audited local weather archive.
- Forecast initialization time must not be confused with publication or retrieval time.
- Gust interval semantics become more restrictive beyond forecast lead hour 78.
- Wind-grid samples do not establish continuous route coverage.
- A supported wave/current archive contract remains unverified.
- The existing adapter intentionally retains `routeEligible: false`.

The shared weather-service capture implementation has been merged, but the installed service has no enabled capture policy. The PR reports that no live request was made.

**[Issue #188 — Real forecast verification and marine coverage decision](https://github.com/jimxer74/sailboat-os/issues/188) is the correct immediate next task.**

Relevant sources:

[Weather qualification README](https://github.com/jimxer74/sailboat-os/blob/aee15462/apps/next/src/passage-weather/README.md) · [Single-run implementation](https://github.com/jimxer74/sailboat-os/blob/aee15462/apps/next/src/passage-weather/single-run.ts)

## 6. Signal K integration

There has been meaningful progress in selectively reusing the original Signal K architecture.

PRs [#98](https://github.com/jimxer74/sailboat-os/pull/98) and [#101](https://github.com/jimxer74/sailboat-os/pull/101) establish isolated electrical replay and connect qualified readings to Energy Now.

The implementation explicitly distinguishes:

| Data | Current evidence |
|--------|--------|
| SmartShunt bank voltage/current/SoC | Repository bindings and replay |
| Renogy individual battery currents | Simulated bindings |
| Victron solar controller readings | Candidate mappings and fixtures |
| Wind generator output | Fixture-only |
| DC-DC charger output | Fixture-only |
| Shore charger output | Fixture-only |
| Actual live publishers | Not verified |

The electrical model correctly avoids several important accounting errors, including summing individual battery currents together with total bank current, and treating solar panel-side power as battery charging power.

Source: [Electrical replay contract](https://github.com/jimxer74/sailboat-os/blob/aee15462/apps/next/src/telemetry/README.md).

The next step should eventually be qualification against actual onboard telemetry, not adding more assumed hardware mappings.

## 7. Offline operation

The next-version architecture is aligned with offline-first development.

New offline map work includes:

- [#122](https://github.com/jimxer74/sailboat-os/pull/122): map architecture feasibility.
- [#129](https://github.com/jimxer74/sailboat-os/pull/129): isolated offline MapLibre viewer.
- [#135](https://github.com/jimxer74/sailboat-os/pull/135): shared verified Ionian map detail.

The map approach is deliberately limited to geographical intelligence rather than attempting to replace the yacht's chartplotter.

### Remaining limitations

| Area | Outstanding verification |
|--------|--------|
| Offline geographical coverage | Broader regions and missing coverage behavior |
| Mobile LAN access | Actual phone testing |
| Raspberry Pi performance | Rendering, storage and resource usage |
| Weather availability | Qualified offline forecast reuse |
| Automatic map coverage | Provider, licensing and acquisition decisions |
| Full system resilience | Disconnected cold start and endurance |

A specific technical concern is documented in the geographical study README: plain HTTP access over the phone's local Wi-Fi may prevent browser cryptographic verification of map assets.

This is a documented potential limitation, not a regression I reproduced.

Source: [Geographical planning implementation](https://github.com/jimxer74/sailboat-os/blob/aee15462/apps/next/src/passage-geography/README.md).

## 8. Safety architecture assessment

The current direction remains sound, but it is important to distinguish a simulated safety presentation from an operational safety service.

**Independent deterministic safety**

Existing alarm and monitoring foundations must remain independent of UI navigation, AI and optional services.

**Predictive intelligence**

Deterministic calculations increasingly support energy, resources, weather opportunities and passage alternatives.

**Human oversight**

The skipper selects alternatives and executes decisions. No autonomous vessel control.

### Anchor monitoring

The source in [`apps/next/src/anchor.ts`](https://github.com/jimxer74/sailboat-os/blob/aee15462/apps/next/src/anchor.ts) explicitly describes the anchor picture as a visualization, not an alarm.

Positive characteristics include rejection of stale or impossible positions and distinction between missing AIS information and absence of nearby vessels.

Nevertheless, an operational anchor alarm requires independent execution and notification delivery. The Next UI does not itself establish that capability.

### Raymarine Quantum radar

The existing limitation remains applicable:

- The Wi-Fi-only Quantum radar remains connected to the Axiom.
- SailboatOS must not intercept or bridge that connection.
- AIS-based visualizations do not establish complete situational awareness.
- No new supported radar integration was established in this review.

### AI decision support

The deterministic-first approach is proving valuable. Many of the intended First Mate functions can be implemented as transparent calculations before introducing a local LLM.

An eventual AI layer should interpret and discuss these qualified results, not independently generate safety-critical calculations or silently override them.

## 9. New review findings

### Finding 1 — Departure-window interpolation

(Review before merge)

[Open PR #192](https://github.com/jimxer74/sailboat-os/pull/192) proposes unifying the weather-window visualization in Stay and Plan.

Its description states that an omitted departure hour can be included in a window when the surrounding hours have the same result and weather exists for the omitted hour.

This deserves focused verification.

Similar neighboring outcomes do not necessarily establish that an unevaluated departure has the same route feasibility, gust exposure, arrival time or resource margins.

**Acceptance criterion:** either calculate the omitted departure or distinguish the interpolated interval from explicitly evaluated feasibility. Never silently present untested departure times as confirmed within limits.

This is a review concern based on the PR description, not a reproduced defect.

### Finding 2 — Multi-waypoint resource estimates

The same PR reports that routes of three or more points can have unknown fuel and water estimates.

Displaying unknown status is appropriate. However, it limits the usefulness of realistic multi-waypoint passage planning.

Resource calculations should use the entire timed route, including motoring, waiting and arrival reserves, rather than assumptions tied to a two-point passage.

### Finding 3 — Isolation-test coverage

The inspected [`isolation.test.ts`](https://github.com/jimxer74/sailboat-os/blob/aee15462/apps/next/test/isolation.test.ts) checks selected source directories for prohibited networking, persistence and browser behavior.

The inspected enumeration covers top-level source files and selected telemetry and energy directories, rather than recursively covering all newer modules.

As map, weather and passage modules expand, this test's coverage should be reassessed.

This does not establish that unauthorized network access exists; it identifies a limitation in the test's ability to demonstrate isolation.

### Finding 4 — Issue status reconciliation

Several implementation PRs are merged while their corresponding roadmap issues remain open.

Examples include geographical routing, waypoint routing, timing controls and wave exposure.

Some open issues may correctly represent outstanding acceptance criteria. Others may be ready for closure. A lightweight reconciliation would help avoid duplicated assignments and misleading progress reporting.

## 10. Tests and CI

**Latest main CI — [Run 52967976311](https://github.com/jimxer74/sailboat-os/actions/runs/52967976311)**

Exact reviewed revision: aee15462

---

The skipped legacy checks are consistent with the new scoped CI policy in [`scripts/ci-scope.mjs`](https://github.com/jimxer74/sailboat-os/blob/aee15462/scripts/ci-scope.mjs).

PR #192 additionally reports 488 passing tests, successful typechecking/build and browser checks at phone and desktop widths. These are author-reported results for the open PR, not independently verified test counts for main.

**I did not execute any tests during this weekly review.** I inspected GitHub Actions job and step results and selected source/test implementations.

## 11. Ranked next development priorities

### 01. Qualify actual forecast acquisition

P0 · Codex · [#188](https://github.com/jimxer74/sailboat-os/issues/188)

Establish the smallest credible real wind and wave data acquisition path.

Acceptance: explicit provider access and quota, owner-approved bounded capture, immutable original response, verified units and timestamps, defensible coverage and no inferred metadata.

---

### 02. Deliver the first real-weather Plan experience

P0 · After forecast qualification

Calculate a user-defined geographical passage using actual qualified forecasts.

Acceptance: meaningful departure alternatives, wind/wave exposure, sail/motor timing, traceable forecast basis, explicit coverage gaps and offline reuse without hidden acquisition.

---

### 03. Finish departure-window and resource consistency

P1 · [#192](https://github.com/jimxer74/sailboat-os/pull/192)

Acceptance: no unsupported feasibility interpolation, consistent Stay/Plan semantics, whole-route resource accounting and clear unknown states.

---

### 04. Begin the Sail experience

P1 · Next major UI milestone

Acceptance: explicit human passage activation, active route progress, weather changes, sail-state awareness, prioritized watchkeeping proposals and independent alarm boundaries.

---

### 05. Verify safety and offline foundations

P1 · Before operational integration

Acceptance: independent alarms across page changes and failures, stale-data handling, disconnected operation, simulation/live isolation and restart recovery.

---

### 06. Incremental codebase consolidation

P2 · [MAINT-01 #182](https://github.com/jimxer74/sailboat-os/issues/182)

Acceptance: identify actual redundant paths, preserve v0.1 and qualified reusable components, strengthen test coverage and remove only demonstrated dead code.

## 12. Sources, limitations and archive status

The private repository was accessible through the authenticated GitHub integration. I retrieved the previous archived review, main revision, commit comparison, recent PRs and issues, selected implementation and test files, roadmap documents and CI results.

Limitations:

- The 503 commits represent the comparison from the previous reviewed SHA, not an exact seven-day substantive commit count. Documentation and archive commits have not been separately counted.
- I did not complete an exhaustive audit of every changed file or retrieve all four individual scientific peer reviews.
- Current Windows runtime state, actual phone behavior, onboard hardware and live vessel data remain independently unverified.
- Provider documentation claims in repository research were not independently revalidated against current public sources during this review.
- No software tests were executed.

**Archive status:** The original review did not complete its repository write. This historical report was subsequently archived at `docs/reviews/2027-01-01-weekly-review.md`; no new review or software testing was performed for the archive.

## Overall conclusion

The project is making substantial progress, and the decision to preserve v0.1 while developing a clean-slate contextual application appears justified by the implementation delivered this week.

The next version is beginning to resemble the intended comprehensive yacht intelligence system rather than a collection of separate features.

**The priority for the coming week should be moving Plan from synthetic feasibility to actual weather-informed passage planning.** That is the most valuable next step toward evaluating SailboatOS against real sailing decisions.
