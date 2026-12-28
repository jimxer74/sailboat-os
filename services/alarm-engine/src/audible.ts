/**
 * Local alarm sound, played by the alarm engine itself. No browser, internet, voice or AI is involved.
 *
 * It only reads the runner's alarms. It never acknowledges, clears or changes one, and a sound failure
 * never reaches the alarm rules. What it cannot prove it reports: silence is not a sign of safety.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { REARMS_AFTER_EASING, severityRank, type AlarmId, type Severity } from "./engine.js";
import type { PlayResult, ProbeResult, SoundPlayer } from "./sound-player.js";

/** Provisional. An unacknowledged alarm repeats until it is acknowledged or ends. */
export const REPEAT_MS: Record<Severity, number> = { alarm: 10_000, warning: 60_000 };
/** Try again sooner when nothing was heard. */
export const RETRY_MS = 5_000;
/** Notice a muted or unplugged output before an alarm needs it. */
export const PROBE_MS = 15_000;

export type SoundAlarm = { id: AlarmId; severity: Severity; acknowledged: boolean };
export type AlarmSoundStatus = {
  enabled: boolean;
  /** "ready" means the last check found a usable output. It does not prove anyone can hear it. */
  output: "not-checked" | "ready" | "muted" | "unavailable";
  detail: string | null;
  volumePercent: number | null;
  checkedAt: string | null;
  /** The last tone did not come out. Stays until a tone does. */
  failure: string | null;
  last: { at: string; severity: Severity; test: boolean; ok: boolean; /** False when the output level could not be read, so nothing proves the tone came out. */ confirmed: boolean } | null;
};

export function loadAlarmSoundFile(file: string, fallback: boolean): boolean {
  if (!existsSync(file)) return fallback;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { enabled?: unknown } | null;
    if (typeof parsed?.enabled === "boolean") return parsed.enabled;
  } catch { /* reported below */ }
  console.error(`[alarm-sound] ${file} could not be read. Alarm sound is ${fallback ? "on" : "off"}, the default.`);
  return fallback;
}

