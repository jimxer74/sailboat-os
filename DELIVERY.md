# SailboatOS — lean delivery

Owner-approved direction, 21 Dec 2026; migration issue #46. Goal: minimum time to an owner-testable feature, not maximum PR throughput.

## Environments

DEV: isolated development, offline fixtures and approved real-data experiments. PREVIEW: versioned desktop build, clearly experimental, separate origin/storage/config/services/credentials, loopback only, no vessel integration or operational reliance. ONBOARD: separately qualified release with explicit owner authorization. Main is development baseline, not an onboard release channel. Until Preview isolation is implemented and independently verified, no new Class B standing integration or live-data activation authority applies.

## Classes and authority

| Class | Scope | Required delivery checks |
| --- | --- | --- |
| A routine | Docs, layout or non-safety changes without material contracts | Self-check, CI for code, independent review when scope/contract warrants |
| B experimental advisory | Isolated Preview weather/planning/decision support with real or simulated inputs | Focused independent review of entire slice, hazard/fault/offline evidence as applicable, exact integration CI, verified isolation |
| C operational safety | Alarms, safety boundaries, vessel integration, operational data/advice, material safety contracts, unclear consequence | Explicit scope/budget, independent cross-family safety review where practical (never author), hazard traceability, exact CI, explicit owner acceptance and merge/release authorization |

Class by worst credible consequence and actual runtime reachability, not feature name. A/B merges are delegated standing authority only for approved Ready scope, within budget, after all checks and no blocking findings; existing issue-specific restrictions override. No extra per-step owner permission for eligible routine work. If reviewer unavailable, safety conflict, drift or unclear authority: stop. Author never self-approves mandatory review. Review is not professional certification.

## Delivery loop

Ready (short goal, acceptance criteria, class, agent, scope/budget) → Building (one end-to-end branch/PR) → Review (CI, one proportionate independent review, corrective pass within budget) → Preview (merge and publish verified build) → Done (owner product feedback). Owner acceptance of usefulness is distinct from technical readiness. Changes to agreed scope/budget or operational release need owner decision.

Use current main, no stacked branches by default. Keep at most two active slices; preserve old drafts as parked until explicitly selected. Review latest exact head against current base, verify combined integration checks, resolve blocking findings, merge using expected-head check and no force. Recheck main CI; on regression stop delivery, rollback or seek decision. No automatic merge based merely on green advisory Gemini comment; mandatory review must be evidenced with identity, SHA and verdict. GitHub protection/auto-merge availability must be verified; absent enforcement, authorized integrator performs checks manually. Existing CI runs tests/typecheck/web build; preserve required checks. Docs-only self-check and existing CI as applicable. Avoid duplicate full local suite when exact CI provides evidence. Record SHA, test outcomes, reviewer/limits, rollback and Preview availability on issue/PR; do not fabricate.

## Preview delivery (implementation pending)

Use one versioned build and a reproducible Windows launch/update/rollback; manifest contains SHA, build checks and known limitations. Deliver only after isolated runtime verification, never restart owner service or replace installed app unattended. Owner can launch and return to last good version. No provider activation until qualified in #16 and explicit scope for trial; resolve/track #41 pre-activation findings. Start with existing real sustained weather, then authorized gust trial. No operational release via Preview. Preserve existing G3/G4/G5 evidence and owner authorization for trials/release.

## Migration and rollback

#46 governs migration. Existing #42/#43 merged gate closed; #41 remains open. Preserve old acceptance conditions and deferred PRs; no blanket reclassification, merge or closure. Old workflow docs historical except safety/release requirements; AGENTS.md, SAFETY.md and this file are canonical for administrative process. Existing Gemini review remains advisory; no new paid service or automatic agent dispatch. Use short issue comments, no new orchestration platform. If policy produces unsafe ambiguity, revert migration commit/PR and restore prior stricter procedure. Track time-to-Preview, active slices, review cycles, owner approvals and coordination effort; targets are 1–2 development days for small slices, 3–5 for medium, not promises.
