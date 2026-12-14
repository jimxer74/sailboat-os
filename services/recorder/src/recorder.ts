import { statfsSync } from "node:fs";
import { dirname } from "node:path";
import type { BoatConfig } from "@sailboat/boat-config";
import { configHash, loadRecorderFile, saveRecorderFile, type RecorderConfig } from "./config.js";
import { optionsFrom, Sampler, type GapOp, type LiveReading, type SampleRow } from "./sampler.js";
import { diskBytes, RecorderStore, type PruneResult, type RecoveryReport } from "./store.js";

export type SignalKSource = {
  readonly readings: ReadonlyMap<string, LiveReading>;
  readonly connected: boolean;
  start(paths: readonly string[]): void;
  stop(): void;
};

export type RecorderOptions = {
  boat: BoatConfig;
  dbFile: string;
  configFile?: string;
  simulated: boolean;
  client: SignalKSource;
  now?: () => number;
  /** Timers are off in tests, which call tick() and flush() themselves. */
  timers?: boolean;
  /** Keep at most this many unwritten rows if the disk refuses writes. */
  maxBuffer?: number;
};

export type RecorderState = "starting" | "recording" | "disabled" | "error";

const HOUR = 3_600_000;

/**
 * Supervised as its own process. It reads Signal K and writes its own database. Nothing in the
 * alarm engine reads from it, so a crash here leaves the alarms running.
 */
export class Recorder {
  config: RecorderConfig;
  configWarning: string | null;
  state: RecorderState = "starting";
  lastError: string | null = null;
  recovery: RecoveryReport | null = null;
  lastPrune: (PruneResult & { at: number }) | null = null;
  lastFlushAt: number | null = null;
  lastWriteAt: number | null = null;
  rowsWritten = 0;
  rowsDropped = 0;
  private store: RecorderStore | null = null;
  private sampler: Sampler | null = null;
  private rows: SampleRow[] = [];
  private gaps: GapOp[] = [];
  private timersOn: NodeJS.Timeout[] = [];
  private startedAt: number | null = null;

  constructor(private readonly options: RecorderOptions) {
    const loaded = loadRecorderFile(options.configFile, options.boat);
    this.config = loaded.config;
    this.configWarning = loaded.warning;
  }

  now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  get database(): RecorderStore {
    if (!this.store) throw new Error("Recorder database is not open");
    return this.store;
  }

  /** Open the database (with its recovery check) and start recording if enabled. */
  start(): void {
    const opened = RecorderStore.open(this.options.dbFile, { durability: this.config.durability, now: this.now() });
    this.store = opened.store;
    this.recovery = opened.recovery;
    this.prune();
    if (this.config.enabled) this.begin();
    else this.state = "disabled";
  }

  private begin(): void {
    const store = this.database;
    const now = this.now();
    store.startSession({ now, boatId: this.options.boat.boat.id, simulated: this.options.simulated, configHash: configHash(this.config) });
    this.sampler = new Sampler(this.config.paths, optionsFrom(this.config));
    this.startedAt = now;
    this.options.client.start(this.config.paths.map((rule) => rule.path));
    this.state = "recording";
    if (this.options.timers !== false) {
      const tick = setInterval(() => this.tick(), 1000);
      const flush = setInterval(() => this.flush(), this.config.flushS * 1000);
      const prune = setInterval(() => this.prune(), HOUR);
      for (const timer of [tick, flush, prune]) timer.unref();
      this.timersOn = [tick, flush, prune];
    }
  }

  private end(clean: boolean): void {
    for (const timer of this.timersOn) clearInterval(timer);
    this.timersOn = [];
    if (this.sampler && this.store?.sessionId != null) {
      this.gaps.push(...this.sampler.closeAll(this.now()));
      this.flush();
      this.store.endSession(this.now(), clean);
    }
    this.sampler = null;
    this.options.client.stop();
  }

  /** Sample once. Called every second. */
  tick(): void {
    if (!this.sampler) return;
    const result = this.sampler.step(this.now(), this.options.client.readings, this.options.client.connected);
    this.rows.push(...result.rows);
    this.gaps.push(...result.gaps);
    const max = this.options.maxBuffer ?? 50_000;
    if (this.rows.length > max) {
      const drop = this.rows.length - max;
      this.rows.splice(0, drop);
      this.rowsDropped += drop;
    }
  }

