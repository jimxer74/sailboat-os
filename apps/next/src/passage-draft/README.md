# Editable synthetic study

## Ordered map points (#170, 31 December interaction)

Create one `const session = waypointSession()` per editor. On each committed edit clear previous output and call `await session.calculate(points, marginM)`. Cancel on exit, ignore AbortError and handle RangeError for invalid coordinates, count or margin. Keep the existing two-point draftSession for Compare and Inspect.

- Use `geometry.points` for the 0–8 original [longitude, latitude] markers. Only draw `geometry.route?.edges` (ordered WGS84 from/to) as the complete route. Empty and one-point drafts are incomplete. Failed legs have null paths. Inspect `geometry.legs[i]` for point i to i+1, including outside-area, too-close (<100 m), blocked endpoints, unknown coverage or no eligible path. Never join partial successes. Show geometry.credit and the study limitations.
- The pinned Ionian study assesses at most 33 edges per leg and retains the shortest of up to 12 discovered paths, with truncation reported. No optimality or navigational clearance. Geometry revision binds ordered points, dataset, method version and margin. Clear stale results even on undo.
- Optional third argument `{ now: evidence.now, draft }` takes practice start, departures, current, propulsion and criteria from a synthetic practice draft. Explicit points and margin override draft geometry. One continuous comparison runs on the representative route up to 12 edges. Decimal step segment IDs index route.edges from zero. The timed result exposes these occurrence-indexed WGS84 edges and the matching practice field (empty on forecast failure). Map, Compare and Simulate use the timing candidate ID. Only a complete, current estimate has a playback chart. Check each sample's estimate and failure. No reserve projection, automatic selection, imported edge weather or real forecast. Geometry remains available when timing is unsupported.

## Two-point study

Use one session per scenario in Plan. Keep a separate draft, comparison and Inspect selection. Never write these to the replay or its tentative choices.

```ts
import { draftSession, practiceDraft, studyOverlay } from "./passage-draft/index.js";

const session = draftSession();
const draft = practiceDraft(scenario.start); // fixed whole UTC minute in simulated time
const view = await session.calculate(evidence, rules, {
  ...draft, destination: [20.28,39.21], marginM: 200,
  criteria: { ...draft.criteria, maxGustKn: 18 }
});
const overlay = view && selectedDraftId ? studyOverlay(view, selectedDraftId) : null;
```

- Explicitly label practice as fictional. Keep its start fixed across edits and playback ticks. Practice uses OGC:CRS84 [longitude, latitude] within the exported area, 0–2000 m shore margin and 1–48 increasing whole UTC minutes (Unix ms). The standard fictional bench polar, zero current and conditional 6 kn motor are initial assumptions. Edit current (null means unknown), propulsion and crew settings with Draft. Use the existing study view for paths, limitations, current tank evidence and conditional reserves.
- practiceCoverage(start) gives bounds and times. Synthetic issue and receipt both equal simulation start. Until hour 12 wind is from north, then east until hour 48, always 10 kn. For each whole edge reaching south of 39.19° gusts are 23 kn and waves 1.5 m, elsewhere 15 kn and 1 m. Waves from east every 7 seconds. No extrapolation. Water use is 48/72 L per day underway. Only modeled motor hours consume fuel. Waiting and tank inputs remain subject to existing evidence and freshness rules.
- Alternatively use enteredDraft(evidence) when available. It retains the imported smaller box, polar, supplies and received synthetic fields. Moving an endpoint or changing margin removes weather until geometry is restored. Switching to practice is explicit. No recorded coverage qualifies.
- Clear stale output immediately on edit. Recalculate for edits and evidence changes. Call session.cancel() on incomplete input, reset and unmount. Ignore AbortError, show validation errors, and clear output on null. Resolve a previous ID only within the same scenario and basis against the new view. Clear missing choices and unavailable overlays. No automatic selection, activation or navigational clearance.
