# Recording and offline replay

**Superseded.** New history is recorded by the [time-series recorder](features/time-series-recorder.md), a supervised process with per-path sampling, quality states, gaps, retention, export and replay. This page describes the earlier one-off bench recorder. It is kept so old sessions in `data/history/bench.sqlite` can still be listed, exported and replayed. It gets no new features.

The Windows bench recorder is an optional process for the simulated HR38. Use Node 24 with the project dependencies installed. Node may print an experimental SQLite warning. The alarm service has no dependency on the recorder or its database.

## Capture a session

Start `npm run local`, then use a second terminal at the project root.

```powershell
npm run history -- record 180
npm run history -- list
npm run history -- replay
npm run history -- export
```

The first command collects 180 samples at one-second intervals. The default is 60 samples. A 180-second run normally spans the entire 160-second simulator loop. Keep the local stack running until recording finishes. The recorder checks the simulated HR38 flag at the local alarm port and subscribes independently to the local Signal K port. If you change ports, use the same ALARM_PORT and SIGNALK_PORT in both terminals.

List shows the retained sessions. Replay and export default to the most recent session. Append a session ID to select another one. Export prints the path of a new JSONL file. Pass that path to `npm run history -- replay` to review it offline. Keep the original boat profile alongside the export. Replay checks its hash.

## What a sample means

Each version 1 frame stores the session ID, boat ID, simulation flag, profile hash, sample time, connection status, stream times and latest available readings for the configured paths. The readings include source and timing metadata where available. Timestamps use Unix milliseconds. The recorder takes one snapshot per tick. Unchanged values retain their original ages. Short events between ticks can be missed.

Replay uses the recorded clock and current pure alarm rules. It prints changes in severity, connection status, sampling gaps over 1.5 seconds and backward clock jumps. Anchor watch, the wind range latch, acknowledgements and notification delivery are excluded. Results can change across software revisions. Replay runs offline and sends no notifications.

## Storage and recovery

`data/history/bench.sqlite` retains the newest 86,400 frames across all sessions by default. Set HISTORY_MAX_SAMPLES to a positive integer before recording to change the limit. Lowering it can prune older recordings on the next write. Export important sessions first. SQLite reuses freed pages and the file may retain its previous size. A single payload over 32 KiB stops capture. Exports are independent and outside automatic retention.

Each sample and its retention update commit together. Following an interruption, list the sessions and replay the retained frames. Start a new recording to resume. Disk errors stop the recorder independently of live alarms. The per-second write rate is a bench setting pending Pi storage measurements.

The first Windows trial used accelerated simulated input for 45 samples. The SQLite session and its exported JSONL produced identical replay output, including house battery, starter voltage and bilge events.
