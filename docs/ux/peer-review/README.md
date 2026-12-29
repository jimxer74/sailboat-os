# SailboatOS contextual intelligence — research dossier R1

29 December 2026 · Prepared for independent critical review, not product acceptance or scientific validation.

## Abstract

We investigate whether a local-first yacht companion could reduce the burden of maintaining situation awareness and making decisions across cruising operations by combining context, intentions, qualified evidence and analytical tools. Initial qualitative discovery is based on one owner's retrospective sailing narratives and discussion with an AI design collaborator. The resulting proposal consists of (A) shared conceptual knowledge, (B) competing forms of reasoning and (C) a coherent context-driven experience. Authored prototypes illustrate possible interactions; they are not working AI systems or comparative experimental results. The central open question is whether contextual assistance and/or flexible AI synthesis add practically meaningful value over strong conventional and deterministic alternatives without increasing unsafe reliance or attention costs. No claim of novelty, demonstrated efficacy or safety certification is made.

## Read first

- [Review protocol](REVIEW-PROTOCOL.md) — common task for each independent reviewer, required findings format and independence rules.
- [Evidence and limitations register](EVIDENCE-REGISTER.md) — case IDs, provenance, interpretation limits, evidence gaps and literature starting points.
- The A–C source corpus is pinned at [8b9ea6046ef7c917af9238d6d38130bd31c65c1a](https://github.com/jimxer74/sailboat-os/tree/8b9ea6046ef7c917af9238d6d38130bd31c65c1a), the completed exploratory design commit before adding this review dossier. All links in the reading table point to that immutable corpus. Use the separately supplied immutable review-package commit to read these dossier files. Review-package additions are documentation only, not a revision of A–C. Do not review a moving branch or read other reviewers' reports before submitting your own.

## Core reading (in order)

| Document | Purpose |
| --- | --- |
| [Product vision](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/VISION.md), [Safety](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/SAFETY.md) | Existing direction, local-first observe/advisory boundary and independent alarms |
| [Design philosophy](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/DESIGN-PHILOSOPHY.md), [context model](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/CONTEXT-MODEL.md) | User's simplicity/continuity principles; overlapping context dimensions |
| [A — Knowledge landscape](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/CONCEPTUAL-KNOWLEDGE-LANDSCAPE.md) | Concept families, relationships, semantics and traceability |
| [B — Intelligence exploration](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/INTELLIGENCE-EXPLORATION.md) | Alternative reasoning approaches, H1–H8, proposed falsification and experiments |
| [C — Coherent experience](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/COHERENT-EXPERIENCE.md) | Interaction hypotheses, comparison designs, limitations |
| [C — Cruising-cycle HTML](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/reference-designs/cruising-cycle.html) | Optional offline research stimulus; open locally if possible; no service, installation, live data or AI required |
| [Original scenario index](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/README.md), [design journal](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/ux/DESIGN-JOURNAL.md) | Chronology and source scenario summaries; use case links in evidence register for targeted detail |

Reference designs of anchor outlook, cruising intent, freshwater and anchor synthesis are in the pinned index; inspect if relevant, not all mandatory. Existing [Yacht Digital Twin](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/yacht-digital-twin-design.md), [Intelligent First Mate](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/intelligent-first-mate-design.md), [Risk/Resilience/Emergency Intelligence](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/risk-resilience-emergency-intelligence.md), [Voyage lifecycle](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/voyage-lifecycle-management.md) and [Proactive Weather](https://github.com/jimxer74/sailboat-os/blob/8b9ea6046ef7c917af9238d6d38130bd31c65c1a/docs/features/proactive-weather-intelligence.md) provide consistency context. Proposed specifications are not proof of implementation. The review is of the research argument, not a full code audit or implementation task. Read targeted supporting files if a feasibility claim requires them.

## Research propositions under review

H1–H8 are defined in B §8 and retained unchanged for R1. They are candidate propositions to be sharpened into testable claims, not preregistered experiments. Each must be reviewed independently; reviewers may split, combine or reject them. In brief: shared vocabulary (H1); intent-sensitive relevance (H2); cross-domain decision readiness (H3); incremental value of AI synthesis (H4); context-first workload (H5); anticipatory option preservation (H6); vessel-specific learning (H7); bounded synthesis and independent foundations (H8). H8 is particularly broad and must not be interpreted as a proof of safety or a quantified reliability claim.

Competing reasoning designs: human specialist synthesis, strong deterministic contextual assistance, on-demand flexible assistance, bounded proactive hybrid. Competing presentations: specialist-first P0, context-first P1, mixed-initiative P2. These are distinct experimental factors; avoid confounding AI generation, information access, presentation, proactivity and tool quality. The existing instruments and safety boundaries must not be weakened in any variant. The null alternatives (no meaningful benefit, unacceptable cost or risk, simpler design wins) are substantive.

## What we know / what we do not

The narratives motivate research and identify candidate conceptual relationships. They do not establish population prevalence, validated route or anchoring predictions, causal effects, prevented incidents, time savings or safety improvements. Prototype verification checked 216 mocked-DOM combinations of authored content and basic interactions; it did not test a browser, real users, AI outputs, vessel, sensor coverage or maritime safety. The local-first hardware/runtime feasibility of a novel reasoning system is not established. Research literature pointers are preliminary, no systematic review or prior-art search yet. Review should assess contradictory evidence and established products, not confirm novelty. Current Quantum Wi-Fi radar remains independent; AIS-only is incomplete. Do not imply safe sleep on watch or unattended anchoring. Existing observe-and-advise authority, independently functioning alarms and human seamanship remain unchanged.

## Research review sequence

1. Freeze this dossier and the source corpus; provide the identical review instruction and immutable links to Claude, Codex and optionally Grok. Record exact model/version (or unknown), date and access limits.
2. Collect independent initial reports privately or separately, without cross-review exposure or intermediate design revisions.
3. Preserve reports verbatim; after all available reports are received, construct a comparison by hypothesis and major finding; keep dissent, distinguish evidence from confidence and agreement. Do not treat AI reviewers as independent human experts or model consensus as scientific evidence.
4. Revise/reject/simplify hypotheses as warranted; select small offline experiments with pre-specified outcomes, baselines, controls and failure criteria. Human factors and marine domain experts should review experimental safety and interpretation before human/onboard trials.
5. Product and architecture decisions remain separate owner decisions. Do not convert findings automatically into backlog or modify production.

No review has been run, no external agents dispatched, and no new budget, services or operational access approved. This is a lightweight research exercise, not the normal software delivery governance. Use existing agent capacity only. If access or budget prevents meaningful review, report the limitation, not guessed findings.
