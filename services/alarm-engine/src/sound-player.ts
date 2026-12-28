/**
 * Plays the alarm tones on the Windows computer through one small helper process, kept open so a tone
 * starts at once. The helper answers every command with one JSON line. No answer in time, or a crash,
 * is reported as a failure, and the next command starts a new helper.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Severity } from "./engine.js";

export type ProbeResult = { ok: true; volume: number | null; muted: boolean | null } | { ok: false; detail: string };
export type PlayResult = { ok: true; volume: number | null; muted: boolean | null; peak: number | null } | { ok: false; detail: string };
export type SoundPlayer = { probe(): Promise<ProbeResult>; play(severity: Severity): Promise<PlayResult>; stop(): void };

const RATE = 22_050;

/** Alarm: eight fast, high, alternating notes. Warning: two slow, low notes. */
const NOTES: Record<Severity, { hz: number; s: number; gapS: number }[]> = {
  alarm: Array.from({ length: 8 }, (_, i) => ({ hz: i % 2 ? 1320 : 990, s: 0.13, gapS: i === 3 ? 0.18 : 0.04 })),
  warning: [{ hz: 587, s: 0.35, gapS: 0.2 }, { hz: 440, s: 0.45, gapS: 0 }],
};

/** 16-bit mono WAV. */
export function toneWav(severity: Severity): Buffer {
  const samples: number[] = [];
  for (const note of NOTES[severity]) {
    const count = Math.round(note.s * RATE), ramp = RATE * 0.008;
    for (let i = 0; i < count; i++) {
      const phase = (2 * Math.PI * note.hz * i) / RATE;
      const edge = Math.min(1, i / ramp, (count - i) / ramp);
      // The third harmonic helps small speakers.
      samples.push(edge * (0.7 * Math.sin(phase) + 0.2 * Math.sin(3 * phase)));
    }
    for (let i = Math.round(note.gapS * RATE); i > 0; i--) samples.push(0);
  }
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((value, i) => wav.writeInt16LE(Math.round(value * 32_767), 44 + i * 2));
  return wav;
}

const HELPER = join(dirname(fileURLToPath(import.meta.url)), "..", "windows", "alarm-sound.ps1");

function startHelper(): ChildProcess {
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return spawn(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", HELPER],
    { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
}

/** Null where this slice has no output, so the status can say so. */
export function windowsSoundPlayer(platform: string = process.platform): SoundPlayer | null {
  return platform === "win32" && existsSync(HELPER) ? new HelperPlayer(startHelper) : null;
}

type Reply = { ok?: unknown; detail?: unknown; volume?: unknown; muted?: unknown; peak?: unknown };

export class HelperPlayer implements SoundPlayer {
  private child: ChildProcess | null = null;
  private waiting: ((reply: Reply) => void) | null = null;
  private text = "";
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly start: () => ChildProcess,
    private readonly timeouts = { startMs: 20_000, commandMs: 6_000 },
  ) {}

  async probe(): Promise<ProbeResult> {
    const reply = await this.command("probe");
    return reply.ok === true ? { ok: true, ...level(reply) } : { ok: false, detail: detail(reply) };
  }

  async play(severity: Severity): Promise<PlayResult> {
    const reply = await this.command(`play ${severity}`);
    return reply.ok === true
      ? { ok: true, ...level(reply), peak: ratio(reply.peak) }
      : { ok: false, detail: detail(reply) };
  }

  stop(): void {
    this.drop("Alarm sound was stopped.");
  }

  /** One command at a time, in order. Always resolves. */
  private command(line: string): Promise<Reply> {
    const run = this.tail.then(async () => {
      if (!this.child) {
        const ready = await this.open();
        if (ready.ok !== true) return ready;
      }
      return this.ask(line, this.timeouts.commandMs);
    });
    this.tail = run;
    return run;
  }

  private async open(): Promise<Reply> {
    let child: ChildProcess;
    try {
      child = this.start();
    } catch (error) {
      return { ok: false, detail: `The sound helper did not start: ${error instanceof Error ? error.message : String(error)}` };
    }
    this.child = child;
    this.text = "";
    const lost = (why: string) => { if (this.child === child) this.drop(why); };
    child.on("error", (error) => lost(`The sound helper did not start: ${error.message}`));
    child.on("exit", () => lost("The sound helper stopped."));
    child.stdin?.on("error", () => lost("The sound helper stopped."));
    child.stdout?.on("data", (chunk: Buffer) => {
      if (this.child !== child) return;
      this.text += chunk.toString("utf8");
      for (let end = this.text.indexOf("\n"); end >= 0; end = this.text.indexOf("\n")) {
        const line = this.text.slice(0, end).trim();
        this.text = this.text.slice(end + 1);
        if (!line) continue;
        const reply = parse(line);
        if (reply) this.answer(reply);
        else return this.drop("The sound helper gave an unreadable answer.");
      }
    });
    // One limit for the whole start, so a hung helper cannot hold an alarm back twice.
    const deadline = performance.now() + this.timeouts.startMs;
    for (const severity of ["alarm", "warning"] as const) {
      const reply = await this.ask(`load ${severity} ${toneWav(severity).toString("base64")}`, Math.max(1, deadline - performance.now()));
      if (reply.ok !== true) {
        this.drop("The sound helper stopped.");
        return reply;
      }
    }
    return { ok: true };
  }

  private ask(line: string, timeoutMs: number): Promise<Reply> {
    return new Promise((resolve) => {
      const child = this.child;
      if (!child?.stdin?.writable) {
        this.drop("The sound helper stopped.");
        return resolve({ ok: false, detail: "The sound helper stopped." });
      }
      const timer = setTimeout(() => this.drop("The sound helper did not answer."), timeoutMs);
      this.waiting = (reply) => {
        clearTimeout(timer);
        resolve(reply);
      };
      child.stdin.write(`${line}\n`);
    });
  }

  private answer(reply: Reply): void {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.(reply);
  }

  private drop(why: string): void {
    const child = this.child;
    this.child = null;
    child?.kill();
    this.answer({ ok: false, detail: why });
  }
}

function parse(line: string): Reply | null {
  try {
    const value: unknown = JSON.parse(line);
    if (value && typeof value === "object") return value;
  } catch { /* not an answer */ }
  return null;
}
const ratio = (value: unknown) => (typeof value === "number" && value >= 0 && value <= 1 ? value : null);
const level = (reply: Reply) => ({ volume: ratio(reply.volume), muted: typeof reply.muted === "boolean" ? reply.muted : null });
const detail = (reply: Reply) => (typeof reply.detail === "string" && reply.detail ? reply.detail : "The sound helper reported a failure.");
