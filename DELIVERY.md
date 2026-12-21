# Delivery

See [AGENTS.md](AGENTS.md) for the complete current development workflow.

Owner-approved task → implement end to end → focused checks + existing CI → integrate → update existing Windows development app → owner tries it.

No separate Preview environment, packages, release trains, governance classes or routine approval gates. No automatic dispatch or new workflow infrastructure. Safety-sensitive changes require focused independent review and any existing explicit authorization; [SAFETY.md](SAFETY.md) and issue-specific restrictions remain. GitHub protections are not assumed. Preserve local changes and previous working commit for rollback; do not force/reset owner work. Operational yacht release is a separate future decision.

This supersedes administrative delivery policy introduced by #46. Historical evidence remains in Git history. No new product features or live provider activation authorized by this document.
