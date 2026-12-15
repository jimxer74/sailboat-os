# Sailboat OS on the Raspberry Pi bench kit

This is the step-by-step setup for the bench kit in the [README](../README.md): a Raspberry Pi 4 (4 GB), a SanDisk High Endurance 64 GB microSD card and a USB GPS. At the end the Pi runs Sailboat OS at boot, reads the GPS, and the phone opens the app. Nothing here touches the boat's wiring, the Axiom or the autopilot. The software only reads data.

The bench kit has no MacArthur HAT and no boat sensors. A USB GPS gives position, speed over ground and course over ground. Depth, wind, heading, batteries and the rest stay **missing** and are shown as missing, never as zero. The deterministic alarm "GPS position is missing, invalid or stale" is expected until the GPS has a fix. See [Troubleshooting](#troubleshooting).

## Data source: simulated or live

| Variable | Default | Meaning |
| --- | --- | --- |
| `SAILBOAT_SOURCE` | `simulated` | `simulated` replays the fake boat from `deploy/signalk/hr38.log`. `live` starts no playback and leaves Signal K's own data connections alone. Any other value stops the supervisor with an error. |
| `GPS_DEVICE` | not set | Live mode only. A serial device such as `/dev/serial/by-id/usb-...-if00` or `/dev/ttyACM0`. Adds or replaces a Signal K connection with the id `usb-gps`. |
| `GPS_BAUD` | not set | Required when `GPS_DEVICE` is set. There is deliberately **no default**. See [Find the baud rate](#find-the-baud-rate). |

What live mode changes:

- No `playback` child process. The fake-boat connection is removed from `data/signalk/settings.json`. Every other connection (anything you add in the Signal K admin) stays as it is.
- The alarm engine and the recorder are started with `SIMULATED=0`. That is where the "simulated" flag in `/api/sensors`, `/api/health`, `/api/data-quality` and the app's "Simulated data" banner comes from, so the app says it is showing live data.
- The demo anchor watch is not armed. In simulated mode the alarm engine arms an anchor at the fake boat's drop point from `deploy/signalk/anchor.json`. In live mode `AUTO_ANCHOR_FILE` is forced empty. Set a real anchor watch from the app.
- Signal K is started without `--override-timestamps`. That flag exists to replay old logs as if they were now. Live data keeps the timestamp the source gives it, and `npm run sensors` can show a Pi clock that disagrees with the GPS. Alarm freshness is still measured from when the Pi received each value.

The shipped unit file stays simulated. Live mode is something you switch on.

## 1. Flash the card

Use [Raspberry Pi Imager](https://www.raspberrypi.com/software/) on your PC and write **Raspberry Pi OS (64-bit)** to the SanDisk card. The Lite (no desktop) variant is enough, because you only use SSH and the phone.

Do **not** use the OpenPlotter image for this setup. OpenPlotter ships its own Signal K server, and Sailboat OS starts its own Signal K on port 3000 too. The two clash on that port. If you prefer OpenPlotter later, stop its Signal K first (see its own documentation for the service name), or set `SIGNALK_PORT` for Sailboat OS to a free port in the unit. That combination is not tested here. The project plan still names OpenPlotter for the boat, see [architecture.md](architecture.md). The bench setup below is the plain, smaller step.

Before writing, open the Imager's OS customisation (the gear, or "Edit settings") and set:

- Hostname: `sailboat`
- Username: `pi`, and a password you will remember. The unit file expects `/home/pi`.
- Wi-Fi: your network name, password and country
- Enable SSH

Write the card, put it in the Pi, connect the USB GPS and power on.

## 2. Connect

From your PC, after about a minute:

```bash
ssh pi@sailboat.local
```

If `sailboat.local` does not resolve, find the Pi's address in your router and use `ssh pi@<address>`.

## 3. Install Node 22 and git

The repository needs Node 22 or newer. The recorder uses Node's built-in `node:sqlite`, so take a current 22.x from NodeSource:

```bash
sudo apt update
sudo apt install -y curl git ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

`node -v` must print `v22` or higher.

## 4. Get the code and build it

```bash
git clone https://github.com/jimxer74/sailboat-os.git ~/sailboat-os
cd ~/sailboat-os
npm ci
npm run build
```

The build can take several minutes on a Pi. It has not been timed on this kit.

**Serial port driver.** Signal K reads a serial GPS through the `serialport` package. In this repository's lockfile it is an *optional* dependency of `signalk-server` (version 11.0.1, with `@serialport/bindings-cpp` 11.0.3). That package ships a prebuilt arm64 Linux binary (`prebuilds/linux-arm64/node.napi.armv8.node`) and loads it through `node-gyp-build`, so `npm ci` should not compile anything on a 64-bit Pi. Because it is optional, npm would carry on silently if it could not be installed. Check:

```bash
ls node_modules/serialport/package.json node_modules/@serialport/bindings-cpp/prebuilds/linux-arm64/
```

Both must exist. This is read from the installed package on the PC. It has not been run on a Pi yet. If a step here differs on the Pi, trust the Pi and fix this page.

## 5. Install the service and check it in simulated mode

```bash
sudo cp deploy/sailboat-os.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now sailboat-os
sudo systemctl status sailboat-os --no-pager
```

Without any settings it runs the fake boat. That proves the whole stack before you add the GPS. Check:

```bash
curl -s http://127.0.0.1:8080/api/health
```

You should see `"simulated":true`. On the phone, open `http://sailboat.local:8080`. Install the app and the optional HTTPS and ntfy steps are in [phone.md](phone.md). On the Pi, `npm run tls:create` needs `openssl`, and `npm run ntfy:fetch` downloads the pinned arm64 ntfy server (see phone.md for the checksum table).

`npm run service:*` is only for Windows. On the Pi use `systemctl` and `journalctl -u sailboat-os`. `npm run service:status` still prints the supervisor's children from `data/supervisor-status.json`.

## 6. Check the GPS

Plug the GPS into a USB port. Then:

```bash
lsusb
ls -l /dev/serial/by-id/
groups
```

- `/dev/serial/by-id/` lists the device with a stable name. Use that path in `GPS_DEVICE`. A name like `/dev/ttyACM0` or `/dev/ttyUSB0` can change between plugs. The Signal K documentation says USB serial adapters usually appear as `/dev/ttyUSB0`; GPS modules that present as a CDC serial device usually appear as `/dev/ttyACM0`.
- The user that runs the service (`pi`) must be in the `dialout` group to open the port. If `groups` does not list it:

```bash
sudo usermod -aG dialout pi
sudo systemctl restart sailboat-os
```

Log out and in again for the interactive shell to pick up the group.

### Find the baud rate

The standard NMEA 0183 rate is 4800. Many modern USB GPS receivers use 9600, and u-blox receivers are commonly 9600 by default. AIS receivers and multiplexers use 38400. A GPS that appears as a USB CDC serial device may ignore the rate, but the software still has to be given one. Do not guess: look at the data.

Stop the service first. Two programs reading one serial port split the data between them.

```bash
sudo systemctl stop sailboat-os
DEV=/dev/serial/by-id/usb-REPLACE_ME-if00     # the path from ls above
for b in 4800 9600 38400 115200; do
  echo "== $b"
  stty -F "$DEV" $b raw -echo
  timeout 4 head -n 6 "$DEV"
done
```

The right rate prints readable lines like `$GPRMC,...*5A` or `$GNGGA,...*4F`. A wrong rate prints rubbish or nothing. Take the first rate that shows clean lines. If every rate prints nothing, check the device path, the cable and that the GPS has power (many have an LED).

In `$..RMC` lines the field after the time is `A` when the receiver has a fix and `V` when it does not. Indoors, `V` is normal. Put the GPS near a window or outside and wait a few minutes.

`picocom` also works: `sudo apt install picocom` then `picocom -b 4800 /dev/ttyUSB0` (exit with Ctrl-a Ctrl-x), as in the [Signal K documentation](https://demo.signalk.org/documentation/Configuration/NMEA_Connections.html).

## 7. Turn on live mode

Use a systemd drop-in, so the shipped unit file stays unchanged and `git pull` cannot overwrite your settings. Use your own device path and baud rate:

```bash
sudo mkdir -p /etc/systemd/system/sailboat-os.service.d
sudo tee /etc/systemd/system/sailboat-os.service.d/live.conf >/dev/null <<'EOF'
[Service]
Environment=SAILBOAT_SOURCE=live
Environment=GPS_DEVICE=/dev/serial/by-id/usb-REPLACE_ME-if00
Environment=GPS_BAUD=9600
EOF
sudo systemctl daemon-reload
sudo systemctl restart sailboat-os
```

(You can instead remove the `#` from the three commented `Environment=` lines in `/etc/systemd/system/sailboat-os.service`. A drop-in is easier to switch off.)

On start the supervisor prints `Data source: LIVE` to the journal. If `GPS_DEVICE` is set without `GPS_BAUD`, or a variable is invalid, it stops with a clear message and systemd retries every 2 seconds. Read it with `journalctl -u sailboat-os -n 30 --no-pager`.

**What the variables do to `data/signalk/settings.json`.** Each start in live mode removes `fake-boat`, keeps every other connection, and adds or replaces `usb-gps`. The `usb-gps` entry is rewritten from the variables on every start, so a change made to that one connection in the Signal K admin is overwritten. To manage the GPS in the admin instead, leave `GPS_DEVICE` unset and add the connection there (Connections, NMEA 0183, Serial). The next start leaves it alone. The connection that is written is:

```json
{
  "id": "usb-gps",
  "enabled": true,
  "pipeElements": [
    {
      "type": "providers/simple",
      "options": {
        "logging": false,
        "type": "NMEA0183",
        "subOptions": { "type": "serial", "device": "<GPS_DEVICE>", "baudrate": <GPS_BAUD> }
      }
    }
  ]
}
```

This is the shape that `signalk-server` 2.38 reads: `@signalk/streams/dist/simple.js` (the `NMEA0183` input with `subOptions.type: "serial"`) and `dist/serialport.js` (which uses `device` and `baudrate`). The Signal K admin lists it as an editable NMEA 0183 serial connection.

## 8. Verify

1. **Health.** `curl -s http://127.0.0.1:8080/api/health` must show `"simulated":false`. `components.feed.status` is `absent` while nothing arrives and `fresh` once values flow. `curl -s http://127.0.0.1:8080/api/sensors` also shows `"simulated":false`.
2. **Signal K.** Open `http://sailboat.local:3000/admin/`. Under Server, Connections, `usb-gps` should say it is connected to your device. Under Data Browser, `navigation.position` should appear with source `usb-gps` once the GPS has a fix. Command line: `curl -s http://127.0.0.1:3000/signalk/v1/api/vessels/self/navigation/position`.
3. **Sailboat OS.** `cd ~/sailboat-os && npm run sensors` lists each input with its source, freshness and the difference between the Pi's clock and the GPS timestamp. The `position` row should say `usb-gps`. A large difference means the Pi's clock is wrong. A Pi has no battery-backed clock, so it takes the time from the network when it has one.
4. **Phone.** Open `http://sailboat.local:8080` on the same Wi-Fi. No "Simulated data" banner should show. Install steps, HTTPS and notifications are in [phone.md](phone.md). If the phone cannot resolve `.local` names, use the Pi's IP address from `hostname -I`.

## Switch back to simulated

```bash
sudo rm /etc/systemd/system/sailboat-os.service.d/live.conf
sudo systemctl daemon-reload
sudo systemctl restart sailboat-os
```

Simulated mode replaces Signal K's connections with the fake boat only. If `settings.json` held any real connection (including `usb-gps`), the supervisor first copies it to `data/signalk/settings.live-backup.json`. To go back to live and keep what you had, restore it before enabling live mode again (`cp data/signalk/settings.live-backup.json data/signalk/settings.json`) or just set the variables again.

## Troubleshooting

| What you see | Check |
| --- | --- |
| Service is in a restart loop | `journalctl -u sailboat-os -n 50 --no-pager` and `tail -n 30 ~/sailboat-os/logs/*.log`. A message about `GPS_BAUD` or `SAILBOAT_SOURCE` is a typo in the drop-in. |
| Signal K will not start, or a port is already in use | Something else holds the port. `sudo ss -ltnp | grep -E ':(3000|8080|8787)'`. A second Signal K (OpenPlotter, an earlier manual run) is the usual cause. |
| App still says Simulated | `systemctl show sailboat-os -p Environment` must list `SAILBOAT_SOURCE=live`. You must run `daemon-reload` after editing a unit or drop-in. |
| `usb-gps` says Permission denied | The service user is not in `dialout`. See step 6, then restart the service. |
| `usb-gps` says File not found or No such file | The device name is wrong or the GPS was unplugged. Re-run `ls -l /dev/serial/by-id/`. |
| `Cannot find module 'serialport'` in the Signal K log | The optional dependency did not install. Run the `ls` check in step 4, then `cd ~/sailboat-os && npm ci` again and restart. |
| Connected, but no `navigation.position` | Wrong baud rate (rubbish data), or no fix. Repeat [Find the baud rate](#find-the-baud-rate) with the service stopped. Check that the `RMC` status is `A`. |
| `GPS position is missing, invalid or stale` alarm | This is the deterministic stale-GPS alarm. It is correct while there is no fix, and it clears when position arrives. If the phone has ntfy set up it also sends a notification. |
| Other inputs show missing or alarms for them | The bench kit has no depth, wind or battery sensors. Missing is the correct state. It is never shown as zero. |
| Playback still running in live mode | `cat ~/sailboat-os/data/supervisor-status.json` must not list a `playback` child. If it does, the old service is still running: `sudo systemctl restart sailboat-os`. |
| `sailboat.local` does not resolve | Use the IP address (`hostname -I` on the Pi, or your router's client list). |

## What was and was not checked

- Verified on the Windows development PC: the supervisor in both modes on alternate ports. Live mode started no playback, reported `"simulated":false`, left the anchor unset, and Signal K loaded the `usb-gps` connection (it tried to open the port and reported the missing device). Simulated mode was unchanged, with playback running, `"simulated":true` and the demo anchor armed. These are also covered by `scripts/signalk-source.test.mjs`.
- Not checked: any step on the Pi itself, any real GPS, the serial driver on arm64 (the prebuilt file is present in the package, not run), and the baud rate of this particular GPS. The make and model are not recorded in the repository.
- Whether `usb-gps` is the best long-term connection once the MacArthur HAT and the boat's NMEA 2000 data arrive. That belongs to the later installation, see [hr38-inputs-inventory.md](hr38-inputs-inventory.md).
