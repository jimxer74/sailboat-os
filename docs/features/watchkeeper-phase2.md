# Watchkeeper phase 2: electronic observer

**Historical phase record — 29 Dec alignment:** retain the implemented technical/evidence contract and earlier test records. Later Watchkeeper validity, timeline, reported-action and simulated passage integration are in main; use the [current feature status](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md) and [roadmap](../../ROADMAP.md) for present maturity/order. Earlier phase gates, UI controls and delivery instructions below describe their original slice, not current assignments. No safety authorization changed.

**Design and implementation · 13 December 2026 · Pure modules with tests, plus a read-only panel at `#watchkeeper`. No notice, no alarm change, no command path.**

This is the Phase 2 slice of the [Intelligent Watchkeeper specification](INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md). It builds on the [phase 1 evidence record and replay](watchkeeper-phase1.md) and does not change it. Phase 3 (advisory text, a second-contact conflict, withdrawn suggestions) is built on top of it in the [phase 3 design](watchkeeper-phase3.md).

Phase 2 is finished in code when:

1. CPA/TCPA from `evaluateAis` agrees with an independent reference on hand-worked and seeded cases.
2. The observer tracks contacts, own motion and wind across instants and records developing concerns with provenance.
3. Stale tracks expire, a stopped feed becomes visible, and a failed observer step does not stop anything else.
4. The same fixture gives the same observations on every run.

Comparison with a human watch on board is still open. It needs observed recordings, which phase 2 does not make.

## Files

| Path | Role |
| --- | --- |
| `apps/web/src/watchkeeper-reference.ts` | Independent CPA/TCPA reference and the comparison rule. Does not import `ais.ts`. |
| `apps/web/src/watchkeeper-observer.ts` | Observer state, source quality, concern hysteresis, `observe`, `expire`, `observeGuarded`, `runObserver`. |
| `apps/web/test/watchkeeper-reference.test.ts` | Reference cases. |
| `apps/web/test/watchkeeper-observer.test.ts` | Observer cases, isolation checks. |

No shared file changed. `ais.ts`, `watchkeeper-evidence.ts`, the alarm engine and all voyage files are untouched.

## Independent CPA reference

`ais.ts` projects both vessels onto a flat east/north frame and uses the closed-form relative-motion solution. The reference instead propagates each vessel along a great circle with the spherical destination formula, measures haversine distance, scans time in 1 s steps over 2 hours and refines the minimum with a golden-section search. It uses its own Earth radius. Agreement is therefore evidence, not a copy of the same arithmetic.

`compareWithReference` accepts:

