# Governance note — free Gemini review in the tier system

**Status: Approved by owner 21 December 2026.** Default model
`gemini-3.5-flash-lite` (~500 free requests/day). Originally
`gemini-3.8-flash`, but it returned HTTP 503 (model overloaded on
free tier) twice in test PR #44 on 21 Dec 2026, so the owner
switched the default to Flash-Lite the same day. Switch back any
time via repo variable `GEMINI_REVIEW_MODEL=gemini-3.8-flash`
(~20/day, stronger reasoning) under Settings → Secrets and
variables → Actions → Variables — no workflow edit needed.
Alternative to the Copilot draft — this is the chosen first-pass
lane.

## Purpose

First-pass PR review moves to free-tier Gemini API (GitHub Actions,
one request per PR update, $0) so Codex/Grok quota is spent
implementing and on Tier 2 cross-family review. Accepted trade-off,
owner decision 21 Dec 2026: free-tier terms let Google use
inputs/outputs to improve products, human reviewers may read them.
No safety rule changes; only who does the first pass.

## Mapping to tiers

- **Tier 0** — Gemini review optional colour; owner skim-merge
  unchanged. Draft PRs are skipped by the workflow.
- **Tier 1** — Gemini first pass satisfies the "delta review by a
  fresh context" requirement. Findings resolved or explicitly
  accepted in PR comments. Escalate to fresh-context agent review
  (Codex/Grok/Claude) before merge if Gemini flags a possible
  Tier 2 trigger or safety/data-honesty violation, the implementer
  disputes a `blocking` finding, the diff was too large to review,
  or the review was unavailable (429/error) and the slice is not
  trivial. Corrective pushes get Gemini delta re-review (comment
  updates in place) instead of full agent re-review.
- **Tier 2** — Gemini runs as an additional first pass only. It
  never replaces independent cross-family agent review, hazard
  links, fault/offline tests, exact-head CI, or explicit owner
  acceptance. Gemini Flash-class models are not Tier 2 reviewers.

## Independence

Gemini is a different model family from both Codex and Grok, so
Tier 1 independence is real for both lanes — better than Copilot
Balanced (OpenAI-family) on this axis, weaker in raw reasoning.
Author never self-approves; Gemini never approves (workflow cannot
approve; comment states advisory only).

## Findings advisory, two exceptions

- Default advisory: resolve or record why not; owner decides
  disputes. Noise expected; do not chase every nit.
- Exception 1 — Tier 2 safety paths: a Gemini `blocking` finding on
  alarms, live data, simulated-vs-live, navigation advice or the
  control boundary blocks merge until resolved or explicitly
  accepted by the owner on the PR.
- Exception 2 — tier escalation: a finding that the change is
  actually Tier 2 blocks merge until re-tiered and Tier 2 process
  applied.

## Recording and monthly check

- Workflow comment records model + date on every PR (review-lane
  record). Implementer pool before/after recording unchanged.
- Monthly (weekly review can carry it): confirm free-tier terms
  and limits still hold, model still available, reviews actually
  running. If Google tightens terms/limits or retires the model,
  switch model variable, move to Copilot/Claude-API lane, or fall
  back to agent delta review — owner decision, no silent paid usage.
  "Existing included capacity only" applies: never attach billing
  to the Gemini project without owner approval.

## Review after one month

Findings accepted vs dismissed, any real bug caught that CI missed,
any Tier 2 trigger missed, 429/503/unavailable frequency, Flash-Lite
quality vs retrying 3.8 Flash. Decide keep / upgrade model / switch lane.
Record the decision on the issue that adopts this note.
