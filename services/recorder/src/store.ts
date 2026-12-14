import { DatabaseSync, type StatementSync } from "node:sqlite";
import { existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { GLOBAL_GAP_KEY, qualityCode, qualityName, type GapOp, type Quality, type SampleRow } from "./sampler.js";

export const SCHEMA_VERSION = 1;
export const FORMAT = "sailboat-os-recorder";

/**
 * The open format. Plain SQLite, readable with any SQLite tool. Use the samples_v view for
 * absolute times and quality names. Values are stored as Signal K delivers them (SI units).
 */
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS paths (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE)",
  "CREATE TABLE IF NOT EXISTS sources (id INTEGER PRIMARY KEY, source TEXT NOT NULL UNIQUE)",
  "CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY, started_ms INTEGER NOT NULL, heartbeat_ms INTEGER NOT NULL, ended_ms INTEGER, clean INTEGER NOT NULL DEFAULT 0, boat_id TEXT, simulated INTEGER NOT NULL DEFAULT 0, config_hash TEXT)",
  // One row per stored sample. obs_off and rx_off are t_ms minus the observation and receive times,
  // kept as small offsets to save space. quality: 0 valid, 1 estimated, 2 stale, 3 missing, 4 invalid.
  "CREATE TABLE IF NOT EXISTS samples (path_id INTEGER NOT NULL, t_ms INTEGER NOT NULL, quality INTEGER NOT NULL, num REAL, txt TEXT, obs_off INTEGER, rx_off INTEGER, source_id INTEGER, session_id INTEGER NOT NULL, PRIMARY KEY (path_id, t_ms)) WITHOUT ROWID",
  // A gap is time with no usable data. path_id NULL means every path (recorder offline, Signal K disconnected).
  "CREATE TABLE IF NOT EXISTS gaps (id INTEGER PRIMARY KEY, path_id INTEGER, start_ms INTEGER NOT NULL, end_ms INTEGER, reason TEXT NOT NULL, session_id INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS gaps_by_start ON gaps (start_ms)",
  "CREATE VIEW IF NOT EXISTS samples_v AS SELECT p.path AS path, s.t_ms AS t_ms, CASE s.quality WHEN 0 THEN 'valid' WHEN 1 THEN 'estimated' WHEN 2 THEN 'stale' WHEN 3 THEN 'missing' ELSE 'invalid' END AS quality, s.num AS num, s.txt AS txt, s.t_ms - s.obs_off AS observed_ms, s.t_ms - s.rx_off AS received_ms, src.source AS source, s.session_id AS session_id FROM samples s JOIN paths p ON p.id = s.path_id LEFT JOIN sources src ON src.id = s.source_id",
];

export type Durability = "normal" | "full";

export type RecoveryReport = {
  integrity: "ok" | "new" | "replaced-corrupt";
  /** Where a corrupt file was moved, never deleted. */
  corruptCopy: string | null;
  uncleanSessions: number;
  closedGaps: number;
  offlineGap: { start: number; end: number } | null;
};

export type StoredSample = {
  path: string;
  t: number;
  quality: Quality;
  value: unknown;
  observedAt: number | null;
  receivedAt: number | null;
  source: string | null;
  session: number;
};

export type StoredGap = { id: number; path: string | null; start: number; end: number | null; reason: string; session: number };
export type StoredSession = { id: number; startedMs: number; heartbeatMs: number; endedMs: number | null; clean: boolean; boatId: string | null; simulated: boolean; configHash: string | null };

export type PruneResult = { deletedSamples: number; deletedGaps: number; bytesBefore: number; bytesAfter: number };

function encodeValue(value: unknown): { num: number | null; txt: string | null } {
  if (value == null) return { num: null, txt: null };
  if (typeof value === "number") return Number.isFinite(value) ? { num: value, txt: null } : { num: null, txt: String(value) };
  try {
    return { num: null, txt: JSON.stringify(value) ?? String(value) };
  } catch {
    return { num: null, txt: String(value) };
  }
}

export function decodeValue(num: unknown, txt: unknown): unknown {
  if (typeof num === "number") return num;
  if (typeof txt !== "string") return null;
  try {
    return JSON.parse(txt);
  } catch {
    return txt;
  }
}

const n = (value: unknown): number | null => (value == null ? null : Number(value));

