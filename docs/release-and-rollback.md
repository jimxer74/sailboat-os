# Release and rollback

**Scope:** historical v0.1 bench/release evidence; not a current runtime verification result or mandatory packaging gate. [AGENTS](../AGENTS.md), [DELIVERY](../DELIVERY.md) and [SAFETY](../SAFETY.md) govern current work.

Written 14 December 2026 for the HR38 bench baseline (Windows 11 PC, simulated boat). It covers a reproducible install, playback, how to cut a release, and how to go back to an earlier one.

**Verification.** Everything marked **Verified** was run on 14 December 2026 in a fresh clone of the local repository (so unpushed commits were included), on Node 24.12.0 and npm 11.6.2. Everything marked **Not verified** was written from the repository's scripts and docs and has not been run. The steps here do not command anything on the boat. SailboatOS observes and advises only.

## Baseline, 14 December 2026

| Item | Result |
| --- | --- |
| Revision tested | `ceb033d` on `main` ("Keep LF line endings in every clone so a Windows checkout passes the tests"), in a fresh clone |
| `npm ci` | 1,036 packages added in about 38 s. It reports 28 vulnerabilities (24 moderate, 3 high, 1 critical). Not investigated or changed. |
| `npm run typecheck` | Passes (all five projects). |
| `npm run build` | Passes. Vite warns that some chunks are over 500 kB. |
| `npm test` groups | All pass, 415 tests in total (table below). |
| `npm run generate:log` | Rewrites `deploy/signalk/hr38.log` byte for byte. `git diff` stays empty. |

Test counts, run with `node --import tsx --test` per group on the fresh clone:

| Workspace or group | Tests | Pass | Fail |
| --- | --- | --- | --- |
| `packages/boat-config` | 8 | 8 | 0 |
| `packages/layout` | 14 | 14 | 0 |
| `services/alarm-engine` | 74 | 74 | 0 |
| `services/fake-boat` | 7 | 7 | 0 |
| `apps/web` | 286 | 286 | 0 |
| `test/` (integration) | 2 | 2 | 0 |
| `scripts/` | 24 | 24 | 0 |
| **Total** | **415** | **415** | **0** |

The same suite in the working checkout, with Codex's uncommitted Voyage Intelligence changes in the tree, ran 418 tests with 0 failures and passed typecheck. The extra 3 tests are in the uncommitted voyage work.

**Finding: line endings.** The first fresh-clone run had 4 failures (2 in `services/fake-boat`, 2 in `apps/web`). Git for Windows ships with `core.autocrlf=true`, so a plain clone turned `deploy/signalk/hr38.log` into CRLF and the playback and fixture comparisons failed. The working checkout did not show it because its local config sets `core.autocrlf false`. A `.gitattributes` (`* text=auto eol=lf`) was added, and the same fresh clone then passed everything. **Verified.**

## Reproducible install from a clean clone

Requirements: Node.js 22 or newer (`engines` in `package.json`), npm, and Git. Verified on Node 24.12.0. **Node 22 is not verified.**

```powershell
git clone https://github.com/jimxer74/sailboat-os.git
cd sailboat-os
npm ci
npm run typecheck
npm test
npm run build
```

- **Verified** (cloned from the local path instead of origin, so the commits that are not pushed yet were included). Cloning from GitHub itself is **not verified** until the unpushed commits are pushed.
- `npm ci` may warn that an optional native module (serial port, Bluetooth) failed to build. The fake boat does not need it.
- `npm test` builds `packages/boat-config` and `packages/layout` first, then runs every suite. It starts its own temporary Signal K servers, so allow about 3.5 minutes. **Verified** per group (see above). The single combined `npm test` command passed in the working checkout on the same day.
- `scripts/playback-feed.test.mjs` is a known timing-sensitive test. It passed in this run. If it is the only failure, run it alone: `node --import tsx --test scripts/playback-feed.test.mjs`.
- Do not delete the clone's `data/` folder while the service runs. It is ignored by Git (see [what to keep](#what-to-keep-when-rolling-back)).

## Run the playback (the fake boat)

The fake boat is a 160-second multiplexed log, `deploy/signalk/hr38.log`, played into a real Signal K server and looped. The alarm engine, the web server and a notifier run beside it, started by `scripts/supervisor.mjs`.

