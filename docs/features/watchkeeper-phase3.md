# Watchkeeper phase 3: advisory watchkeeper

**Historical phase record — 29 Dec alignment:** retain the implemented technical/evidence contract and earlier test records. Later Watchkeeper validity, timeline, reported-action and simulated passage integration are in main; use the [current feature status](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) and [roadmap](../../ROADMAP.md) for present maturity/order. Earlier phase gates, UI controls and delivery instructions below describe their original slice, not current assignments. No safety authorization changed.

**Design and implementation history · 13 December 2026 · Current status reconciled 22 December 2026 · Browser advisory and local decision UI; no vessel command path.**

**Current status:** [main.ts](../../apps/web/src/main.ts) wires the observer/advisory bridge to the normal app; [watchkeeper-view.ts](../../apps/web/src/watchkeeper-view.ts) includes manual context/sail state, simulated scenario replay, decision cards, accept/cancel/acknowledge/snooze and in-memory history. [watchkeeper-actions.ts](../../apps/web/src/watchkeeper-actions.ts) uses the display-only executor, not an autopilot adapter. The staged sections below describe successive historical implementations; earlier control inventories are not current. Source and test definitions inspected at [0105287](https://github.com/jimxer74/sailboat-os/tree/0105287bbd96b801d4d84a606e6e3c385f2598a9); no tests or Windows runtime executed in this reconciliation. See [engineering backlog E02–E03/E07](../engineering-reconciliation-backlog.md) and [target human interface](watchkeeper-human-interface.md).

This is the Phase 3 slice of the [Intelligent Watchkeeper specification](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md). It consumes the [phase 2 observer](watchkeeper-phase2.md) output and does not change phase 1 or phase 2 code.

Phase 3 is finished in code when:

1. Open developing concerns combine into one skipper-review advisory with provenance.
2. Review options are projected against every valid tracked contact, and an option that would bring a second contact too close is marked conflicted, naming that contact and its projected CPA and TCPA.
3. Missing, stale, invalid or unverified constraints suppress options and say exactly what is missing, while the hazard is still described.
4. Advice that no longer holds is withdrawn at the instant it stops holding, with a reason.
5. No command is emitted, and the same fixture gives the same advisories on every run.

Reviewing outcomes with skippers and observed recordings remains open. Panel integration was added subsequently (see below).

## Files

| Path | Role |
| --- | --- |
| `apps/web/src/watchkeeper-advisory.ts` | `createAdvisor`, `advise`, `adviseGuarded`, `runAdvisory`, option evaluation, suppression, withdrawal, and the narration seam (`narrateAdvisory`, `templateNarrator`, `renderAdvisorySummary`). |
| `apps/web/test/watchkeeper-advisory.test.ts` | Replay tests for every acceptance criterion. |

In the original pure-module slice, no shared file changed. `ais.ts`, `watchkeeper-evidence.ts`, `watchkeeper-observer.ts`, `watchkeeper-reference.ts`, `watchkeeper-view.ts`, the alarm engine and all voyage files are untouched. The module imports only `./ais` (`cpaTcpa`) and `./watchkeeper-*`.

## Architecture

`advise(state, observation, instant, { constraints })` is a pure reducer. It takes the phase 2 `Observation` and the evidence instant it came from (for raw contact positions and own wind angle) and returns the next `AdvisoryState` and an `AdvisoryOutput`: the current advisory (or none), the advisories withdrawn at this instant, and events. It rejects an observation from another watch or origin, a time mismatch, and time going backwards. `runAdvisory(fixture, options)` replays a fixture through the observer and the advisor.

There is at most one current advisory per watch. It is identified `<watch id>#<n>`.

| Kind | When | Status |
| --- | --- | --- |
| `traffic` | At least one `contact-closing` concern is open for a valid contact with a CPA ahead in time. The primary is the one with the earliest TCPA (then smallest CPA, then id). Wind and course-change concerns join it. | `options` or `suppressed` |
| `conditions` | Only wind or course-change concerns are open. | `brief` (no manoeuvre question) |

Each record carries the primary contact (range, bearing, bearing relative to heading or COG, side, CPA, TCPA), other valid traffic, contacts not assessed and why, the contributing concerns with their phase 2 evidence, options, the option listed first, suppression reasons, caveats, the list of changes, and provenance: origin, watch id, assessment time, evidence time span, concern keys, the five source qualities, the degraded flag and the constraints as given. Every record has `reviewOnly: true`.

Events are `advisory-opened`, `advisory-updated`, `advisory-suppressed` and `advisory-withdrawn`. An update is emitted only when something material changes (concerns, status, primary, option outcomes, option listed first, suppression reasons). Numbers refresh silently, as phase 2 evidence does. Changes accumulate for the life of an advisory, so the reason an earlier advisory was withdrawn stays visible.

## Options and the second-contact conflict

When a traffic advisory is not suppressed, six bounded options are projected with `cpaTcpa` from `ais.ts` against every valid contact, assuming the change is made at once and every contact holds course and speed.

| Option | Projection |
| --- | --- |
| `hold` | Present course and speed. Baseline only, never listed first. |
| `starboard-15`, `starboard-30` | COG + 15° or 30°, same speed |
| `port-15`, `port-30` | COG − 15° or 30°, same speed. Carries a COLREGs care note when the primary is ahead or to starboard. |
| `reduce-speed` | Same course, 50% speed. Notes that slowing under sail needs sail handling Watchkeeper does not verify. |

Each option gets an outcome, in this priority:

| Outcome | When |
| --- | --- |
| `conflicted` | Another tracked contact would have a projected CPA under the review distance (0.5 NM) within 30 minutes. Each conflict names the contact and gives projected CPA and TCPA and the same contact's CPA and TCPA if course is held. |
| `sailing-check` | The projected true wind angle (present boat-relative angle minus the alteration) is within 20° of dead downwind (`near-gybe`) or inside 35° (`head-to-wind`). |
| `insufficient` | The primary's projected CPA stays under the review distance within 30 minutes. |
| `clear` | None of the above. |

The option listed first for review is the first `clear` option in `optionOrder` (starboard 30°, starboard 15°, reduce speed, port 30°, port 15°). If none is clear, the advisory says so. A larger projected CPA alone never makes an option clear: it must also leave every other contact clear and pass the wind-angle check. These sensitivities live in `DEFAULT_ADVISORY_CONFIG`. They are review distances, not alarm limits, and the AIS display limits and the alarm engine are not read or changed.

## Constraint suppression

Options are shown only when all of these hold. Otherwise the advisory is `suppressed`, `options` is empty and `suppressedReasons` lists every failing item in fixed order. The hazard (primary, concerns, coverage) is still described.

| Required | Reason when not met |
| --- | --- |
| Own fix, own motion, heading and wind all `valid` | `own-fix-stale`, `heading-missing`, `wind-invalid`, … |
| Primary contact `valid` | `primary-contact-stale`, `primary-contact-dropped`, … |
| Every other present contact `valid` (otherwise a conflict cannot be ruled out) | `contact-stale:<id>`, … |
| `seaRoomVerified`, `depthClear`, `visibilityClear`, `windLimitsKnown` explicitly `true` in `constraints` | `sea-room-unverified` when absent or null, `depth-not-clear` when false, … |

The external constraints default to unverified, so with no context given every traffic advisory is suppressed. `requiredConstraints` in the config can narrow the list; the data-quality requirements cannot be turned off.

## Withdrawal

An advisory is withdrawn at the instant any of these happens, with the reason recorded on the record and in the event. The withdrawn record keeps its hazard brief, loses its options, and lists what is missing at that moment.

| Reason | When |
| --- | --- |
| `cleared` | The primary passes its closest point, or stops closing while outside the AIS warning limits, or no concern remains. Withdrawal does not wait for the phase 2 exit hysteresis. |
| `input-stale`, `input-missing`, `input-invalid` | The primary's closing concern closes because an input was lost, or options become suppressed because a required input was lost (for example heading). |
| `contact-dropped` | The primary contact drops. |
| `option-conflicted` | The option listed first now conflicts with a contact (for example a new vessel appears). |
| `option-invalid` | The option listed first no longer clears the primary or now fails the wind-angle check. |
| `constraints-unverified` | Options become suppressed because an external constraint is no longer confirmed. |
| `primary-changed`, `superseded` | Another contact becomes the primary, or a conditions brief gives way to a traffic advisory. |

If the hazard continues, a new advisory opens at the same instant with `supersedes` pointing at the withdrawn one and its first change reading "Earlier advisory … withdrawn (reason): detail". Suppressed advisories that become unsuppressed update in place, because nothing stale is being retracted.

## Narration seam

`AdvisoryNarrator` is `{ name, narrate(advisory) => { headline, lines } }`. `narrateAdvisory(record, narrator?)` gives the narrator a deep-frozen copy, checks the output (non-empty headline, at most 40 lines of at most 600 characters) and falls back to the built-in `templateNarrator` if the narrator throws, tries to modify the record, or returns anything malformed. The template follows the specification's worked example: hazard sentence, wind change, "Radar tracks are unavailable.", degraded sources, what changed, options or what is withheld, and "Skipper review — … No course change has been sent."

A future local language model (for example on a Jetson) may only implement `AdvisoryNarrator`. It sits after the reducer and receives text-only output rights. It cannot alter geometry, conflicts, suppression, withdrawal, or anything else in the record, and the deterministic template remains the default and the fallback when no model is running.

## Safety

- No output key names a command, steering, the autopilot, a route, an acknowledgement or an alarm limit. A test walks every key.
- Only the four advisory event types exist.
- `adviseGuarded` catches any failure, returns the previous state unchanged and reports it. The observer, AIS display and alarm engine do not depend on the advisor.
- `services/alarm-engine/src` has no reference to the watchkeeper, and the advisory module imports only `./ais` and `./watchkeeper-*` and does no I/O.

## Tests

Fixture: own ship north at 6 kn, heading 000. A crosser on the starboard bow heading 330 at 8 kn turns to 270 at 120 s, giving a CPA of 0.35 NM about 17 minutes later. Instants every 30 s.

| Scenario | Checks |
| --- | --- |
| Worked example: wind 17 kn from the port quarter, rising to 23.5 kn and backing 16° from 210 s | Traffic advisory opens at 180 s with options, starboard 30° listed first, port options insufficient. At 270 s starboard 30° projects near a gybe: advisory withdrawn `option-invalid` and a new one opens listing starboard 15°. Wind rise and shift join it as updates at 360 s and 390 s. Provenance and template narration checked line by line. |
| Second-contact conflict: a second vessel southbound 1500 m to starboard | Starboard 30° would clear the crosser but is `conflicted` with "Second", projected CPA under 0.5 NM while holding course passes clear. Starboard 15° is listed first; reduce speed is clear. No withdrawal. |
| Target turns away at 270 s | Withdrawn `cleared` at 300 s; afterwards only a conditions brief with no options. |
| Second vessel appears at 240 s | Starboard 30° was listed first; withdrawn `option-conflicted` naming "Second"; replacement lists starboard 15°. |
| Heading lost at 270 s | Withdrawn `input-missing`; replacement `suppressed` with `heading-missing`, hazard still described. |
| Own fix stops at 270 s | Withdrawn `input-stale` at 300 s with `own-fix-stale` listed; no options afterwards. |
| Whole feed stops | Phase 2 `expire` 20 s later; withdrawn `input-stale`. |
| No constraints given | Suppressed with all four unverified constraints; narration says what is withheld. Partial constraints and heading missing from the start give exact reasons. |
| Determinism and origin | Same fixture twice gives identical JSON. The observed copy differs only in origin. |
| Guarded step, purity | Wrong origin or time fails cleanly with state unchanged; `advise` does not mutate its input. |
| Narration seam | A narrator that mutates the record or returns malformed output falls back to the template; the record is unchanged. |
| Safety | Key scan, event types, alarm-engine isolation, imports. |

## Panel integration (historical initial panel)

The initial panel behavior below is retained for implementation history. Subsequent sail-state, replay and decision-first additions supersede its control inventory.

`createWatchkeeperBridge` in `watchkeeper-view.ts` runs the advisor next to the observer. No shared file changed: `main.ts` already samples every 2 s and calls `tick` through the bridge.

| Item | Behaviour |
| --- | --- |
| Stepping | Every `sample` and `tick` (`expire`) feeds the new observation and its instant to `adviseGuarded`. |
| Reset | A new watch (first sample, switch between simulated and observed, or a clock that steps backwards) starts a fresh advisor and clears the confirmations. |
| Failure | If the advisor step fails the panel shows "Advisory stopped: … Deterministic alarms keep running independently." and hides the advisory instead of showing it as current. The observer sections keep rendering. If the observer itself has stopped, the advisory is withheld too. |
| Context | Four checkboxes under "Skipper-confirmed context (local view only)": Sea room checked, enough; Depth checked, enough; Visibility checked, enough; Wind limits known. They map to `seaRoomVerified`, `depthClear`, `visibilityClear`, `windLimitsKnown`. Unchecked means unconfirmed (null). They live in memory only, start unchecked on every load, are never set automatically and are cleared by a new watch. A change re-assesses the last evidence at once. They only unlock option evaluation in this view. |
| Section | "Advisory (skipper review)" with a "Review only — nothing is sent to the boat" badge, drawn with dashed outlines and the observer's theme variables for day and night, no alarm colours or classes. |
| Active advisory | `narrateAdvisory` headline and lines, a provenance line (origin, advisory id, opened, assessed, evidence span, concern count, degraded), then either the six options (hold baseline, outcome chip, primary CPA/TCPA, each second-contact conflict with its contact, projected CPA/TCPA and the course-held figure, sailing flags, the option listed first) headed "projections, not instructions", or the exact suppression reasons. |
| Nothing open | "No advisory open." and, when any source is not valid, "Coverage is degraded, so absence is not reassurance." |
| History | "Recent advisories and withdrawals" lists the last six withdrawn advisories with time, contact, reason in words and the recorded detail. |
| Controls | The four checkboxes are the only inputs on the page. There is no button, link, steering, autopilot, route, alarm-limit or acknowledgement control. Tests check the element list, class names and data attributes. |

The view tests cover default withholding with exact reasons, confirming the four boxes (including the second-contact conflict), re-withholding when one box is cleared, withdrawal history, advisor and observer failure isolation, backwards clock and origin reset, feed stop, and the absence of controls.

## Point of sail and sail state

The advisor knows the present point of sail and a skipper-declared HR38 sail state, and checks every alteration option against them.

**Point of sail.** `classifyPointOfSail(twaRad)` returns the point of sail and tack from the boat-relative true wind angle (Signal K: positive is wind from starboard, starboard tack; `none` dead ahead or astern). Bands by absolute angle: ≤35° head to wind, ≤60° close-hauled, ≤80° close reach, ≤110° beam reach, <160° broad reach, ≥160° running. Each record carries `pointOfSail` (null when wind is not valid) and the panel header shows a chip such as "Port broad reach · TWA −125°", or "Point of sail unavailable".

**Sail state.** `SailState` is `{ source, mode, mainsail, genoa, staysail, drifter, poledOut }`: mode `unknown | sailing | motorsailing | motoring`, mainsail `down | full | r1 | r2 | r3`, genoa `off | full | reefed`. `source` is `skipper-manual` for now; `estimated` is the seam for future inference such as a camera. `DEFAULT_SAIL_STATE` is unknown. It is passed as `advise(…, { constraints, sailState })` (and to `runAdvisory`), normalised, and recorded in provenance, so a change re-assesses at once and withdraws the option listed first if it now needs a sail change.

**Flags** (any flag makes the option `sailing-check`, below `conflicted` in precedence, so it is never listed first):

| Flag | When | Applies |
| --- | --- | --- |
| `head-to-wind` | projected \|TWA\| ≤ 35° | under sail and unknown |
| `near-gybe` | projected \|TWA\| ≥ 160° (headsail-only note when main is down and nothing is poled out) | under sail and unknown |
| `tack-required` | the turn carries the wind across the bow (through 0°) | under sail and unknown |
| `gybe-required` | the turn carries the wind across the stern (through ±180°) | under sail and unknown |
| `sail-change-needed` | poled out and the turn tacks, gybes, ends near a gybe or heads up inside 110°; or drifter set and the turn heads up inside 85° or TWS ≥ 15 kn | sailing or motorsailing |
| `powering-up` | full main or full genoa, TWS ≥ 18 kn, present \|TWA\| ≥ 110° and the turn heads up by at least 10° | sailing or motorsailing |

Motoring skips every sailing-only flag. Unknown is conservative: the boat is assumed to be under sail, but rig-specific checks (poled out, drifter, full sail) need a declared state. The template narration adds the point of sail and the sail state.

**Panel.** "Sail state (local view only)" sits under the context checkboxes: a Mode row (Unknown, Sailing, Motorsailing, Motoring) and, for Sailing or Motorsailing, Mainsail (Down, Full, R1, R2, R3), Genoa (Off, Full, Reefed) and Staysail, Drifter, Poled out. They are radio and checkbox inputs styled as pills with `data-watchkeeper-sail`, kept in memory, reset by a new watch, and re-assess the last evidence at once. Option rows list their sailing-check flags and rig notes. At this intermediate stage the inputs were these and the four context checkboxes; later replay and decision controls were added.

## Bench scenario replay

`apps/web/src/watchkeeper-scenarios.ts` holds four deterministic, simulated bench scenarios and a pure runner. The panel can load one, so crossing traffic, a second-contact conflict, a gybe withdrawal and sensor loss can be watched in the browser without waiting for the fake-boat loop to produce them. It imports only `./ais` and `./watchkeeper-*`, reads no clock, sensor or network, and changes nothing outside the view.

| Scenario | Steps | What plays out |
| --- | --- | --- |
| `worked-example` Crossing + backing wind | 15 × 30 s | Advisory opens at 180 s with starboard 30° first; at 270 s the backing wind puts it near a gybe, so it is withdrawn and starboard 15° replaces it; wind rise and shift join at 360 s and 390 s. |
| `second-contact` Crossing + second-contact conflict | 13 × 30 s | A southbound vessel "Second" makes starboard 30° `conflicted` from 180 s to 300 s; starboard 15° and half speed stay clear; the conflict ends at 360 s. |
| `target-clears` Crossing target turns away | 15 × 30 s | The traffic advisory is withdrawn as `cleared` at 300 s and only a conditions brief remains. |
| `sensor-loss` Heading loss + stale fix + feed stop | 14 × 30 s + 3 expire steps | Heading lost at 270 s (options withheld), own fix stale at 360 s (withdrawn `input-stale`), then `expire` steps at 420, 600 and 1000 s age the evidence until AIS is stale, then missing. |

A step is `{ kind: "instant", instant }` or `{ kind: "expire", nowMs }`. `replayScenario(scenario, { constraints, sailState })` replays steps 0..n from scratch through the observer and the advisor, and `stepScenario` returns one frame, so stepping forward or back, resetting, and changing the context or sail state are all deterministic. The context and sail state apply to the whole replay, so pausing at a step and changing them shows what that step would have said.

**Bridge.** `selectScenario(id | null)`, `stepReplay(delta)` (clamped, pauses at the last step), `toggleReplayPlay()` (from the last step it starts again), `resetReplay()`. Playing advances one step per `sample()`, which is the existing 2 s loop, so there are no new timers. While a scenario is shown, `snapshot()` returns the replayed observation, advisory and evidence with origin `simulated`, and the live observer and advisor keep running quietly, so returning to the live feed is immediate.

**Bench-only guard.** The strip is rendered and runnable only while the live feed is not `observed`. A `sample` with origin `observed` drops any replay at once, `selectScenario` and the other actions do nothing while observed, and the strip is not drawn.

**Panel.** "Bench scenario replay" (labelled "Local bench replay — simulated data only, nothing is sent to the boat") has a scenario select ("Live simulated feed" plus the four) and, once one is loaded, Step back, Play/Pause, Step forward and Reset. It shows the scenario summary, "t = 270 s / 600 s · Step 10 / 21", and a header badge "Simulated replay — bench only". Every control carries `data-watchkeeper-replay`. Together with the context checkboxes (`data-watchkeeper-constraint`) and the sail-state pills (`data-watchkeeper-sail`) these were the controls at this intermediate stage, before the later decision-card controls.

## Held for later

- **Skipper review of the panel** on a real watch. Confirmations are in memory and reset on a new watch; explicit context expiry and revalidation are now queued as E02.
- **Skipper review** of outcomes and **observed recordings**.
- Chart, depth and sea-room data, radar, visibility, sail plan and encounter classification under specific COLREGs rules remain outside schema 1.
- Phases 4 and 5 stay closed. Nothing here grants permission to steer.

## Decision-first page layout (13 December 2026)

The \`#watchkeeper\` page was reorganised around the question a skipper asks on watch: do I need to do anything, and by when? Nothing in the observer or the advisor changed. The page reads the same snapshot.

Top to bottom:

1. **Deterministic alarm banner.** The app shell's red banner stays above every page and is never drawn by Watchkeeper. Watchkeeper uses only the outlined advisory colours, so advice can't be mistaken for an alarm.
2. **Status line** (\`.wk-status\`, \`watchStatus()\`). One large line with three states and the most urgent item, built only from snapshot data:
   - *All good* (green, existing wording to be corrected under E03): no advisory, no open concern in tracked inputs; this does not establish full environmental coverage or safe conditions, for example "No developing concerns · 2 contacts tracked · nearest CPA 1.42 NM".
   - *Keep an eye on this* (caution, dashed): an open concern, degraded coverage ("AIS missing. Silence is not clear water."), a stopped observer or advisor, or a card the skipper has acknowledged, snoozed or accepted.
   - *Decision needed* (accent): an open decision card, for example "Ship Crosser CPA 0.35 NM in 17 min".
   Before the first sample it says *Waiting for data*.
3. **Decision cards** (\`decisionCards()\`, at most \`MAX_DECISION_CARDS\` = 2). The current advisory is the first card. When a traffic advisory also carries wind concerns, those get a second "Wind and sails" card. Each card has one sentence with the real numbers, the time to closest approach (currently labelled time to act; E03 must separate event timing from decision window), at most two proposed changes taken from the advisor's *clear* options in its listing order, one withheld line (for example "Can't suggest a course change: sea room not confirmed, …" or "Can't suggest a sail change: wind data stale."), the basis with source quality and age, and Acknowledge and Snooze 10 min buttons. The full narration, provenance and every evaluated option sit in a closed "Full reasoning and every option" drawer.
4. **Current setup strip.** The skipper-declared sail plan from the HR38 inventory (main full/R1/R2/R3, genoa, staysail, drifter, poled out), COG, SOG and heading when valid, watch start, and how many context items are confirmed. "Change setup" is a closed \`<details>\` holding the existing context checkboxes and sail selector.
5. **Trends.** Inline SVG sparklines for TWS, TWA (absolute, 0–180°), nearest closing AIS CPA and, only when a reading exists, the barometer (\`environment.outside.pressure\`, hPa). They cover up to the last 30 minutes. The dashed lines are the advisor's own configured thresholds: 18 kn full-sail check (plus 15 kn drifter limit when the drifter is set), 35° head to wind, 160° near gybe, and 0.5 NM advisory review distance. These are not the alarm engine's limits, and the barometer has no threshold. A value that is not valid is stored as \`null\` and drawn as a gap. A window with no valid value says "No valid data in this window". Missing data is never drawn as 0 or as a flat line.
6. **Collapsed by default.**
   - Not assessed is one line ("2 assessments not made: contact too slow, heading missing") that expands to the list.
   - Data sources are one chip ("All sources live" or "AIS stale 3 min · Heading missing") that expands to the source cards.
   - History is one drawer holding your decisions, developing concerns, recent advisories and withdrawals, and recent changes.
   - **Bench tools** is a closed drawer at the bottom holding the scenario replay. It is rendered only while the feed is simulated, opens itself when a scenario is loaded, and is absent with an observed feed.

The one-second repaint still patches in place (\`mountWatchkeeper\`). \`<details>\` drawers are matched and patched like controls, and their \`open\` state is never changed by a repaint, so an open drawer stays open and a focused button or checkbox keeps its node.

### Proposed changes: actionable later, display-only now

Each proposal on a card carries a structured \`WatchkeeperAction\` (\`apps/web/src/watchkeeper-actions.ts\`):

| Kind | Built from | Example label and detail |
| --- | --- | --- |
| \`alter-course\` | \`starboard-15/30\`, \`port-15/30\` options: direction, degrees, present heading when valid, projected COG | "Course 15° to starboard" · "15° to starboard, new heading 015°". Without a valid heading it gives the new COG and says that heading is not available. It never makes up a heading. |
| \`reduce-speed\` | \`reduce-speed\` option: ratio, present and projected SOG | "Reduce speed to about 3.0 kn" |
| \`sail-plan\` | Defined for the executor seam only. The advisor does not propose sail changes yet, so none are built. | — |

\`hold\` produces no action. Each option has **Note as my choice** (accept) and **Dismiss** (cancel):

- **Accept** runs the action through a \`WatchkeeperActionExecutor\`. The only executor is \`DISPLAY_ONLY_EXECUTOR\` (\`connected: false\`). It sends nothing and returns a local confirmation, for example "Not connected to the autopilot yet. Make the change on the Axiom: 15° to starboard, new heading 015°." The card is marked accepted and acknowledged, and the history drawer records "Skipper accepted · … · not sent: make the change yourself" with \`sent: false\`.
- **Cancel** drops that proposal from the card and records it in the history drawer.
- **Acknowledge** marks the card as seen. **Snooze** hides it for 10 minutes of observation time, with "Show now" to bring it back. Neither one silences or touches any alarm.

All of this is in-memory view state. A new watch forgets it, and nothing reaches the network, Signal K, the autopilot or the alarm engine. Tests stub \`fetch\`, \`XMLHttpRequest\`, \`WebSocket\` and \`EventSource\` and check that Accept calls none of them. Any future autopilot adapter (SAI-38, parked) would require separately approved scope, interface and safety review before it could implement \`WatchkeeperActionExecutor\` behind explicit authorization and appropriate independent safeguards; the existing advisor and cards are not approved for vessel control.