export function diskBytes(file: string): number {
  let total = 0;
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      total += statSync(file + suffix).size;
    } catch {
      // absent
    }
  }
  return total;
}

/**
 * The only writer. One process, one connection. WAL mode keeps the database consistent through a
 * kill or a power cut: a commit is either all there or not there at all.
 */
export class RecorderStore {
  readonly db: DatabaseSync;
  private readonly pathIds = new Map<string, number>();
  private readonly sourceIds = new Map<string, number>();
  private openGaps = new Map<string, number>();
  private session: number | null = null;
  private stmts: Record<string, StatementSync> = {};

  private constructor(readonly file: string, db: DatabaseSync, readonly readOnly: boolean) {
    this.db = db;
  }

  /** Open read-only, for exports and the CLI while the service writes. */
  static openReadOnly(file: string): RecorderStore {
    if (!existsSync(file)) throw new Error("No recorder database at " + file);
    const db = new DatabaseSync(file, { readOnly: true });
    const store = new RecorderStore(file, db, true);
    store.checkVersion();
    return store;
  }

  /** Open for writing and run the recovery check. */
  static open(file: string, options: { durability?: Durability; now?: number } = {}): { store: RecorderStore; recovery: RecoveryReport } {
    mkdirSync(dirname(file), { recursive: true });
    const now = options.now ?? Date.now();
    const existed = existsSync(file);
    let corruptCopy: string | null = null;
    let db: DatabaseSync | null = null;
    if (existed) {
      try {
        db = new DatabaseSync(file);
        const rows = db.prepare("PRAGMA quick_check").all() as Array<Record<string, unknown>>;
        const ok = rows.length === 1 && Object.values(rows[0])[0] === "ok";
        if (!ok) throw new Error("quick_check failed");
      } catch {
        try {
          db?.close();
        } catch {
          // already unusable
        }
        db = null;
        corruptCopy = file + ".corrupt-" + now;
        for (const suffix of ["", "-wal", "-shm"]) {
          if (existsSync(file + suffix)) renameSync(file + suffix, corruptCopy + suffix);
        }
      }
    }
    db ??= new DatabaseSync(file);
    const store = new RecorderStore(file, db, false);
    store.init(options.durability ?? "normal", now);
    const recovery = store.recover(now);
    return {
      store,
      recovery: { ...recovery, integrity: corruptCopy ? "replaced-corrupt" : existed ? "ok" : "new", corruptCopy },
    };
  }

  private init(durability: Durability, now: number): void {
    // auto_vacuum only takes effect before the first table exists.
    this.db.exec("PRAGMA auto_vacuum = INCREMENTAL");
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA synchronous = " + (durability === "full" ? "FULL" : "NORMAL"));
    this.db.exec("PRAGMA busy_timeout = 2000");
    this.checkVersion();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const sql of SCHEMA) this.db.exec(sql);
      this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', ?), ('format', ?), ('created_ms', ?)")
        .run(String(SCHEMA_VERSION), FORMAT, String(now));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    for (const row of this.db.prepare("SELECT id, path FROM paths").all()) this.pathIds.set(String(row.path), Number(row.id));
    for (const row of this.db.prepare("SELECT id, source FROM sources").all()) this.sourceIds.set(String(row.source), Number(row.id));
    this.stmts = {
      insertSample: this.db.prepare("INSERT OR REPLACE INTO samples (path_id, t_ms, quality, num, txt, obs_off, rx_off, source_id, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
      insertGap: this.db.prepare("INSERT INTO gaps (path_id, start_ms, end_ms, reason, session_id) VALUES (?, ?, ?, ?, ?)"),
      closeGap: this.db.prepare("UPDATE gaps SET end_ms = ? WHERE id = ? AND end_ms IS NULL"),
      heartbeat: this.db.prepare("UPDATE sessions SET heartbeat_ms = ? WHERE id = ?"),
      insertPath: this.db.prepare("INSERT INTO paths (path) VALUES (?)"),
      insertSource: this.db.prepare("INSERT INTO sources (source) VALUES (?)"),
    };
  }

