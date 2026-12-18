# AGENTS.md — agent ownership and coordination

**Current product direction (17 December 2026):** Read [VISION.md](VISION.md), [ROADMAP.md](ROADMAP.md), and the [strategic analysis](docs/strategic-opportunities.md). The five-pillar vision supersedes older three-pillar wording below; current ownership, safety boundaries and active Voyage/Watchkeeper work remain unchanged. The Operational Intelligence design is proposed; Jani must assign new implementation ownership.

This file tells coding agents working in SailboatOS which feature area each agent owns, how to avoid stepping on each other, and which safety rules apply to every change. Read it before editing. Jani is the owner and decides any change to these boundaries.

**Feature selection:** Apply the [simplicity, relevance and simulation-led validation principles](docs/features/simulation-and-validation.md). A detailed design is not approval to build every feature; prefer the smallest useful slice, reuse existing simulation/replay capabilities, and seek owner feedback before expanding scope. Existing safety, ownership and delivery gates remain in force.

## Active agent ownership split

| Agent | Area | Owns |
| --- | --- | --- |
| **Codex** | Voyage Optimization / Voyage Intelligence | Multi-objective route evaluation, weather forecast ingestion and local caching, polar and performance models, coastline and search algorithms, routing data contracts, engine tests and technical docs. |
| **Grok Build** | Voyage planning UX and UI | Planner workflow, map interaction, controls, result presentation, accessibility and UI tests. |
| **Grok Build** | Intelligent Watchkeeper | Watchkeeper feature implementation, watchkeeper evidence, replay, state, briefing and monitoring logic, UI integration for watchkeeping, the watchkeeper tests and docs. |
| **SailboatOS Assistant** | Coordination, research, PC operations | Hardware and research docs, architecture and design reviews, and local Windows PC deploys and live verification. Not feature development. |

Voyage Intelligence remains the first substantial development priority after v0; the Watchkeeper is the third product pillar ([docs/product-concept.md](docs/product-concept.md)).

### Codex — Voyage Optimization / Voyage Intelligence

- Own the engine in `apps/web/src/voyage.ts`, all `voyage-*.ts` except the UI files below, `ionian-forecast.ts`, `track-sampling.ts`, coastline generators, voyage services and contracts. This includes point validation and alternatives, detours, failure reasons, forecasting, caching rules, ranking and replay.
- Own engine tests, Ionian benchmarks and fixtures, [voyage demo technical notes](docs/voyage-demo.md), weather data sources and Chapter 6 of the product concept.
- In existing mixed tests, Codex owns calculations and fixtures. Grok may update DOM interactions and presentation assertions while retaining behaviour checks. Coordinate before editing the same file.

### Grok Build — Voyage planning UX and UI

- Start with the [Voyage planning handover](docs/features/voyage-planning-ui-handover.md). Own `apps/web/src/voyage-planner-view.ts`, `voyage-endpoints.ts`, `voyage-picker.ts`, `voyage-view.ts`, `voyage.css` and new voyage UI components, UI tests and UX notes. Keep changes to any calculations or cache logic embedded in view files coordinated with Codex.
- The initial scope is the passage planner. Leave the separate forecast experiments and destination features intact. Ask Codex for additive engine fields when needed. Preserve the existing contracts, safety notices, user limits, attribution and offline behaviour.
- Use dedicated UI test files where possible. Record interface requests and verification in the handover. Neither agent changes the other’s implementation to unblock a parallel task.

### Grok Build — Intelligent Watchkeeper

- `docs/features/INTELLIGENT_WATCHKEEPER_FEATURE_SPECIFICATION.md`
- `docs/features/watchkeeper-phase1.md` (phase 1: evidence and replay)
- `apps/web/src/watchkeeper-evidence.ts` and `apps/web/test/watchkeeper-evidence.test.ts`
- New watchkeeper modules, services, fixtures and tests. Prefer new files such as `apps/web/src/watchkeeper-*.ts`, `apps/web/test/watchkeeper-*.test.ts`, `docs/features/watchkeeper-*.md`, or a new `services/watchkeeper` directory.
- Watchkeeper phase 1 needs a read-only `contactsAt(tSec)` export from `services/fake-boat/src/scenario.ts`. Keep that change additive and do not alter the published playback output.

Watchkeeper phases 4 and 5 (supervised integration, bounded autonomy) are research questions only. They do not grant permission to steer.

## Boundary and coordination rules

1. **Stay in your area.** Do not modify, refactor, rename, reformat or delete files owned by the other agent unless Jani explicitly asks.
2. **Isolate new code.** Put new feature code in its own modules, files or directories (`services/`, `packages/`, `apps/web/src/`, `docs/features/`) instead of bloating shared files.
3. **Shared surfaces need minimal, additive edits only:** `README.md`, `ROADMAP.md`, `docs/product-concept.md`, `apps/web/src/main.ts`, `apps/web/src/screen.ts`, `apps/web/src/home.ts`, `apps/web/src/home-view.ts`, `apps/web/src/ais.ts`, `apps/web/src/signalk.ts`, `apps/web/src/styles.css`, `services/alarm-engine/`, `services/fake-boat/`, `packages/layout/`, `packages/boat-config/`, `package.json` and `package-lock.json`. Add a hook or import; do not restructure. If a shared change is more than a few lines, ask Jani first.
4. **Keep existing tests passing.** Run `npm test` (and `npm run typecheck`) before finishing. Do not weaken or delete another area's tests.
5. **Commit narrowly.** Stage only your own files (`git add <paths>`, never `git add -A` or `git add .`). Jani's working tree may hold the other agent's uncommitted work and local commits that are not pushed yet. Do not commit, stash, reset, discard or push someone else's changes.
6. **Line endings and local data.** Keep LF line endings (the repo uses `core.autocrlf false`). Never commit `data/`, `logs/` or local run logs.
7. **Do not stop or restart** the running `SailboatOS` service or local app on Jani's PC unless asked.

## Non-negotiable safety and HR38 constraints

- **Observe and advise only.** No silent AI control of steering, the autopilot, engine, windlass, bilge pump or seacocks. Routes and advice are never pushed to the chartplotter or autopilot.
- **Deterministic local alarms are independent.** `services/alarm-engine/` must never depend on Starlink, the cloud, a language model, the UI, or a voyage or watchkeeper service. AI or advisory notices stay visually distinct from deterministic alarms.
- **Preserve physical fallbacks.** The Raymarine Axiom 7 and the Wi-Fi-only Quantum radar stay independent; never join, bridge or intercept that radar link. The EV-200 stays controlled from the Axiom.
- **Follow the data quality contract.** Every value is `valid`, `stale`, `missing`, `invalid` or `estimated`. Never coerce a missing value to `0`, and keep simulated and observed data distinguishable.
- **Parked topics stay parked** unless Jani explicitly says go: [docs/autopilot-control.md](docs/autopilot-control.md), [docs/mob-detection.md](docs/mob-detection.md) (including MOB auto-stop), the Renogy Bluetooth battery plugin, and boat lights control (see [ROADMAP.md](ROADMAP.md)).
- **Local-first.** Core features must work with no internet. Cloud or API data is optional and cached locally, never required.
