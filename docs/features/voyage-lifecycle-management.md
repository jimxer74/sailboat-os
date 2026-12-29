# Voyage Lifecycle Management — saved plans, activation and operational context

**Owner-approved design · 28 December 2026 · P1 shared product enabler.** Documentation and roadmap approval only; not an agent assignment, implementation acceptance, provider authorization or operational release. Follow [AGENTS.md](../../AGENTS.md), [DELIVERY.md](../../DELIVERY.md) and [SAFETY.md](../../SAFETY.md).

**Current maturity (29 Dec):** VL-01 (#77) and VL-02–06 (#85) merged; see [as built](#as-built-vl-02-to-vl-06-28-december-2026-awaiting-owner-test). Browser-local storage and simulated-only tracking; shared persistence, device consistency and broader consumption remain. The next version may selectively reuse lifecycle logic and semantics; no legacy record migration, runtime integration or state synchronization required. Physical situation is distinct from selected/active intention; maintain coherent authority within the new version. No automatic activation. ROADMAP determines next task.

## 1. Purpose and current gap

Close the loop from planning a potential passage to monitoring its execution and learning from the outcome. The skipper can plan several routes in advance, save selected alternatives, retrieve them later, explicitly start a passage and let Watchkeeper assess developments against the skipper's confirmed intentions. Voyage Intelligence evaluates alternatives; the skipper decides and executes.

Historical pre-implementation review at [30d4459](https://github.com/jimxer74/sailboat-os/tree/30d44592b91100dd5d957f79989b1dd6c4f12298): supported MapLibre calculates and selects alternatives and reuses cached weather, but no durable saved-plan library or explicit activation/shared active-passage contract was found in the reviewed planner and Watchkeeper entry points. The legacy demo's “Active passage” summary describes a planning result, not a confirmed operational lifecycle. [Rolling routing](voyage-rolling.md) is an engine foundation; [PR #33](https://github.com/jimxer74/sailboat-os/pull/33) was then unmerged; now closed with integrated bounded replacements (#66/#70/#71/#85). This design does not assert runtime verification or that every feature below exists.

## 2. Skipper workflow

1. **Plan:** use the normal MapLibre wizard to define departure/destination/waypoints, timing, weather and constraints and compare routes. Select a result and choose **Save passage**; name it, retain the exact selected geometry and calculation evidence. Multiple saved alternatives are allowed (e.g. Menorca–Sardinia departure windows and a separate coastal passage).
2. **Saved passages:** browse, reopen, duplicate, revise, archive or delete eligible plans. Show last calculation, planned departure, forecast validity and evidence limitations without downloading weather automatically. Opening/editing a plan does not activate it. A recalculation creates a new revision; preserve the old one.
3. **Select next passage (optional):** nominate a saved revision as the next intention for preparation; not underway. First Mate may use it for a departure brief.
4. **Activate / Start passage:** explicitly confirm the chosen plan revision, actual departure or start time, current position/quality, intended remaining waypoints, relevant vessel/sail state and reviewed constraints. Show differences from the original assumptions, stale/missing forecast, off-route position and unsupported sections. Offer a review/recalculation when needed, but permit recording actual departure with degraded/unknown assessment clearly shown; invalid geometry/identity or conflicting active state must not be accepted. Activation records skipper intent only, not readiness or permission to navigate. No automatic live download or control command.
5. **Monitor:** show Active Passage in Voyage and Watchkeeper, with destination, current plan/revision, progress, next waypoint, planned vs updated ETA (where supported), deviations, forecast age and limitations. Evaluate relevant upcoming decisions, not every minor difference. Independent alarms and lookout remain mandatory.
6. **Reassess:** compare new qualified evidence to the current plan; present alternatives and why review is needed. The skipper explicitly accepts a proposed revision or retains the current intent with unresolved concerns visible. Preserve original baseline, previous revisions and actual track. Never silently reroute or erase a known concern.
7. **Finish or divert:** suspend/resume, complete or abandon explicitly; a diversion is a new revision or linked replacement passage confirmed by the skipper. Record outcome, time and reason; prepare a debrief and planned-vs-observed evidence for future vessel learning.

## 3. Lifecycle and invariants

| State | Meaning / transition |
| --- | --- |
| Draft | Editable working planning input; not a selected operational route. |
| Saved | Durable candidate revision, available for later use. |
| Selected | Optional confirmed next intention, not active. May return to Saved. |
| Active | Explicitly started execution instance referencing an immutable plan revision. |
| Suspended | Execution interrupted; retains identity/history. Explicit resume and context review required. |
| Completed | Skipper confirms finish; preserve history and debrief. |
| Abandoned | Skipper cancels or replaces execution; preserve reason and linked diversion. |

The lifecycle is conceptual: distinguish candidate plan/revision records from execution instances. Starting the same saved route on another day creates a new execution ID. Keep at most one active execution per vessel/context; suspended executions must never resume implicitly or create competing active contexts. Switching active passages is one explicit atomic transition, with disposition of the previous execution. Editing/deleting a library entry must not silently affect an active or historical revision; archive or reject deletion while referenced. A plan selection, page change, GPS movement, ETA expiry, advisory acknowledgement, reconnect or restart never starts, completes or switches a passage by itself. Retain transition event, UTC time, actor/source, prior/new revision and reason; reject stale concurrent mutations.

## 4. Shared logical contracts

Reuse existing TypeScript geometry, schedule, quality, forecast, vessel and advisory contracts; names below are proposed logical types, not mandatory services or final schemas. Use versioned, bounded, runtime-validated records, explicit units/UTC and stable IDs.

| Contract | Minimum fields and extensions |
| --- | --- |
| PassagePlan | Plan ID, revision ID, schema version, name, created/calculated time; original ordered waypoints and exact selected evaluated track/legs; coordinate frame and units; planned departure/window, arrival/leg timing and route option identity; weather/constraint settings, calculation mode and provenance; forecast snapshot reference and validity; polar/source and assumptions; unavailable fields explicit. Later: sail configuration schedule, work costs, resilience/margins, resources, alternative destinations and contingency references. |
| ActivePassage | Execution ID, vessel/context ID, state, original plan revision, current confirmed revision, actual start, confirmed position/time and quality, outstanding waypoint intent, lifecycle event history and operator confirmation. No writable equipment fields. |
| PassageProgress | Execution/revision ID, observation/source and receipt times, fix/quality, route match/leg, along-track and cross-track evidence, distance remaining, observed speed, completed legs, updated ETA/range and assumptions/coverage. Unknown when evidence insufficient or geometry ambiguous. |
| PassageReassessment | Execution and base plan revision, evidence/forecast revision, reason, changed constraints/margins, proposed alternative revision(s), assessed vs unknown exposure, decision validity and status (open/accepted/rejected/withdrawn/expired), timestamps and skipper-confirmed disposition. Acceptance uses compare-and-set on the current execution/revision; superseded proposals cannot overwrite current intent. |

Keep skipper objectives (hard constraints vs preferences), original baseline, confirmed intent, observations, computed projections and hypothetical alternatives separate. Store forecast evidence immutably or by durable local reference; archive expiry is distinct from current validity. No requirement for every later field in the MVP. Unknown is not zero; distinguish timing-only, simulated, estimated, forecast and observed. Do not copy short-lived forecast cache state into a misleading permanent “fresh” flag.

## 5. Consumers and responsibilities

| Consumer | Use |
| --- | --- |
| Voyage Planning | Creates/revises candidate plans, renders saved library, evaluates alternative geometry/timing; no implicit activation. |
| Shared lifecycle module | Owns durable plan/revision and execution state, explicit transition validation and read-only snapshots/events for consumers. Single source of truth. |
| Watchkeeper | Reads current confirmed intent and progress; correlates deviations, upcoming weather/reefing or sail-state review, ETA/daylight objective changes, traffic context and evidence gaps. Keeps relevant decision cards bound to execution, plan and evidence revision. No route changes on acknowledge/snooze. |
| Proactive Weather | Compares qualified forecasts against active route/time envelope; can also monitor saved intentions/locations without an active passage. Proposes reassessment, never activates a route. |
| First Mate | Uses selected/active context for preparation, phase, approach, workload, handover and debrief. Arrival or checklist state does not silently complete a passage. |
| Vessel / Digital Twin | Provides versioned vessel capabilities, sail inventory, performance and energy estimates; compares actual vs expected under matching conditions and quality. |
| Recorder / logbook | Links time-series, actual track, sail/environment context and decision events to execution/revision IDs; records gaps, interruptions and outcome without affecting alarms. |

Example: a later forecast makes a previously comfortable departure less favorable, or actual speed puts daylight arrival at risk. Watchkeeper shows the evidence and asks for review; Voyage evaluates alternatives; accepting a revised plan changes shared intent explicitly. A traffic advisory remains subject to independent observations, COLREG responsibilities and human judgement; intended track alone is not safe manoeuvre evidence.

## 6. Implementation and persistence

Begin with an additive shared module in the existing application; no new microservice, deployment mode or orchestration required. Inspect existing storage and recorder patterns before choosing the local persistence mechanism. Use atomic validated transactions for activation/switching, versioned schema and bounded retention; distinguish plan library/history from disposable weather caches. Preserve data across reload and service restart; provide recoverable backup/export and migration strategy before onboard reliance. Test storage denial, corrupt/unsupported records, interrupted writes, stale concurrent tabs and recovery. If persistence fails, clearly report unsaved/unknown state and preserve the last valid record; never fabricate successful activation or silently resume a different passage.

Desktop playback and operational contexts must be isolated by actual storage/runtime boundaries. No desktop simulated route becomes an operational active route. A persisted execution restored after restart is a last-confirmed intent, not proof of current motion or fresh conditions; request review when context is stale. Independent alarms continue regardless of absent, suspended, corrupt or inaccessible passage data. Integrate with current normal Windows MapLibre and Watchkeeper entry points, not deprecated demo or standalone Preview.

Progress starts with deterministic position-to-route matching on reviewed geometry, explicit thresholds and quality; no automatic waypoint advancement through ambiguous crossings or gaps. Distinguish intended route deviation from actual navigational hazard and avoid steering advice based solely on cross-track error. Use existing rolling routing for supported remaining segments, preserving unknown horizons. Reassessment must validate comparability, stable series/revision chronology, actual route and assumption binding, stress-only changes, persistent breaches and bounded inputs before allocation (see [#33 independent review](https://github.com/jimxer74/sailboat-os/pull/33#issuecomment-7882865917)). Do not extend gust qualification or background acquisition by implementing lifecycle management.

## 7. Original P1 slice requirements — VL-01–06 merged, verify residuals

| Slice | Deliverable and completion check |
| --- | --- |
| VL-01 | Save/name/reopen/revise/archive a selected MapLibre result with exact geometry and essential provenance; two independent plans, restart/offline retrieval, no automatic forecast fetch and no accidental activation. |
| VL-02 | Explicit Start passage, one persistent active execution, review of stale/missing evidence, switch/suspend/resume and revision binding; restart and conflicting updates tested. |
| VL-03 | Read-only active context in normal Watchkeeper: destination, plan revision, intended route/constraints and planned ETA where known; clear no-active/degraded/suspended state; invalidate route-related decisions on change. |
| VL-04 | Deterministic progress and deviation from replayed observations; planned vs observed/updated ETA, unknown/gap handling, off-route and ambiguous leg tests. |
| VL-05 | Compare current and revised forecasts and present proposed plan changes using corrected #33 and E08 where suitable; skipper acceptance only, no silent replacement or unauthorized acquisition. |
| VL-06 | Explicit completion/abandonment and basic debrief; correlate recorder/history, original vs revised plan and actual performance; retain referenced revisions and distinguish unavailable data. |

Prioritize VL-01–03 early in existing Voyage integration, after the current selected slice finishes, before advanced forecast-driven Watchkeeper and continuous reassessment. These do not depend on advanced sailplan optimization, LLM or camera hardware; extend the saved-plan contract additively as E09 and other experiments become real product features. VL-04–06 follow evidence and capacity; no change to May stabilization or earliest June 2027 onboard commissioning. Keep one task at a time; no automatic dispatch. Focused independent review for shared contracts/data integrity and safety-sensitive changes.

## 8. Acceptance and exclusions

Original v0.1 integrated acceptance scenario (reference; adapt only relevant checks for next-version use): save two distinct candidate routes in MapLibre; restart offline; reopen one, explicitly activate it with visible expired forecast status, open Watchkeeper and see the same execution/revision; simulate progress, missing GPS and material plan changes; verify unrelated independent alarms unchanged; switch only after explicit confirmation; finish and preserve original and revised history. Verify cancellation, unsupported data, failed persistence and concurrent changes; no vessel commands or network requests caused merely by save/reopen/activate. Report actual Windows app evidence separately from fixtures and automated tests.

Advisory only. No chartplotter route push, autopilot control, autonomous navigation, automatic physical actions, automatic activation/diversion, unattended watch or operational notifications. Activation is not a safety clearance; no “all clear” inferred from positive margins or silence. Qualified provider restrictions, independent alarms, proper lookout, independent navigation equipment, existing safety/release requirements and owner authority remain unchanged.

## As built: VL-02 to VL-06 (28 December 2026, awaiting owner test)

- **Where:** `voyage-active-passage.ts` holds the record and its only transitions, `voyage-passage-runtime.ts` is shared by the planner and Watchkeeper, and `watchkeeper-passage.ts` is the read-only text Watchkeeper receives.
- **Storage:** this browser only, desktop playback only. A laptop and a phone each have their own active passage. Saving needs localhost or HTTPS.
- **Simulated data only:** with real or unknown boat data the passage is neither tracked nor shown.
- **Progress rules:** off the track beyond 1 NM; positions older than the GPS limit are unknown; after a gap over 10 minutes, waypoints passed meanwhile need the skipper's confirmation. The rules concern the planned track only, not hazards.
- **Practice positions** replay a pretend boat through the same rules. They are labelled and never stored.
- **Forecast check:** samples the rest of the saved track, moved by the current delay. Saved weather costs nothing; a download needs a press on a button showing its cost. Gusts and currents are not compared.
- **Not built:** sharing the active passage between devices, duplicate and delete in the saved library, sail plan in the record beyond a declared sail state, use by First Mate, and any use with live boat data.
