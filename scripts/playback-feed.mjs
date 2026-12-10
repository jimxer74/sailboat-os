import { createServer } from "node:net";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

/**
 * Signal K's own `--data` file player reads a multiplexed log once. A second
 * pass reopens the file into the same pipe; that restart leaks listeners and,
 * on Windows, the new read fails and playback ends. This feeder is the clock:
 * it writes the same lines to a TCP port forever, with the prefix replaced by
 * the current wall-clock time, and Signal K ingests them as a multiplexed stream.
 */

export function loadPlayback(logPath) {
  return parsePlayback(readFileSync(logPath, "utf8"));
}

/** A hole in the log must not stall the fix. One second is the longest wait between stamps. */
export const MAX_GAP_MS = 1000;

export function parsePlayback(text) {
  const events = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\r$/, "").trim();
    if (!line) continue;
    const split = line.indexOf(";");
    if (split < 1) continue;
    const stamp = Number(line.slice(0, split));
    if (!Number.isFinite(stamp)) continue;
    events.push({ stamp, rest: line.slice(split + 1) });
  }
  if (events.length < 2) throw new Error("The playback log has no timed lines.");
  let step = 0;
  for (let i = 1; i < events.length; i += 1) {
    const delta = events[i].stamp - events[i - 1].stamp;
    if (delta > 0) {
      step = Math.min(delta, MAX_GAP_MS);
      break;
    }
  }
  if (step <= 0) throw new Error("The playback log does not advance in time.");
  let offset = 0;
  let previous = events[0].stamp;
  const paced = events.map((event, index) => {
    if (index > 0) {
      const delta = event.stamp - previous;
      if (delta > 0) {
        offset += Math.min(delta, MAX_GAP_MS);
        previous = event.stamp;
      }
    }
    return { offsetMs: offset, rest: event.rest };
  });
  return {
    events: paced,
    loopMs: offset + step,
    stepMs: step,
  };
}

export function lineAt(rest, wallMs) {
  return `${Math.round(wallMs)};${rest}`;
}

/** Events whose offset has come due at `nowMs`, across loop wraps. */
export function takeDue(playback, state, nowMs, speed) {
  const pace = speed > 0 ? speed : 1;
  const elapsed = (nowMs - state.origin) * pace;
  const due = [];
  const count = playback.events.length;
  while (due.length < count * 4) {
    const loop = Math.floor(state.cursor / count);
    const event = playback.events[state.cursor % count];
    if (loop * playback.loopMs + event.offsetMs > elapsed) break;
    due.push({ ...event, loop, wallMs: nowMs });
    state.cursor += 1;
  }
  return due;
}

export function normalizeSpeed(value) {
  const speed = Number(value);
  if (!Number.isFinite(speed) || speed <= 0) return 1;
  return Math.min(speed, 200);
}

export function writePlaybackSettings(configDir, port) {
  const file = path.join(configDir, "settings.json");
  let settings = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      settings = {};
    }
  }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) settings = {};
  settings.pipedProviders = [
    {
      id: "fake-boat",
      enabled: true,
      pipeElements: [
        {
          type: "providers/simple",
          options: {
            logging: false,
            type: "NMEA0183",
            subOptions: {
              type: "tcp",
              host: "127.0.0.1",
              port,
              dataType: "Multiplexed",
              noDataReceivedTimeout: 0,
            },
          },
        },
      ],
    },
  ];
  if (!settings.interfaces) settings.interfaces = {};
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return file;
}

export function startPlaybackFeed({ logPath, port = 0, speed = 1, host = "127.0.0.1" }) {
  const playback = typeof logPath === "string" ? loadPlayback(logPath) : logPath;
  const pace = normalizeSpeed(speed);
  const players = new Set();
  const server = createServer((socket) => {
    socket.setNoDelay(true);
    const stop = play(socket, playback, pace);
    players.add(stop);
    socket.on("close", () => {
      stop();
      players.delete(stop);
    });
    socket.on("error", () => stop());
  });
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      const address = server.address();
      resolve({
        port: typeof address === "object" && address ? address.port : port,
        loopMs: playback.loopMs,
        stepMs: playback.stepMs,
        close() {
          for (const stop of players) stop();
          return new Promise((done) => server.close(() => done()));
        },
      });
    });
  });
}

function play(socket, playback, speed) {
  const state = { cursor: 0, origin: Date.now() };
  let timer = null;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };

  const tick = () => {
    if (stopped || socket.destroyed) return;
    const due = takeDue(playback, state, Date.now(), speed);
    for (const event of due) {
      if (socket.destroyed) return;
      socket.write(`${lineAt(event.rest, event.wallMs)}\n`);
    }
    const count = playback.events.length;
    const loop = Math.floor(state.cursor / count);
    const next = playback.events[state.cursor % count];
    const dueAt = state.origin + (loop * playback.loopMs + next.offsetMs) / speed;
    const wait = Math.max(5, Math.min(250, dueAt - Date.now()));
    timer = setTimeout(tick, wait);
  };

  tick();
  return stop;
}