| Way to run | Command | Status |
| --- | --- | --- |
| Foreground, dev loop | `npm run local` (Ctrl+C stops everything) | Not verified in this run. It fixes the ports at 8080, 3000, 8787, 8789 and 10112 and stops if one is taken. |
| Foreground, other ports | `node scripts/supervisor.mjs` with `WEB_PORT`, `SIGNALK_PORT`, `ALARM_PORT`, `NTFY_PORT`, `PLAYBACK_PORT` set | **Verified** (see below) |
| Background service (Windows) | `npm run service:start`, `npm run service:status`, `npm run service:stop` | **Verified** on the working checkout. See [service.md](service.md). |
| Containers | `docker compose up --build` | Not verified. Docker is not used on the bench PC. |

**Verified.** In the fresh clone, with the real service still running on 8080, the supervisor was started with `WEB_PORT=18080 SIGNALK_PORT=13000 ALARM_PORT=18787 NTFY_PORT=18789 PLAYBACK_PORT=20112`. After 35 s:

- `GET /` returned 200 (the web app), `GET /api/health` returned 200 with Signal K connected, the alarm engine up and the feed fresh.
- `GET /api/autopilot-overload/status` returned 200 with `"enabled":false` (the rule is off by default), `GET /api/awa` returned 200.
- `npm run sensors` (with `ALARM_PORT` set) printed the sensor table: the simulated boat's inputs arrived with source, freshness and timestamp.
- Stopping the supervisor with `taskkill /T` left nothing listening on 18080.

The playback is simulated. The status endpoint reports `"simulated":true`. Never read it as boat data.

To record and replay simulated readings, `npm run history -- record 180`, `list`, `replay` and `export` are documented in [history.md](history.md). **Not run in this baseline.**

Services and ports (defaults):

| Port | Process |
| --- | --- |
| 8080 | Web app, with `/api` and `/signalk` proxied |
| 3000 | Signal K |
| 8787 | Alarm engine API |
| 8789 | Notifier (stub or ntfy) |
| 8790 | Time-series recorder (`/api/history`, `/api/recorder`) |
| 10112 | Playback feed into Signal K |

## Cut a release

**Not verified: no tag has been created.** The convention below is proposed for the bench phase. A tag marks a revision that passed the checks and that you could return to.

**Naming.** Annotated tags `v0.<minor>.<patch>-bench`, for example `v0.1.0-bench`. Drop the `-bench` suffix only once a build has run on the boat. Use annotated tags (`-a`) so the tag carries a message and a date.