  /** Commit the buffered rows, gap changes and the heartbeat in one transaction. */
  flush(): void {
    const store = this.store;
    if (!store || store.sessionId == null) return;
    const now = this.now();
    try {
      store.write(this.rows, this.gaps, now);
      if (this.rows.length) this.lastWriteAt = now;
      this.rowsWritten += this.rows.length;
      this.rows = [];
      this.gaps = [];
      this.lastFlushAt = now;
      if (this.state === "error") this.state = "recording";
      this.lastError = null;
    } catch (error) {
      // Keep the buffer and try again next time. The alarms are not affected.
      this.state = "error";
      this.lastError = error instanceof Error ? error.message : String(error);
    }
  }

  prune(): void {
    if (!this.store) return;
    try {
      const now = this.now();
      const result = this.store.prune(now, {
        maxAgeMs: this.config.retention.maxAgeDays * 24 * HOUR,
        maxBytes: this.config.retention.maxSizeMB * 1024 * 1024,
      });
      this.lastPrune = { ...result, at: now };
    } catch (error) {
      this.lastError = "Retention: " + (error instanceof Error ? error.message : String(error));
    }
  }

  /** Validate outside, then apply live. The new config is saved atomically before it is used. */
  reconfigure(next: RecorderConfig): void {
    if (this.options.configFile) saveRecorderFile(this.options.configFile, next);
    const wasRecording = this.sampler != null;
    if (wasRecording) this.end(true);
    this.config = next;
    this.configWarning = null;
    this.store?.db.exec("PRAGMA synchronous = " + (next.durability === "full" ? "FULL" : "NORMAL"));
    if (next.enabled) this.begin();
    else this.state = "disabled";
    this.prune();
  }

  close(): void {
    this.end(true);
    this.store?.close();
    this.store = null;
  }

  status() {
    const now = this.now();
    const store = this.store;
    const rules = new Map(this.config.paths.map((rule) => [rule.path, rule]));
    const states = this.sampler?.snapshot() ?? [];
    let freeBytes: number | null = null;
    try {
      const fs = statfsSync(dirname(this.options.dbFile));
      freeBytes = Number(fs.bavail) * Number(fs.bsize);
    } catch {
      freeBytes = null;
    }
    const dayAgo = now - 24 * HOUR;
    const recentGaps = store ? store.gaps(dayAgo, now + 1).slice(-20).reverse() : [];
    const elapsedS = this.startedAt != null ? Math.max(1, (now - this.startedAt) / 1000) : null;
    return {
      enabled: this.config.enabled,
      state: this.state,
      now,
      simulated: this.options.simulated,
      signalkConnected: this.sampler ? this.options.client.connected : null,
      lastError: this.lastError,
      configWarning: this.configWarning,
      database: {
        file: this.options.dbFile,
        diskBytes: diskBytes(this.options.dbFile),
        usedBytes: store ? store.usedBytes() : null,
        freeBytes,
        oldestSampleMs: store ? store.oldestSampleMs() : null,
      },
      retention: this.config.retention,
      lastPrune: this.lastPrune,
      lastFlushAt: this.lastFlushAt,
      lastWriteAt: this.lastWriteAt,
      flushS: this.config.flushS,
      durability: this.config.durability,
      session: store?.sessionId ?? null,
      sessionStartedAt: this.startedAt,
      rowsWritten: this.rowsWritten,
      rowsPending: this.rows.length,
      rowsDropped: this.rowsDropped,
      rowsPerHour: elapsedS ? Math.round((this.rowsWritten + this.rows.length) / elapsedS * 3600) : null,
      recovery: this.recovery,
      paths: [
        ...this.config.paths.map((rule) => rule.path).filter((path) => path.includes("*") && !states.some((s) => matches(path, s.path)))
          .map((path) => ({ path, rule: path, quality: null, lastSampleMs: null, ageS: null, source: null, gapSinceMs: null, note: "No matching path seen yet" })),
        ...states.map((s) => {
          const rule = rules.get(s.path) ?? this.config.paths.find((r) => r.path.includes("*") && matches(r.path, s.path));
          return {
            path: s.path, rule: rule?.path ?? s.path, quality: s.quality, lastSampleMs: s.t,
            ageS: Math.round((now - s.t) / 1000), source: s.source, gapSinceMs: s.gapSince,
            value: typeof s.value === "number" || typeof s.value === "string" || typeof s.value === "boolean" ? s.value : null,
          };
        }),
      ],
      recentGaps,
    };
  }
}

function matches(pattern: string, path: string): boolean {
  const a = pattern.split(".");
  const b = path.split(".");
  return a.length === b.length && a.every((part, i) => part === "*" || part === b[i]);
}
