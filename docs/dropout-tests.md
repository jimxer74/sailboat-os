# Dropout tests

These are the four failures that matter on the boat, and what the phone should do. Times assume the defaults: the app calls the feed stale at 5 seconds, the alarm engine raises **Boat data lost** at 30 seconds (`alarms.dataLost.afterS` in the boat file), and the notifier queue keeps an alarm for 2 minutes.

The alarm engine runs on the boat computer. Closing the phone does not stop it.

## Automated

The following checks run in `npm test`.

- `apps/web/test/signalk.test.ts` covers the startup race between the HTTP snapshot and the live stream. The snapshot can fill a missing path only if its timestamp parses and falls within the freshness window. It retains the observation time. An existing stream reading always wins, even if the HTTP request finishes later.

- `services/alarm-engine/test/signalk.test.ts` holds a local HTTP snapshot open while a WebSocket supplies a reading. The late response fills another path without replacing the live value or advancing the stream clock.
- `services/alarm-engine/test/runner.test.ts` verifies that a wind-only stream raises Boat data lost once after the configured interval and that fresh boat data clears it.
- `scripts/dropout.test.mjs` starts two real child processes, kills one, and asserts the supervisor starts that one again within a few seconds while the other keeps its PID. Backoff for the first crash is 1 second.
- `services/alarm-engine/test/engine.test.ts` ("boat data lost fires after navigation and electrical go quiet, then clears") raises **Boat data lost** when navigation and electrical values go quiet, and clears it when a fresh one arrives. Wind alone does not count as boat data.
- `services/alarm-engine/test/notifiers.test.ts` asserts that a reconnect sends only fresh, collapsed alarms.

Run the focused checks with these commands.

```powershell
node --import tsx --test --test-name-pattern="snapshot" apps/web/test/signalk.test.ts
node --import tsx --test scripts/dropout.test.mjs
node --import tsx --test services/alarm-engine/test/signalk.test.ts services/alarm-engine/test/engine.test.ts services/alarm-engine/test/runner.test.ts
node --import tsx --test services/alarm-engine/test/notifiers.test.ts
```

## 1. Stop the PC stack

On the PC: `npm run service:stop`, or Ctrl+C in the `npm run local` window.

| When | Phone |
| --- | --- |
| Immediately | The open Sailboat OS page still shows the last numbers. |
| About 1–2 s | The banner says **Lost connection to boat server**. The header no longer says the link is live. Numbers stay, greyed, with their age, instead of `--`. |
| While the page is open | No new beep after the link is already lost. Enable sound does not invent alarms. |
| ntfy app | No new notification. The subscription service may show that its connection to the PC dropped. Delivery retries on the phone (5 s, then longer, up to 2 minutes between tries). |
| Screen off | Same: nothing new can arrive, because the PC is not publishing. |

Start the stack again. The page reconnects on its own within a few seconds of the server answering. A **Boat data lost** alarm may already be active on the PC if the outage lasted 30 seconds; the phone shows it when the page is back, and ntfy delivers it if it is still inside the 2 minute queue. Older copies are not replayed.

## 2. Wi-Fi off on the phone

The PC stack keeps running. Turn Wi-Fi off on the S24+. Leave mobile data as it is; it cannot reach the boat LAN.

| When | Phone |
| --- | --- |
| A few seconds | The open page shows **Lost connection to boat server**. Last values stay, greyed, with age. |
| ntfy | The JSON stream or WebSocket drops. No notification until Wi-Fi returns. |
| On the PC | Alarms still run. The queue holds each alarm's newest copy for 2 minutes. |
| Wi-Fi back | The page reconnects. ntfy delivers alarms that are still in the 2 minute queue, one per alarm, not the whole history. Anything older is gone. |

## 3. Wi-Fi router off

Both the phone and the PC lose the LAN. This is the same as section 2 for the phone, and the PC cannot publish either.

| When | Phone |
| --- | --- |
| A few seconds | **Lost connection to boat server** if the page was open. |
| ntfy | Nothing until the router is back and the phone has an address again. |
| Router back | Allow 10–30 seconds for DHCP. Then the page and the ntfy app reconnect by themselves. The phone does not need a new subscription. If the PC's address changed, the ntfy server URL and the bookmark are stale until you edit them, and `npm run tls:create` must be run again so the certificate lists the new address. |

The alarm engine on the PC still sees the boat instruments if those are local to the PC (a serial HAT, not the Wi-Fi). A router outage does not by itself raise **Boat data lost**. It only cuts the phone.

## 4. Screen off, and Doze

The phone stays on the boat Wi-Fi. Press the side button so the screen locks. Leave it for several minutes so Doze can start.

| What | Expected |
| --- | --- |
| Sailboat OS page | Chrome does not keep the page awake. There is no beep and no vibration while the screen is off. The page is not the alarm path. |
| ntfy, subscription service left on | A new alarm should show as a notification within a couple of seconds, screen off. ntfy documents this as a foreground service that keeps a JSON stream (or a WebSocket) open through Doze. You will see the permanent "subscription service" notification. That is the connection. |
| ntfy, service turned off, or the app force-stopped | Do not expect a timely notification. Android may deliver nothing until you open ntfy, and the delay can be minutes or hours. Open the app once after a reboot or a force-stop so the service is allowed to start. |
| Samsung battery saver | If ntfy is not set to Unrestricted, Samsung can kill the service even when instant delivery is on. The honest expectation then is the same as the service being off. |

Confirm a live alarm by raising one the engine already knows (for the fake boat, the loop already trips alarms; on the real boat, a threshold you can cross safely, such as the apparent-wind range). The phone should buzz from ntfy with the screen off. Then wake the phone, open Sailboat OS, tap Enable sound, and the next new alarm should beep.
