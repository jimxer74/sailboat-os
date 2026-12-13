import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { BoatConfig } from "@sailboat/boat-config";
import { evaluate, type Reading } from "./engine.js";
import type { SignalKSnapshot } from "./signalk.js";

export type Frame = {
  version: 1;
  session: string;
  boatId: string;
  profileHash: string;
  simulated: boolean;
  at: number;
  connected: boolean;
  firstStreamAt: number | null;
  streamReceivedAt: number | null;
  readings: Record<string, Reading>;
};

export function profileHash(config: BoatConfig): string {
  return createHash("sha256").update(JSON.stringify(config)).digest("hex");
}

export function sampler(config: BoatConfig, session: string, simulated: boolean) {
  const paths = new Set(Object.values(config.signalk.paths));
  const hash = profileHash(config);
  let firstStreamAt: number | null = null;
  return (snapshot: SignalKSnapshot, at: number): Frame => {
    firstStreamAt ??= snapshot.streamReceivedAt;
    const readings: Record<string, Reading> = Object.create(null);
    for (const path of paths) {
      const reading = snapshot.readings[path];
      if (reading) readings[path] = reading;
    }
    return {
      version: 1, session, boatId: config.boat.id, profileHash: hash, simulated, at,
      connected: snapshot.connected, firstStreamAt, streamReceivedAt: snapshot.streamReceivedAt, readings,
    };
  };
}

/** One writer in a separate process. Never open this database in the alarm loop. */
export class History {
  private readonly db: DatabaseSync;
  constructor(file: string, private readonly limit = 86_400, readOnly = false) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid sample limit");
    this.db = new DatabaseSync(file, { readOnly });
    if (!readOnly) {
      this.db.exec(`CREATE TABLE IF NOT EXISTS frames (
        id INTEGER PRIMARY KEY, session TEXT NOT NULL, payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS by_session ON frames(session, id);`);
    }
  }

  append(frame: Frame): void {
    const payload = JSON.stringify(frame);
    if (Buffer.byteLength(payload) > 32_768) throw new Error("Sample exceeds 32 KiB");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.db.prepare("INSERT INTO frames(session, payload) VALUES (?, ?)").run(frame.session, payload);
      this.db.prepare("DELETE FROM frames WHERE id <= ?").run(Number(result.lastInsertRowid) - this.limit);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  latest(): string {
    const row = this.db.prepare("SELECT session FROM frames ORDER BY id DESC LIMIT 1").get();
    if (!row) throw new Error("No recordings available");
    return String(row.session);
  }

  sessions() {
    return this.db.prepare(`SELECT session, count(*) AS samples,
      min(json_extract(payload, '$.at')) AS startMs,
      max(json_extract(payload, '$.at')) AS endMs,
      sum(json_extract(payload, '$.connected') = 0) AS disconnected
      FROM frames GROUP BY session ORDER BY max(id) DESC`).all();
  }

  *frames(session: string): Generator<Frame> {
    const query = this.db.prepare("SELECT payload FROM frames WHERE session = ? ORDER BY id");
    let found = false;
    for (const row of query.iterate(session)) {
      const frame = JSON.parse(String(row.payload)) as Frame;
      if (frame.version !== 1 || frame.session !== session) throw new Error("Invalid recording version or session");
      found = true;
      yield frame;
    }
    if (!found) throw new Error("Session missing or expired");
  }

  close(): void {
    this.db.close();
  }
}

/** Re-evaluate the sampled inputs at recorded time without opening any live connections. */
export async function* replay(config: BoatConfig, frames: Iterable<Frame> | AsyncIterable<Frame>) {
  const hash = profileHash(config);
  let previous: number | undefined;
  let session: string | undefined;
  for await (const frame of frames) {
    if (frame.version !== 1 || typeof frame.session !== "string" || !Number.isSafeInteger(frame.at)
        || typeof frame.connected !== "boolean" || typeof frame.simulated !== "boolean" || !frame.readings) {
      throw new Error("Invalid recording frame");
    }
    session ??= frame.session;
    if (session !== frame.session) throw new Error("Mixed recording sessions");
    if (frame.profileHash !== hash) throw new Error("Recording requires its original boat configuration");
    const elapsed = previous == null ? null : frame.at - previous;
    previous = frame.at;
    const alarms = evaluate(config, {
      now: frame.at, readings: frame.readings, anchor: null,
      streamReceivedAt: frame.streamReceivedAt, firstStreamAt: frame.firstStreamAt,
    });
    yield {
      at: frame.at, simulated: frame.simulated, connected: frame.connected,
      gapMs: elapsed !== null && elapsed > 1500 ? elapsed : null,
      clockReversed: elapsed !== null && elapsed < 0,
      alarms: alarms.map(a => ({ id: a.id, severity: a.severity })),
    };
  }
}
