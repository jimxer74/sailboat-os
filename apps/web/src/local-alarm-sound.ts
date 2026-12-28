/**
 * Settings and warning strip for the sound the alarm engine plays on the boat computer.
 * Separate from the browser beep: this one works with every browser closed.
 */
export type LocalAlarmSound = {
  enabled: boolean;
  output: "not-checked" | "ready" | "muted" | "unavailable";
  detail: string | null;
  volumePercent: number | null;
  checkedAt: string | null;
  failure: string | null;
  last: { at: string; severity: "warning" | "alarm"; test: boolean; ok: boolean; confirmed?: boolean } | null;
};
type FetchLike = (url: string, init?: { method: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Why an alarm may not be heard. Null when sound is off on purpose or nothing is known to be wrong. */
export function soundProblem(sound: LocalAlarmSound | undefined): string | null {
  if (!sound?.enabled) return null;
  if (sound.output === "muted") return "The boat computer's sound is muted, so alarms will not be heard there.";
  if (sound.output === "unavailable") return "The boat computer cannot sound alarms. " + (sound.detail ?? "");
  if (sound.failure) return "The last alarm tone did not sound. " + sound.failure + " Test it in Configure.";
  return null;
}

export function soundStatusText(sound: LocalAlarmSound | undefined): string {
  if (!sound) return "Status unknown. The alarm engine is not answering, or is an older version.";
  const parts: string[] = [];
  const problem = soundProblem(sound);
  if (problem) parts.push(problem);
  else if (!sound.enabled) parts.push(sound.output === "unavailable" ? sound.detail ?? "Not available." : "Off. The boat computer stays silent when an alarm starts.");
  else if (sound.output === "ready") {
    parts.push("On. Sound output found" + (sound.volumePercent === null ? ", volume unknown" : ", volume " + sound.volumePercent + " %") + ".");
  } else parts.push("On. Checking the sound output…");
  if (sound.last) {
    const time = new Date(sound.last.at).toLocaleTimeString("en-GB", { hour12: false });
    parts.push("Last " + (sound.last.test ? "test " : "") + sound.last.severity + " tone " + time + ": " + (!sound.last.ok ? "not heard at the output." : sound.last.confirmed === false ? "played, but not confirmed at the output." : "played."));
    if (!problem && sound.failure) parts.push(sound.failure);
  }
  return parts.join(" ");
}

/** `other` is another reason an alarm may not come, shown in the same strip. */
export function paintSoundWarning(host: HTMLElement, sound: LocalAlarmSound | undefined, other: string | null = null): void {
  const text = [other, soundProblem(sound)].filter(Boolean).join(" ");
  if (host.textContent !== text) host.textContent = text;
  host.hidden = text === "";
}

/** Updates the settings section in place, so a new status does not rebuild the page. */
export function paintLocalSound(root: ParentNode, sound: LocalAlarmSound | undefined): void {
  const status = root.querySelector<HTMLElement>("#local-sound-status");
  if (!status) return;
  const text = soundStatusText(sound);
  if (status.textContent !== text) status.textContent = text;
  const toggle = root.querySelector<HTMLButtonElement>("#local-sound-toggle")!;
  toggle.disabled = !sound || (sound.output === "unavailable" && !sound.enabled);
  toggle.setAttribute("aria-pressed", String(sound?.enabled ?? false));
  toggle.textContent = sound?.enabled ? "Boat computer sound on" : "Boat computer sound off";
}

export function renderLocalSound(doc: Document, fetchImpl: FetchLike = (url, init) => fetch(url, init)): HTMLElement {
  const root = doc.createElement("div");
  root.className = "local-sound";
  root.innerHTML =
    '<h3>On the boat computer</h3><div class="local-sound-row">' +
    '<button type="button" id="local-sound-toggle" class="action secondary" disabled>Boat computer sound</button>' +
    '<button type="button" class="mini" data-test="alarm">Test alarm tone</button>' +
    '<button type="button" class="mini" data-test="warning">Test warning tone</button></div>' +
    '<p id="local-sound-status" role="status"></p><p class="local-sound-error" role="alert" hidden></p>' +
    '<p class="hint">Works with the app closed. An alarm repeats about every 10 seconds and a warning about every minute until you acknowledge it. ' +
    "Turning sound off does not acknowledge anything. A tone that played may still be too quiet to hear, so test it where you will be.</p>";
  const error = root.querySelector<HTMLElement>(".local-sound-error")!;
  const send = async (url: string, method: string, body: unknown, buttons: HTMLButtonElement[]) => {
    error.hidden = true;
    for (const button of buttons) button.disabled = true;
    let answer: { alarmSound?: LocalAlarmSound; error?: string } = {};
    try {
      const response = await fetchImpl(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      answer = (await response.json()) as typeof answer;
      if (!response.ok) throw new Error(answer.error ?? "The boat computer refused it.");
    } catch (reason) {
      error.textContent = "That did not work. " + (reason instanceof Error ? reason.message : String(reason));
      error.hidden = false;
    }
    for (const button of buttons) button.disabled = false;
    if (answer.alarmSound) paintLocalSound(root, answer.alarmSound);
  };
  const toggle = root.querySelector<HTMLButtonElement>("#local-sound-toggle")!;
  toggle.addEventListener("click", () => void send("/api/alarm-sound", "PUT", { enabled: toggle.getAttribute("aria-pressed") !== "true" }, [toggle]));
  const tests = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-test]"));
  for (const button of tests) button.addEventListener("click", () => void send("/api/alarm-sound/test", "POST", { severity: button.dataset.test }, tests));
  paintLocalSound(root, undefined);
  return root;
}
