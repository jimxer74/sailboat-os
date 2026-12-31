# Optional timing for Plan (#175)

Use one session per workspace and scenario. See [31 December planning agreement](../../../../docs/features/passage-planning-next.md#passage-timing-constraints-and-temporal-exploration-owner-approved-31-december-2026).

```ts
import { flexible, selectedTiming, timingSession } from "./passage-timing/index.js";
import { practiceDraft, studyOverlay } from "./passage-draft/index.js";

const session = timingSession();
const draft = practiceDraft(scenario.start);
const constraints = { ...flexible, latestArrival: scenario.start + 8 * 3600000 };
const view = await session.calculate({ evidence, rules, draft, constraints });
const selected = selectedTiming(view, selectedId);
const overlay = selected && view.study ? studyOverlay(view.study,selected.id) : null;
```

- All three fields default to null. Use UTC Unix ms on whole minutes. Equal departure bounds specify one minute. RangeError signals invalid instants or contradictory bounds. Elapsed upper bounds give no-eligible-times. Earliest in the past clips to the next whole minute at or after evidence.now. Latest arrival caps departure search too, with no assumed transit duration.
- Recalculate on committed edits and new evidence. Ignore draft.departures. Clear old output immediately, call session.cancel() on reset, incomplete input or unmount and ignore AbortError. A missing ID clears selection. Cursors only read the result.
- Omit points for two-point Compare and Inspect. Pass points for ordered mandatory waypoints with practice timing. Decimal segment IDs index ordered.geometry.route.edges. No ordered reserve projection. Retain the map geometry independently when no timing is available. Check issue for unsupported routes and evaluated for actual sample extent.
- Ordered timing requires synthetic practice. For entered mode, even before a study is received, issue is timing-unsupported and search.unavailable is unsupported-ordered. These remain visible when elapsed bounds also set search.status to no-eligible-times. Keep the two messages separate.
- Label practice coverage as synthetic, positive or negative margin as nominal schedule slack, and dates beyond the forecast as unsearched.
- search.vintage lists receipt, issue, expiry and potential starting-edge validity. Expiry gates assessment time. Encounter validity gates passage time. No fallback to an older run. Missing/expired evidence yields no-data. A disjoint request yields outside-coverage. Intervals and gaps are half-open. Open-ended search has no implicit deadline beyond evidence.
- Show discrete search.departures only. Sample hourly from each clipped range start plus its last valid minute. Above 48 grid points take 48 evenly spaced grid indices including the outer endpoints. Show truncated and omitted, actual spacings may vary. Check pathSearchTruncated separately. Gaps and unsampled minutes remain unassessed.
- Each candidate references its original sample. Use its ID, departure and nullable arrival for the overview. Deadline state and signed marginMinutes measure nominal schedule slack only. Unknown has no margin. Retain late samples, failures, limits, unknowns, propulsion and reserves regardless of deadline. No automatic choice, operational forecast, watch or notifications.