| AIS result | Agrees when |
| --- | --- |
| TCPA ≥ 0 | CPA within max(15 m, 1% of range), and TCPA within max(5 s, 1% of TCPA, the reference's `tcpaSpreadS`) |
| TCPA < 0 (past) | Reference closest point is now (`tcpaS = 0`) and current range within the CPA allowance |
| TCPA null (no relative motion) | Reference separation is steady and within the CPA allowance |
| CPA unknown | Never. Reported as `unassessed`. |

`tcpaSpreadS` is the half-width of the time span in which the separation stays within 1 m of its minimum. With a large CPA and slow relative motion the minimum is shallow, so TCPA is only defined to within that span.

Reference cases, worked by hand from relative motion and checked against both implementations:

| Case | Setup | CPA | TCPA |
| --- | --- | --- | --- |
| Head-on | 2 NM apart, both 6 kn | 0 | 600 s |
| Crossing from starboard | Target 1 NM east heading west at 6 kn, own north at 6 kn | 926√2 ≈ 1310 m | 300 s |
| Overtaking | Target 0.5 NM ahead at 4 kn, own 7 kn, same course | 0 | 600 s |
| Parallel | 1 NM abeam, same course and speed | range | none |
| Diverging | Target 1 NM ahead at 8 kn, own 6 kn | range now | past |

A further 60 seeded encounters inside 5 NM, any course and 0–12 kn, are compared each run.

## Source quality

Every observation lists five sources in fixed order with a quality from the data contract and the time it last changed. The observer never substitutes 0. `estimated` is part of the vocabulary but no phase 2 source produces it.

| Source | `missing` | `invalid` | `stale` |
| --- | --- | --- | --- |
| `own-fix` | latitude, longitude or time null | non-finite, out of range, or time more than 1 s in the future | age over `ownFixMaxAgeMs` (15 s, the shared position limit) |
| `own-motion` | COG or SOG null | non-finite or negative SOG | inherits the fix quality |
| `heading` | null | non-finite | own observation older than `ownFixMaxAgeMs` |
| `wind` | object or any field null | non-finite, negative speed, future time | age over `windMaxAgeMs` (20 s, the shared stream limit) |
| `ais` | no contact newer than `staleAfterS` | — | only stale contacts remain |

AIS with no recent report is `missing`. **Silence is never treated as clear water.** `degraded` is true whenever any source is not `valid`, so a lost feed stays visible even when nothing else is happening.

Each contact also carries a quality. Dropped contacts are omitted, matching `evaluateAis` and the phase 1 `contact-dropped` gap. An `invalid` contact, or any contact while the own fix is `invalid`, shows null range, bearing, CPA and TCPA and `approach: "none"`.

## Developing concerns

A concern is a recorded observation that something is changing. It is not a notice, a recommendation or an alarm. Each is keyed `<kind>:<subject>`.

| Kind | Subject | Needs | Holds when, inside a 5 minute window |
| --- | --- | --- | --- |
| `contact-closing` | contact id | valid own fix and motion, valid contact, a CPA | the track is converging and CPA has fallen at least 0.1 NM from its window maximum |
| `contact-course-change` | contact id | valid contact moving at least 1 kn | COG differs by at least 15° from some sample in the window |
| `wind-rising` | `wind` | valid wind | true wind speed is at least 5 kn above the window minimum |
| `wind-shift` | `wind` | valid wind and valid heading | true wind direction (heading + boat-relative TWA) differs by at least 15° from some sample |

These sensitivities live in `DEFAULT_OBSERVER_CONFIG`. They are not alarm limits. The alarm engine and `DEFAULT_AIS_LIMITS` are not read or changed.

Hysteresis and anti-spam, in `advanceConcern`:

- Opens after **2** consecutive holding instants, and only when **2 minutes** have passed since the same concern last closed.
- While open, evidence updates silently. No repeated event.
- Closes after **2** consecutive non-holding instants (`cleared`). An open contact-closing concern keeps holding while the contact is still approaching inside the AIS warning limits, even when its CPA has stopped shrinking. A contact right on the edge of those limits can close the concern once; it then reopens only on fresh tightening.
- Closes **at once** when its input becomes unavailable: `input-stale`, `input-missing`, `input-invalid`, `not-assessable` (contact too slow for COG), or `contact-dropped`. The window series is cleared so a trend never bridges a gap.

Whenever a kind cannot be judged, the observation lists it under `withheld` with the reason, for example `own-fix-stale`, `heading-missing` or `contact-too-slow`.

Each opened concern carries evidence: origin (`simulated` or `observed`), unit, the two sample times and values that define the change, and the sample count. Events are `concern-opened`, `concern-closed` (with reason and open time) and `source-changed` (from and to quality). The state keeps the last 500.

A steady close-quarters situation with no further change closes the concern after the window passes. Steady proximity is the deterministic AIS display and alarm's job, not a developing concern.

## Feed loss, expiry and failure

- `expire(state, nowMs)` re-ages the last instant at a later clock when nothing new arrives. A stopped feed therefore goes `stale` and then `missing` instead of freezing as valid.
- `observe` is pure. It rejects time going backwards and a non-finite clock.
- `observeGuarded` catches any failure, returns the previous state unchanged and reports the failure, so a future screen can show "observer stopped" while everything else keeps running.
- A test reads every file in `services/alarm-engine/src` and fails if one mentions the watchkeeper or `apps/web`. Another fails if a watchkeeper module imports anything except `./ais` and other `./watchkeeper-*` modules. The alarm engine is a separate process and cannot be stopped by the observer.

## Tests

| Scenario | Checks |
| --- | --- |
| Fake-boat anchorage, 0–160 s every 10 s | Identical twice. All sources valid, five valid contacts, no gaps. Observed copy differs only in origin. |
| Crossing turn: target parallel 1 NM to starboard, turns west at 8 kn after 180 s | Closing and course-change open at 240 s, no repeats while open, closing clears at 510 s after CPA passes, course change clears at 540 s. Every instant agrees with the reference. |
| Illustrative wind, 17 → 23.5 kn and 16° veer over 6 minutes | Both wind concerns open at 360 s with evidence. Heading lost: shift closes `input-missing`, rise stays. Feed stops: 20 s later wind and fix go stale, rise closes `input-stale`. AIS `missing` with no contacts. |
| Feed stop during the crossing | Fix stale closes closing; at 200 s the contact is stale and course change closes; at 700 s it is dropped and AIS becomes `missing`. |
| Hysteresis | Flapping never opens; two clears to close; cooldown delays a reopen; unavailable input closes at once. |
| Invalid values | NaN, negative SOG, latitude 95 and future time are `invalid`, never numbers or 0. |
| Safety | No output key names a command, acknowledgement, steering, autopilot or alarm limit. Purity. Isolation from the alarm engine. |

## Read-only panel

Open **Watchkeeper** from the Home launcher, or go to `#watchkeeper`.

| Path | Role |
| --- | --- |
| `apps/web/src/watchkeeper-view.ts` | `instantFromLive` (live Signal K readings and AIS targets to an evidence instant), `createWatchkeeperBridge` (`sample` through `observeGuarded`, `tick` through `expire`), `renderWatchkeeper`. |
| `apps/web/src/watchkeeper.css` | Outlined, calm styling with theme variables for day and night. No alarm colours or banner classes. |
| `apps/web/test/watchkeeper-view.test.ts` | linkedom tests for the panel and the bridge. |

- The browser samples every 2 seconds from the same `live` readings and AIS targets the other pages use, whichever page is open, so trends keep building in the background. Ages come from each reading's receive time, so a stopped feed turns `stale` and then `missing` on its own.
- Own course, speed and heading share the fix time. A reading more than 15 s older than the position counts as not present.
- A present but malformed value becomes `invalid`, never 0. Paths come from the boat config.
- Origin is `observed` only when the server reports `simulated: false`. Otherwise it is `simulated`. Switching origin starts a separate watch.
- The panel shows a badge reading "Observer · Advisory only — independent of alarms", the origin, a degraded-coverage line, five source cards (quality, data age, time of last change), open concerns with evidence and times, assessments not made and why, and recent changes. A failed step shows "Observer stopped … Deterministic alarms keep running independently." The previous observation stays visible.
- It has no buttons, inputs, links or acknowledgement. A test checks this.
- Shared wiring is additive: `WATCHKEEPER_PAGE` and a launcher item in `home.ts`, an icon in `home-view.ts`, no Manage panel in `manage-panel.ts`, and in `main.ts` imports, one page branch, the special-page check and a 2 s sampler. `shell.test.ts` expects the new launcher item.

## Held for later

- **Observed recordings** and comparison with a human watch.
- **Phase 3.** Combining concerns into skipper-review text, the second-contact conflict, withdrawal of advice, and suppression of recommendations when constraints are missing. Now implemented as a pure module with replay tests in the [phase 3 design](watchkeeper-phase3.md); not yet shown on the panel.
- Radar, visibility, sail plan, heel and pilot status remain outside schema 1.
