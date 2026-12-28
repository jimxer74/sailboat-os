# Phone on the boat LAN

The phone is a client. Nothing on the phone starts the engine, steers, or pumps. Alarms are decided on the boat computer. The phone displays them and, when the ntfy app is subscribed, receives them with no internet.

Jani's PC is Windows 11. The boat computer later is a Raspberry Pi 4 running OpenPlotter. The phone is a Samsung Galaxy S24+ with Chrome. The steps below are the same on both computers except where a command says Windows or Pi.

## 1. Start Sailboat OS

From the repo root, in PowerShell or Git Bash:

```powershell
npm ci
npm run local
```

`npm run local` listens on every interface. The default bind is IPv6 `::` with IPv4 included, which is the dual-stack form of `0.0.0.0`. Set `WEB_HOST=0.0.0.0` before the command for an IPv4-only socket. Set `WEB_HOST=127.0.0.1` to refuse the phone.

The log prints lines like:

```text
Phone: http://192.168.1.40:8080
```

That address is what the phone opens. `localhost` on the phone is the phone itself, not the PC.

To keep it running after the window closes, use [service.md](service.md). No administrator rights for the Windows logon task.

## 2. Windows firewall (administrator)

Windows blocks inbound connections from the phone until a rule exists. This step needs an elevated PowerShell. It allows TCP 8080 (the app), 8443 (HTTPS), and 8789 (ntfy) on the Private profile only. Public and Domain stay closed. Do not forward these ports to the internet. The topic has no password.

```powershell
npm run firewall:install
```

Remove it later with `npm run firewall:uninstall` (also elevated).

On the Pi, OpenPlotter usually has no host firewall. If `ufw` is active, allow those three ports from the boat subnet only, for example `sudo ufw allow from 192.168.0.0/16 to any port 8080 proto tcp` and the same for 8443 and 8789.

## 3. Local HTTPS, so Chrome will install the app

Android Chrome installs a PWA and runs its service worker only in a secure context: HTTPS, or localhost. A phone's localhost is not the boat computer, so the phone needs HTTPS. HTTP on port 8080 keeps working for a browser tab.

Certificates are made on the boat computer. Nothing is sent to a cloud and there is no account. Git for Windows includes OpenSSL. If `openssl` is not on `PATH`, set `OPENSSL` to `C:\Program Files\Git\usr\bin\openssl.exe`.

```powershell
npm run tls:create
```

