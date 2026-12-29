# Running Sailboat OS as an appliance

**Scope:** v0.1 appliance/run instructions, preserved as reference. Next-version launch/build structure is selected in its first UI-led slice; [AGENTS](../AGENTS.md) governs development. Do not modify or start v0.1 merely to test the richer simulator.

`npm run local` builds the app and starts the supervisor in the foreground. Ctrl+C stops every child. That is the dev loop.

The supervisor (`scripts/supervisor.mjs`) is what you leave running. If Signal K, the alarm engine, the web server, the playback feed, or the notifier stub exits, only that process is started again. The wait is 1 second, then 2, 4, 8, 16, and then 30 seconds. Logs rotate in `logs/`. `npm run service:status` prints PIDs, uptime, restart counts, and `GET /api/health`.

`GET /api/health` reports Signal K, the alarm engine (the process answering), feed freshness (age of the newest navigation or electrical value), and how many notifier messages are still queued.

## Windows 11

Node 22 or 24 must be on `PATH`. Git Bash or PowerShell both work for the npm scripts. The task is registered for the current user at logon. It is hidden and has no console window.

No administrator rights:

```powershell
npm run service:install
npm run service:start
npm run service:status
npm run service:logs
npm run service:stop
npm run service:uninstall
```

`install` uses `Register-ScheduledTask` for the current user. If Windows asks for an administrator, you are in a policy that blocks user tasks. Run the same command from a normal user PowerShell, not an elevated one, and leave the Task Scheduler "Run with highest privileges" box unchecked. The script does not set that box.

`npm run service:start` builds when `dist` is missing or older than the sources or `package-lock.json`, and logs that it is doing so. The supervisor does the same when the logon task starts it, so a fresh `npm ci` does not keep yesterday's build.

The task also restarts the supervisor if the supervisor itself dies. Children are restarted by the supervisor.

The phone URL, the firewall rule, and ntfy are in [phone.md](phone.md).

## Raspberry Pi (OpenPlotter / Debian)

The step-by-step guide for the bench kit (Pi 4, microSD, USB GPS), from flashing the card to a live GPS, is [raspberry-pi-setup.md](raspberry-pi-setup.md). The notes below are the short form.

By default every start runs the simulated fake boat. `SAILBOAT_SOURCE=live` turns that off: no playback feed, Signal K keeps its own connections, and the app reports the data as not simulated. `GPS_DEVICE` and `GPS_BAUD` (live mode only) add a serial NMEA 0183 GPS as the Signal K connection `usb-gps`. Commented examples are in `deploy/sailboat-os.service`. `npm run local` honours the same variables.

Build once:

```bash
npm ci
npm run build
```

Copy `deploy/sailboat-os.service` to `/etc/systemd/system/sailboat-os.service` and edit `User`, `WorkingDirectory`, and `ExecStart` if the checkout is not `/home/pi/sailboat-os`.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now sailboat-os
sudo systemctl status sailboat-os
```

`Restart=always` brings the supervisor back. The supervisor brings a crashed child back. Installing the unit needs root. Running the service does not.

Logs on the Pi are still the files in `logs/` plus `journalctl -u sailboat-os`.