Checklist before tagging, on a clean working tree (`git status` shows nothing that is yours or Codex's, or the tag is made from a separate clean clone of the commit):

1. `git status -sb` and `git rev-parse HEAD`: record the branch and the full commit.
2. Fresh clone of that commit, `npm ci`, `npm run typecheck`, `npm test`, `npm run build`. Record the test counts per group, as in the baseline table.
3. Start the stack (`npm run service:start` or the alternate-port supervisor above). Check `/api/health`, `/api/sensors` and `/api/autopilot-overload/status`. Stop it.
4. Write down: Node and npm versions, Signal K version (`signalk-server` 2.38.0 in `package.json`), the commit, the test counts, the date, and anything unusual.
5. Tag and push the tag only when the owner says so:

```powershell
git tag -a v0.2.0-bench -m "Bench baseline 2026-12-14: 415 tests pass, typecheck and build pass"
git push origin v0.2.0-bench
```

6. Add a line to this file or to [bench-baseline.md](bench-baseline.md) with the tag, commit and results.

A tag does not contain `data/` (it is not in Git). Copy it separately, see below.

## Roll back

**Not verified: there is no tag to roll back to yet, and the recovery rehearsal that [bench-baseline.md](bench-baseline.md) calls for has not been done.** The clone, install, typecheck, test and build steps of this procedure are the ones verified above.

Roll back in a **separate checkout**, never inside a working tree that has uncommitted work. The shared checkout here has other people's uncommitted changes.

1. Stop the running stack: `npm run service:stop` (or Ctrl+C for `npm run local`).
2. Back up the data folder (next section) to somewhere outside the repository. Keep the originals.
3. Make a clean checkout of the previous tag:

```powershell
git fetch --tags
git worktree add ..\sailboat-os-rollback v0.1.0-bench
cd ..\sailboat-os-rollback
npm ci
npm run build
```

4. Copy the saved data files back (below), then start it: `npm run service:start` from that folder. If the Windows task points at the other folder, run `npm run service:uninstall` there and `npm run service:install` here first. `service:start` rebuilds `dist` if it is older than the sources.
5. Check `/api/health`, the simulated readings, the layout and the logbook before relying on it.
6. To return to the newer build, stop this stack and start the original folder again. `git worktree remove ..\sailboat-os-rollback` when you are done.

Check compatibility before copying old data forward. A build that does not know a file ignores or replaces it. Avoid replaying an old notification queue.

## What to keep when rolling back

`data/` is in `.gitignore`, so `git checkout` never touches it and a tag never contains it. These are the paths the supervisor uses (`scripts/supervisor.mjs`), relative to the repository root. The paths are **Verified** from the source. The files exist on the working checkout, except `autopilot-overload.json`, which appears the first time the rule is configured through `PUT /api/autopilot-overload`.

| Path | What it holds | Keep? |
| --- | --- | --- |
| `data/awa-alarm.json` | Apparent-wind alarm setting | Yes |
| `data/ais-alarm.json` | AIS closest-approach alarm settings | Yes |
| `data/autopilot-overload.json` | Autopilot overload thresholds and the on or off switch (off by default; created on the first PUT) | Yes, once it exists |
| `data/layouts/` | Saved page layouts, one timestamped JSON each | Yes |
| `data/logbook/entries.jsonl` | The append-only logbook | Yes, always |
| `data/history/` | Time-series recorder database (`recorder.sqlite` with its `-wal` and `-shm` files; stop the service before copying), the old bench recorder (`bench.sqlite`) and exported JSONL sessions | Yes |
| `data/recorder.json` | Recorder paths, rates and retention (created on the first PUT) | Yes, once it exists |
| `data/signalk/` | Signal K server settings and plugin configuration | Yes |
| `data/charts/` | Offline chart packs. They are large and not in Git. | Yes, or rebuild with `tools/charts/build-pack.sh` |
| `data/tls/` | HTTPS certificate and key. Keep private. | Yes, private |
| `data/ntfy-queue.jsonl` | Notifications waiting to be sent | No. Do not replay an old queue. |
| `data/supervisor-status.json`, `logs/` | Runtime state and logs | No |

Tracked in Git, so they come back with the checkout: `packages/boat-config/boats/hr38.json` (the boat file) and `deploy/signalk/anchor.json` (the simulated anchor drop). If you edited either by hand, save a copy first.

## Known gaps

- Cloning from GitHub, Node 22, `npm run local` itself, Docker, and the history recorder were not run in this baseline.
- The rollback rehearsal with a real tag is still open.
- `npm audit` was reviewed on 14 December: see Dependency audit below. One high finding (zod) remains.
- Nothing from this baseline has been pushed yet.

## Dependency audit, 14 December 2026

`npm audit` went from 28 findings (1 critical, 3 high, 24 moderate) to 17 (0 critical, 1 high, 16 moderate).

- `npm audit fix` (no breaking changes) moved `linkedom` (a test-only dependency) to 0.18.15 and its `css-select` and `css-what` chain. That cleared 3 moderate findings.
- Four `overrides` in the root `package.json` lift copies inside Signal K's own dependency tree that Signal K pins to old releases: `lodash` 3.10.1 under `@signalk/signalk-schema` (critical, prototype pollution and command injection) to 4.18.x, `nanoid` 3.1.x under `primus` (high) to 3.3.x, and `validator` 7.x and 10.x under `tv4-formats` and `z-schema` (high) to 13.15.x. The code that uses them calls `clone`, `get`, `set`, `merge`, `assign`, `omit`, `forIn`, `isUndefined`, `isEmail`, `isURL`, `isIP` and `isCreditCard`, which exist with the same meaning in the newer releases. The full test suite, including the test that runs the real Signal K server, passes with them. Remove an override when Signal K stops pinning the old release (`signalk-server` 2.38.0 is the latest today).
- Left: **zod** (high, memory use when validating oversized constrained collections). The fix is zod 4, a major change that touches every schema in the boat file, layout, recorder and alarm engine. The inputs are the boat file in the repository and the layout JSON saved from the app on the local network, so the risk is a crash of one local process, not data exposure. Needs a decision before it is worth the migration.
- Left: 16 **moderate** findings. 14 are inside `signalk-server` (`uuid`, `glob` and `minimatch` through `archiver`, `mqtt` and `help-me`), where the only fix `npm audit` offers is a downgrade to `signalk-server` 0.1.32. Two come from `vite-plugin-pwa` and `workbox-build` (`glob`), which run only when the web app is built, not on the boat.
