export type AlarmPulse = { id: string; acknowledged: boolean };

export type AlarmTone = {
  unlock(): Promise<boolean>;
  beep(): void;
  vibrate(): void;
};

/**
 * Browsers block audio until a gesture. `enable` is that tap.
 * Each unacknowledged alarm beeps once per episode, including one that is
 * already on screen when sound is enabled.
 */
export function createAlarmSound(tone: AlarmTone) {
  let enabled = false;
  const announced = new Set<string>();

  return {
    enabled: () => enabled,
    async enable(): Promise<boolean> {
      enabled = await tone.unlock();
      return enabled;
    },
    disable(): void {
      enabled = false;
    },
    sync(alarms: AlarmPulse[]): void {
      const active = new Set(alarms.filter((alarm) => !alarm.acknowledged).map((alarm) => alarm.id));
      for (const id of announced) {
        if (!active.has(id)) announced.delete(id);
      }
      if (!enabled) return;
      const fresh = [...active].filter((id) => !announced.has(id));
      if (fresh.length > 0) {
        tone.beep();
        tone.vibrate();
        for (const id of fresh) announced.add(id);
      }
    },
  };
}

export function browserAlarmPlayer(): AlarmTone {
  let context: AudioContext | null = null;
  return {
    async unlock() {
      const Constructor = window.AudioContext ?? window.webkitAudioContext;
      if (!Constructor) return false;
      context = context ?? new Constructor();
      if (context.state === "suspended") await context.resume();
      return context.state === "running";
    },
    beep() {
      if (!context) return;
      const start = context.currentTime;
      blip(context, start, 880);
      blip(context, start + 0.45, 660);
    },
    vibrate() {
      navigator.vibrate?.([180, 80, 180]);
    },
  };
}

function blip(context: AudioContext, when: number, frequency: number): void {
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = "sine";
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(0.25, when + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
  osc.connect(gain);
  gain.connect(context.destination);
  osc.start(when);
  osc.stop(when + 0.3);
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