  private checkVersion(): void {
    try {
      const row = this.db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
      if (row && Number(row.value) > SCHEMA_VERSION) {
        throw new Error("Recorder database schema " + row.value + " is newer than this build supports (" + SCHEMA_VERSION + ")");
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Recorder database schema")) throw error;
      // No meta table yet.
    }
  }

  /** Close what a crash left open. Gaps end at the last committed heartbeat; the downtime becomes its own gap. */
  private recover(now: number): Omit<RecoveryReport, "integrity" | "corruptCopy"> {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const closed = this.db.prepare("UPDATE gaps SET end_ms = COALESCE((SELECT heartbeat_ms FROM sessions WHERE sessions.id = gaps.session_id), start_ms) WHERE end_ms IS NULL").run();
      const unclean = this.db.prepare("UPDATE sessions SET ended_ms = heartbeat_ms WHERE ended_ms IS NULL").run();
      const last = this.db.prepare("SELECT id, heartbeat_ms, ended_ms FROM sessions ORDER BY id DESC LIMIT 1").get();
      let offlineGap: { start: number; end: number } | null = null;
      if (last) {
        const start = Number(last.ended_ms ?? last.heartbeat_ms);
        if (now > start) {
          this.stmts.insertGap.run(null, start, now, "recorder-offline", Number(last.id));
          offlineGap = { start, end: now };
        }
      }
      this.db.exec("COMMIT");
      return { uncleanSessions: Number(unclean.changes), closedGaps: Number(closed.changes), offlineGap };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  startSession(input: { now: number; boatId: string; simulated: boolean; configHash: string }): number {
    const result = this.db.prepare("INSERT INTO sessions (started_ms, heartbeat_ms, boat_id, simulated, config_hash) VALUES (?, ?, ?, ?, ?)")
      .run(input.now, input.now, input.boatId, input.simulated ? 1 : 0, input.configHash);
    this.session = Number(result.lastInsertRowid);
    this.openGaps.clear();
    return this.session;
  }

  get sessionId(): number | null {
    return this.session;
  }

  private pathId(path: string): number {
    let id = this.pathIds.get(path);
    if (id == null) {
      id = Number(this.stmts.insertPath.run(path).lastInsertRowid);
      this.pathIds.set(path, id);
    }
    return id;
  }

  private sourceId(source: string | null): number | null {
    if (source == null) return null;
    let id = this.sourceIds.get(source);
    if (id == null) {
      id = Number(this.stmts.insertSource.run(source).lastInsertRowid);
      this.sourceIds.set(source, id);
    }
    return id;
  }

  /** One transaction: the rows, the gap changes and the heartbeat commit together or not at all. */
  write(rows: readonly SampleRow[], gaps: readonly GapOp[], heartbeat: number): void {
    if (this.session == null) throw new Error("No recording session");
    const session = this.session;
    const pending = new Map(this.openGaps);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const row of rows) {
        const { num, txt } = encodeValue(row.value);
        this.stmts.insertSample.run(
          this.pathId(row.path), row.t, qualityCode(row.quality), num, txt,
          row.observedAt == null ? null : row.t - row.observedAt,
          row.receivedAt == null ? null : row.t - row.receivedAt,
          this.sourceId(row.source), session,
        );
      }
      for (const gap of gaps) {
        if (gap.op === "open") {
          const id = Number(this.stmts.insertGap.run(gap.path == null ? null : this.pathId(gap.path), gap.start, null, gap.reason, session).lastInsertRowid);
          pending.set(gap.key, id);
        } else {
          const id = pending.get(gap.key);
          if (id != null) this.stmts.closeGap.run(gap.end, id);
          pending.delete(gap.key);
        }
      }
      this.stmts.heartbeat.run(heartbeat, session);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    this.openGaps = pending;
  }

  endSession(now: number, clean: boolean): void {
    if (this.session == null) return;
    this.db.prepare("UPDATE sessions SET heartbeat_ms = ?, ended_ms = ?, clean = ? WHERE id = ?").run(now, now, clean ? 1 : 0, this.session);
    this.db.prepare("UPDATE gaps SET end_ms = ? WHERE session_id = ? AND end_ms IS NULL").run(now, this.session);
    this.session = null;
    this.openGaps.clear();
  }

  /** Bytes used by the main database file, free pages excluded. */
  usedBytes(): number {
    const pageSize = Number(this.db.prepare("PRAGMA page_size").get()?.page_size ?? 4096);
    const pages = Number(this.db.prepare("PRAGMA page_count").get()?.page_count ?? 0);
    const free = Number(this.db.prepare("PRAGMA freelist_count").get()?.freelist_count ?? 0);
    return (pages - free) * pageSize;
  }

  /** Delete by age, then the oldest hour at a time until the database fits the size cap. */
  prune(now: number, limits: { maxAgeMs: number; maxBytes: number }): PruneResult {
    const bytesBefore = this.usedBytes();
    let deletedSamples = 0;
    let deletedGaps = 0;
    const deleteBefore = (cutoff: number) => {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        for (const id of this.pathIds.values()) {
          deletedSamples += Number(this.db.prepare("DELETE FROM samples WHERE path_id = ? AND t_ms < ?").run(id, cutoff).changes);
        }
        deletedGaps += Number(this.db.prepare("DELETE FROM gaps WHERE end_ms IS NOT NULL AND end_ms < ?").run(cutoff).changes);
        this.db.prepare("DELETE FROM sessions WHERE ended_ms IS NOT NULL AND ended_ms < ? AND id NOT IN (SELECT DISTINCT session_id FROM samples) AND id NOT IN (SELECT DISTINCT session_id FROM gaps)").run(cutoff);
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    };
    deleteBefore(now - limits.maxAgeMs);
    this.db.exec("PRAGMA incremental_vacuum");
    for (let guard = 0; guard < 10_000 && this.usedBytes() > limits.maxBytes; guard++) {
      const oldest = this.oldestSampleMs();
      if (oldest == null || oldest >= now) break;
      const before = this.usedBytes();
      deleteBefore(oldest + 3_600_000);
      this.db.exec("PRAGMA incremental_vacuum");
      if (this.usedBytes() >= before && this.oldestSampleMs() === oldest) break;
    }
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return { deletedSamples, deletedGaps, bytesBefore, bytesAfter: this.usedBytes() };
  }

  oldestSampleMs(): number | null {
    let oldest: number | null = null;
    for (const id of this.allPathIds()) {
      const row = this.db.prepare("SELECT t_ms FROM samples WHERE path_id = ? ORDER BY t_ms LIMIT 1").get(id);
      if (row && (oldest == null || Number(row.t_ms) < oldest)) oldest = Number(row.t_ms);
    }
    return oldest;
  }

  private allPathIds(): number[] {
    if (this.readOnly) return this.db.prepare("SELECT id FROM paths").all().map((row) => Number(row.id));
    return [...this.pathIds.values()];
  }

  knownPaths(): string[] {
    return this.db.prepare("SELECT path FROM paths ORDER BY path").all().map((row) => String(row.path));
  }

  private toSample(row: Record<string, unknown>): StoredSample {
    const t = Number(row.t_ms);
    return {
      path: String(row.path),
      t,
      quality: qualityName(Number(row.quality)),
      value: decodeValue(row.num, row.txt),
      observedAt: row.obs_off == null ? null : t - Number(row.obs_off),
      receivedAt: row.rx_off == null ? null : t - Number(row.rx_off),
      source: row.source == null ? null : String(row.source),
      session: Number(row.session_id),
    };
  }

  private static readonly SELECT = "SELECT p.path AS path, s.t_ms, s.quality, s.num, s.txt, s.obs_off, s.rx_off, src.source AS source, s.session_id FROM samples s JOIN paths p ON p.id = s.path_id LEFT JOIN sources src ON src.id = s.source_id";

  /** Rows for one path in [from, to), oldest first, at most limit of them. */
  samples(path: string, from: number, to: number, limit = Number.MAX_SAFE_INTEGER): { rows: StoredSample[]; truncated: boolean; before: StoredSample | null } {
    const id = this.db.prepare("SELECT id FROM paths WHERE path = ?").get(path);
    if (!id) return { rows: [], truncated: false, before: null };
    const rows: StoredSample[] = [];
    let truncated = false;
    const query = this.db.prepare(RecorderStore.SELECT + " WHERE s.path_id = ? AND s.t_ms >= ? AND s.t_ms < ? ORDER BY s.t_ms");
    for (const row of query.iterate(Number(id.id), from, to)) {
      if (rows.length >= limit) {
        truncated = true;
        break;
      }
      rows.push(this.toSample(row as Record<string, unknown>));
    }
    const prior = this.db.prepare(RecorderStore.SELECT + " WHERE s.path_id = ? AND s.t_ms < ? ORDER BY s.t_ms DESC LIMIT 1").get(Number(id.id), from);
    return { rows, truncated, before: prior ? this.toSample(prior as Record<string, unknown>) : null };
  }

  /** Every sample in the range for the selected paths, ordered by time then path. */
  *iterateSamples(from: number, to: number, include: (path: string) => boolean): Generator<StoredSample> {
    const ids = this.db.prepare("SELECT id, path FROM paths ORDER BY path").all().filter((row) => include(String(row.path)));
    if (ids.length === 0) return;
    const marks = ids.map(() => "?").join(", ");
    const query = this.db.prepare(RecorderStore.SELECT + " WHERE s.path_id IN (" + marks + ") AND s.t_ms >= ? AND s.t_ms < ? ORDER BY s.t_ms, p.path");
    for (const row of query.iterate(...ids.map((row) => Number(row.id)), from, to)) yield this.toSample(row as Record<string, unknown>);
  }

  /** Gaps that overlap [from, to). A path filter keeps global gaps too. */
  gaps(from: number, to: number, include: (path: string) => boolean = () => true): StoredGap[] {
    const rows = this.db.prepare("SELECT g.id, p.path AS path, g.start_ms, g.end_ms, g.reason, g.session_id FROM gaps g LEFT JOIN paths p ON p.id = g.path_id WHERE g.start_ms < ? AND (g.end_ms IS NULL OR g.end_ms > ?) ORDER BY g.start_ms, g.id").all(to, from);
    return rows
      .map((row) => ({ id: Number(row.id), path: row.path == null ? null : String(row.path), start: Number(row.start_ms), end: n(row.end_ms), reason: String(row.reason), session: Number(row.session_id) }))
      .filter((gap) => gap.path == null || include(gap.path));
  }

  sessions(from = -Infinity, to = Infinity): StoredSession[] {
    return this.db.prepare("SELECT * FROM sessions ORDER BY id").all()
      .map((row) => ({
        id: Number(row.id), startedMs: Number(row.started_ms), heartbeatMs: Number(row.heartbeat_ms), endedMs: n(row.ended_ms),
        clean: Number(row.clean) === 1, boatId: row.boat_id == null ? null : String(row.boat_id), simulated: Number(row.simulated) === 1,
        configHash: row.config_hash == null ? null : String(row.config_hash),
      }))
      .filter((s) => s.startedMs < to && (s.endedMs ?? s.heartbeatMs) >= from);
  }

  lastSampleMs(): number | null {
    let last: number | null = null;
    for (const id of this.allPathIds()) {
      const row = this.db.prepare("SELECT t_ms FROM samples WHERE path_id = ? ORDER BY t_ms DESC LIMIT 1").get(id);
      if (row && (last == null || Number(row.t_ms) > last)) last = Number(row.t_ms);
    }
    return last;
  }

  /** Insert exported records into an empty or existing database. Used to load fixtures. */
  importRecords(records: Iterable<ImportRecord>): { samples: number; gaps: number; sessions: number } {
    const counts = { samples: 0, gaps: 0, sessions: 0 };
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const record of records) {
        if (record.type === "session") {
          this.db.prepare("INSERT OR REPLACE INTO sessions (id, started_ms, heartbeat_ms, ended_ms, clean, boat_id, simulated, config_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(record.id, record.startedMs, record.heartbeatMs, record.endedMs, record.clean ? 1 : 0, record.boatId, record.simulated ? 1 : 0, record.configHash);
          counts.sessions++;
        } else if (record.type === "sample") {
          const { num, txt } = encodeValue(record.value);
          this.stmts.insertSample.run(
            this.pathId(record.path), record.t, qualityCode(record.quality), num, txt,
            record.observedAt == null ? null : record.t - record.observedAt,
            record.receivedAt == null ? null : record.t - record.receivedAt,
            this.sourceId(record.source), record.session,
          );
          counts.samples++;
        } else if (record.type === "gap") {
          this.db.prepare("INSERT INTO gaps (path_id, start_ms, end_ms, reason, session_id) VALUES (?, ?, ?, ?, ?)")
            .run(record.path == null ? null : this.pathId(record.path), record.start, record.end, record.reason, record.session);
          counts.gaps++;
        }
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return counts;
  }

  close(): void {
    this.db.close();
  }
}

export type ImportRecord =
  | ({ type: "session" } & StoredSession)
  | ({ type: "sample" } & StoredSample)
  | ({ type: "gap" } & Omit<StoredGap, "id">)
  | { type: "meta" };

export { GLOBAL_GAP_KEY };