/** Write to a sibling file, then rename, so a power cut never leaves half a file. */
export function saveAlarmSoundFile(file: string, enabled: boolean): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify({ enabled }, null, 2)}\n`);
  renameSync(temp, file);
}

export class AudibleAlarms {
  private pending: SoundAlarm[] = [];
  /** Highest severity already sounded in each unacknowledged episode. */
  private readonly announced = new Map<AlarmId, number>();
  private fresh = false;
  private lastAttemptAt = -Infinity;
  private lastHeard = false;
  private probedAt = -Infinity;
  private busy = false;
  private stopped = false;
  private test: { severity: Severity; done: (status: AlarmSoundStatus) => void } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private state: Omit<AlarmSoundStatus, "enabled">;

  constructor(
    private readonly player: SoundPlayer | null,
    private enabled: boolean,
    /** Must never jump: a corrected computer clock would otherwise hold back a repeat. */
    private readonly now: () => number = () => performance.now(),
  ) {
    this.state = {
      output: player ? "not-checked" : "unavailable",
      detail: player ? null : "Alarm sound is not supported on this computer.",
      volumePercent: null, checkedAt: null, failure: null, last: null,
    };
  }

  start(intervalMs = 500): void {
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
    void this.tick();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.player?.stop();
  }

  status(): AlarmSoundStatus {
    return { enabled: this.enabled, ...this.state };
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    // Switched on during an alarm: sound it now.
    this.fresh = enabled && this.pending.length > 0;
    this.probedAt = -Infinity;
    if (!enabled) this.clearOutput();
    void this.tick();
  }

  /** Call with the runner's alarms on every change. Must never throw into the alarm rules. */
  sync(alarms: readonly SoundAlarm[]): void {
    this.pending = alarms.filter((alarm) => !alarm.acknowledged);
    const ids = new Set(this.pending.map((alarm) => alarm.id));
    for (const id of this.announced.keys()) if (!ids.has(id)) this.announced.delete(id);
    for (const alarm of this.pending) {
      const rank = severityRank(alarm.severity);
      const announced = this.announced.get(alarm.id) ?? 0;
      if (rank < announced && REARMS_AFTER_EASING.has(alarm.id)) this.announced.set(alarm.id, rank);
      if (rank <= announced) continue;
      this.announced.set(alarm.id, rank);
      this.fresh = true;
    }
    if (this.pending.length === 0) this.fresh = false;
    else if (this.fresh) void this.tick();
  }

  /** Plays one tone, also when alarm sound is off. Null when a test is already waiting. */
  playTest(severity: Severity): Promise<AlarmSoundStatus> | null {
    if (this.test) return null;
    return new Promise((done) => {
      this.test = { severity, done };
      void this.tick();
    });
  }

  /** Does whatever is due, one thing at a time. An alarm goes before a test or a check. */
  async tick(): Promise<void> {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      for (let next = this.next(); next && !this.stopped; next = this.next()) await next();
    } catch (error) {
      this.state.failure = `Alarm sound failed: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`[alarm-sound] ${this.state.failure}`);
    } finally {
      this.busy = false;
      // No helper process while sound is off.
      if (!this.enabled && !this.test) this.player?.stop();
    }
  }

  private next(): (() => Promise<void>) | null {
    const top = this.pending.reduce<Severity | null>(
      (worst, alarm) => (!worst || severityRank(alarm.severity) > severityRank(worst) ? alarm.severity : worst), null);
    if (this.enabled && this.player && top) {
      const wait = this.lastHeard ? REPEAT_MS[top] : RETRY_MS;
      if (this.fresh || this.now() - this.lastAttemptAt >= wait) {
        return async () => {
          this.fresh = false;
          this.lastHeard = await this.sound(top, false);
          this.lastAttemptAt = this.now();
        };
      }
    }
    const test = this.test;
    if (test) {
      return async () => {
        try {
          await this.sound(test.severity, true);
        } finally {
          this.test = null;
          test.done(this.status());
        }
      };
    }
    if (this.enabled && this.player && this.now() - this.probedAt >= PROBE_MS) {
      return async () => {
        this.probedAt = this.now();
        this.noteOutput(await this.player!.probe());
      };
    }
    return null;
  }

  private async sound(severity: Severity, test: boolean): Promise<boolean> {
    const result: PlayResult = this.player
      ? await this.player.play(severity)
      : { ok: false, detail: this.state.detail ?? "Alarm sound is not supported on this computer." };
    this.probedAt = this.now();
    this.noteOutput(result);
    let failure: string | null = null;
    if (!result.ok) failure = result.detail;
    else if (result.muted || result.volume === 0) failure = "The computer's sound is muted.";
    // The meter reads what reached the output, so a zero means the tone was stopped on the way.
    else if (result.peak !== null && result.peak < 0.001) failure = "The tone was played, but no sound reached the output.";
    if (failure && failure !== this.state.failure) console.error(`[alarm-sound] ${failure}`);
    this.state.failure = failure;
    this.state.last = { at: new Date().toISOString(), severity, test, ok: !failure, confirmed: !failure && result.ok && result.peak !== null };
    return !failure;
  }

  private noteOutput(result: ProbeResult): void {
    this.state.checkedAt = new Date().toISOString();
    if (!result.ok) {
      Object.assign(this.state, { output: this.player ? "unavailable" : this.state.output, detail: result.detail, volumePercent: null });
      return;
    }
    const silent = result.muted === true || result.volume === 0;
    Object.assign(this.state, {
      output: silent ? "muted" : "ready",
      detail: null,
      volumePercent: result.volume === null ? null : Math.round(result.volume * 100),
    });
  }

  private clearOutput(): void {
    if (!this.player) return;
    Object.assign(this.state, { output: "not-checked", detail: null, volumePercent: null, checkedAt: null, failure: null });
  }
}
