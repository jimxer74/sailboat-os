# Delivery

See [AGENTS.md](AGENTS.md) for the complete current development workflow.

**Temporary M1/M2 exception (owner authorization 1 Jan 2027, 21:48):** [Claude #237](https://github.com/jimxer74/sailboat-os/issues/237) and [Codex #238](https://github.com/jimxer74/sailboat-os/issues/238) may complete the two workstreams, integrate green reviewed changes and test the combined normal Windows app without intermediate owner signoffs. Owner tries the integrated milestones once both are ready. See current roadmap; safety, external permissions, cost and data-integrity boundaries remain.

Owner-approved experience/task → working UI early (where user-facing) → connect qualified evidence and logic end to end → focused checks + existing CI → integrate → update existing Windows development app → owner tries and refines it. Keep current specifications aligned in the same slice. Leave v0.1 as-is while developing the clean-slate next version. Use reusable isolated scenarios for the new version; no legacy integration, migration, separate deployment requirement or AI prerequisite.

No separate Preview environment, packages, release trains, governance classes or routine approval gates. No automatic dispatch or new workflow infrastructure. Safety-sensitive changes require focused independent review and any existing explicit authorization; [SAFETY.md](SAFETY.md) and issue-specific restrictions remain. GitHub protections are not assumed. Preserve local changes and previous working commit for rollback; do not force/reset owner work. Operational yacht release is a separate future decision.

This supersedes administrative delivery policy introduced by #46. Historical evidence remains in Git history. No new product features or live provider activation authorized by this document.