This writes `data/tls/ca.crt` (the CA you install on the phone) and `data/tls/server.crt` (the certificate for this PC's hostname, `localhost`, `127.0.0.1`, and the current LAN addresses). Restart `npm run local`. The log then also prints `https://<lan-ip>:8443`.

Run `npm run tls:create` again when the PC's LAN address changes, then restart. The CA changes too, so the phone needs the new CA.

## 4. Install the CA on the S24+

Chrome on Android trusts a CA you install as a user credential for pages you open in Chrome. Other apps do not use that store. The ntfy app has its own certificate list and can simply use HTTP, so the CA is for the Sailboat OS page.

1. On the phone, join the same Wi-Fi as the PC. Mobile data can stay on; the address you open is still the LAN address.
2. In Chrome, open `http://<pc-ip>:8080/sailboat-ca.crt` (HTTP, not HTTPS). Download the file.
3. Settings → Security and privacy → More security settings → Encryption and credentials → Install a certificate → CA certificate.
4. Confirm the warning. Pick the downloaded `sailboat-ca.crt` from Downloads. Enter the phone PIN if asked.
5. In Chrome, open `https://<pc-ip>:8443`. The lock should be clean. If Chrome warns, the address is not on the certificate: run `npm run tls:create` on the PC again and repeat from step 2.
6. Chrome menu → Install app (or Add to Home screen). Open Sailboat OS from the home screen icon.
7. Tap **Enable sound** once. Chrome will not play alarm audio until that tap. Vibration uses the same tap.

A certificate warning you click through is not a secure context. The service worker and the install button stay unavailable until the CA is trusted.

### Voyage weather on the phone

Windows playback only. The phone uses forecasts saved on the PC, once you have paired it:

1. On the PC, open Voyage planner → **Phone access**. Tick downloads only if the phone may spend the shared allowance. Press **Create pairing code**.
2. On the phone, open the Voyage planner at the address shown and enter the code.

Remove a phone under **Phone access** on the PC. Prefer the HTTPS address: on plain HTTP another device on the Wi-Fi may be able to intercept the phone's key.

## 5. ntfy on the boat computer

The alarm engine already queues notifications when the notifier is down, and it keeps doing that. Two things changed:

- Queued notifications older than 2 minutes are dropped.
- Repeated copies of the same alarm collapse to the newest one.

A phone that reconnects does not receive a pile of old alarms. It also misses alarms that came and went while it was away. That is deliberate. `QUEUE_MAX_AGE_MS` changes the window (default `120000`).

Tests and CI use the stub (`NTFY_MODE=stub`, or `auto` when no binary has been downloaded). The stub is not an Android subscription. For the phone, fetch the pinned ntfy server and let the supervisor start it:

```powershell
npm run ntfy:fetch
npm run local
```

`npm run ntfy:fetch` downloads ntfy v2.38.4 from the GitHub release and checks the SHA-256 against the checksums published with that release:

| System | File | SHA-256 |
| --- | --- | --- |
| Windows x64 | `ntfy_2.38.4_windows_amd64.zip` | `49ff1a154945c7440d8502bc75a1db18ca08151a5a94dd2909a7c69e5508d201` |
| Linux arm64 (64-bit Pi) | `ntfy_2.38.4_linux_arm64.tar.gz` | `1e381f852f231a08e6f989dc9a6c6450017bbc092bf53da4b915a4ee68a354a7` |
| Linux armv7 | `ntfy_2.38.4_linux_armv7.tar.gz` | `e60047373dab1332971398b9419441fb83e556c50273a060950d0ac9713e41d7` |
| Linux x64 | `ntfy_2.38.4_linux_amd64.tar.gz` | `067d17fda524519d44ed7b416739ee0e91ee6e6f35f1f403d66d0f9b42947ebe` |

The binary is stored in `tools/ntfy/` and is not committed. The server listens on port 8789 with no account and no cloud. The alarm engine publishes to `http://127.0.0.1:8789/sailboat-hr38`. Anyone on the boat LAN can read or publish that topic. Do not expose port 8789 to the internet.

`NTFY_MODE=stub` forces the stub even after a fetch. `NTFY_MODE=bin` refuses to start unless the binary is present.

## 6. ntfy app on the S24+

Install the ntfy app from F-Droid or Google Play. No account.

1. Add a server: `http://<pc-ip>:8789` (HTTP is enough; the app allows it).
2. Subscribe to the topic `sailboat-hr38`. Use the default settings. Leave "Use another server" off for this subscription so it stays on the PC.
3. Settings → Apps → ntfy → Battery → Unrestricted. Samsung will otherwise stop the app later.
4. Leave the subscription service on. It shows a permanent notification. That notification is the connection.

### What the Android app actually does

Checked against the ntfy phone docs and the Android delivery notes (ntfy server v2.38.4, Android app docs current with that tree):

- Firebase is used only for topics on `ntfy.sh`, and only in the Google Play build. A self-hosted server never uses Firebase. The F-Droid build has no Firebase at all.
- For this PC, the app keeps its own connection: a JSON HTTP stream (`GET /sailboat-hr38/json`) by default, or a WebSocket (`/sailboat-hr38/ws`) if the app's connection protocol is set to WebSocket. Delivery does not need the internet.
- Instant delivery while the screen is off is that foreground service. The docs describe it as still working in Doze. Without the service, Android may hold messages for minutes or hours.
- After a reboot, or after you force-stop ntfy, Android will not let the service start until you open the ntfy app once.
- If the phone is not on the boat Wi-Fi, nothing arrives. There is no cloud copy.
- The PC queue will not backfill alarms older than 2 minutes when the phone returns.

The in-app beep is separate. It only plays while the Sailboat OS page is open in the foreground, after Enable sound. It does not replace the ntfy notification.

## Dropout

What the phone does when something stops is written up, with timings, in [dropout-tests.md](dropout-tests.md).
