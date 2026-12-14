# Grok Build handoff · Ionian routing regression suite

**Objective** — Give Jani and Codex an offline test suite that detects when a coastline or routing change loses a valid passage, silently moves a point, crosses a known obstacle, or presents a misleading shortcut.

## Assignment and ownership

This package takes effect when Jani sends the instruction in [START-HERE.md](START-HERE.md). It leaves the general ownership split in `AGENTS.md` intact. The implementation is independent of Watchkeeper.

| Owner | Scope |
|---|---|
| Grok Build | Test fixtures, assertions and baseline analysis in the three new paths below |
| Codex | Coastline sourcing, land detection, routing engine, planner interface, existing tests and integration fixes |
| Jani | Review ambiguous geographic cases and decide whether to promote them to required outcomes |

Create only these files. Paths are relative to the SailboatOS root.

- `apps/web/test/ionian-routing-fixtures.ts` holds typed cases, evidence and classifications. Copy the seed coordinates here so tests never depend on this package or a local directory.
- `apps/web/test/ionian-routing-benchmarks.test.ts` holds the offline Node tests. The existing npm test glob picks up this file.
- `docs/features/ionian-routing-benchmark-results.md` records outcomes, open issues and reproduction steps.

Keep this handoff and all existing code read-only. No package changes, dependencies, service restarts, live boat data, production fixes, external messages or pushes. Keep local commits path-specific. Never stash or reset another agent's edits. If any target already exists, inspect ownership before modifying it.

## Start on the correct version

Use Jani’s local checkout at `C:\Users\OWNER\Projects\sailboat-os` or a separate checkout that includes `558e2cc`. It contains the wider A* detour search. The remote may lag. A ZIP supplies the assignment and seed data only. It requires the existing SailboatOS checkout with dependencies installed.

Run in PowerShell from the repository root. If using a ZIP, substitute the extracted package folder for `$packet`.

```powershell
git status -sb
git log -1 --oneline
git merge-base --is-ancestor 558e2cc HEAD
if ($LASTEXITCODE -ne 0) { throw "Routing baseline missing. Use the local checkout that includes 558e2cc." }
$packet = "docs/features/grok-routing-benchmarks"
node --import tsx "$packet/baseline.mjs"
node --import tsx --test apps/web/test/voyage-corridor.test.ts
```

Compare with [BASELINE.md](BASELINE.md). Record the actual HEAD and any local changes to routing files before attributing differences. If the code has advanced, report differences without resetting the checkout. The baseline runner prints observations only. Your task is to turn these into trustworthy regression checks.

## Test design

1. Preserve all 12 IDs and ordered latitude/longitude pairs in [cases.json](cases.json). Run each case forward and in reverse, including reversal of intermediate points. Label the coordinates as unverified bench data. The original seven area pairs cover Preveza–Corfu, Preveza–Paxos, Lefkada–Meganisi, Vasiliki–Fiskardo, Gouvia–Othonoi, Sivota–Lakka and Nidri–Ithaca.
2. Use the runner’s fixed 5 kn setup, one 06:00 UTC departure and synthetic uniform field. No network, clock dependence, browser, credentials or optional chart downloads. Exercise the public functions directly. Keep each case and direction identifiable in test output.
3. For each of the 20 baseline successes require a nonempty shortlist. Check **every** option. Reconstruct the path from the start and each leg’s `endPoint` through `grid.position(row, lane)`. Assert the requested start and end, ordered intermediate points within 1e-6 degrees, finite coordinates, strictly increasing leg times, continuous elapsed time, valid deadline and positive distance. Check each segment with `grid.blocked`. Verify distance against an independently computed great-circle lower bound summed via the required points, allowing 1% for the local projection. At fixed speed with no currents or manoeuvres check elapsed hours against miles divided by five. Ensure swapped trips preserve the same constraints. Do not require identical alternatives in each direction.
4. For the two rejected fixtures in each direction, require the correct endpoint-specific mapped-land rejection on the baseline. A generic exception, empty shortlist or silently snapped position fails. Keep these classified as observations of the current coastline. If new evidence changes classification, report it for joint review before updating expectations.
5. Check repeatability using the same inputs twice, including ordered coordinates and timings. Avoid pinning a specific path across future versions. Add controls for coincident endpoints, invalid coordinates and an impossible deadline. Include a deliberately corrupted path that proves the waypoint validator detects a missing intermediate point.
6. **Independent geometry evidence matters.** The same polygon source cannot detect its own omissions. For at least two obstacle cases, add a small independent reference check using traceable evidence if available. Record source, version, rights, coverage, coordinate order and uncertainty. Use only material permitted for redistribution. Do not copy commercial charts or assume visual map tiles are authoritative. If independent evidence is unavailable, exercise your segment validator with synthetic obstacle polygons and deliberate crossing and boundary-touch controls. Mark the real geography as unverified in the report. Never infer navigational safety or clearance from these tests.

## Integration references

Read `apps/web/test/voyage-corridor.test.ts` for current behavior, `apps/web/src/voyage-corridor.ts` for geometry, `voyage-planner.ts` for route evaluation and `voyage-detour.ts` for fallback behavior. See [baseline.mjs](baseline.mjs) for the exact call signature. Use `grid.levels` for the final row. User points are in `grid.stops`. Automatic turns also appear in `grid.gates`. Follow actual leg endpoints instead of assuming twelve legs.

## Finish and return to Codex

```powershell
node --import tsx --test apps/web/test/ionian-routing-benchmarks.test.ts
node --import tsx --test apps/web/test/voyage-corridor.test.ts
npm.cmd run typecheck
npm.cmd test
git status -sb
```

Report each case and direction, outcome, shortest distance, added bends and independent evidence status. Record any suspicious shortcuts, unexpected failures, direction asymmetry or major runtime outliers. Do not enforce machine-specific time limits as test assertions. Compare against the same checkout before blaming unrelated suite failures. If a genuine regression is found, preserve the reproduction and report it to Codex without weakening expectations or changing production code.

Commit only the three named paths. Return the commit hash, exact commands and results, unresolved cases and a minimal reproduction for each finding. A finding should identify case ID, direction, input points, expected behavior, observed result and first offending segment if relevant. Codex will handle production fixes and rerun the suite before integrating geographic changes.
