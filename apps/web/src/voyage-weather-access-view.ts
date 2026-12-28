import type { Access, PairedDevice } from "./voyage-weather-contract";
import type { WeatherService } from "./voyage-weather-service";

type Service = Pick<WeatherService, "pair" | "startPairing" | "cancelPairing" | "devices" | "revoke">;

/** Who may use the shared weather. The owner pairs phones here, and a phone enters its code here. */
export function accessPanel(doc: Document, service: Service, recheck: () => Promise<void>) {
  const panel = doc.createElement("details");
  panel.className = "weather-access";
  const title = doc.createElement("summary"), body = doc.createElement("div"), status = doc.createElement("p");
  status.setAttribute("role", "status");
  panel.append(title, body, status);
  let shown = "";
  function text(tag: "p" | "strong" | "code", value: string) {
    const node = doc.createElement(tag);
    node.textContent = value;
    return node;
  }
  function button(label: string, run: () => Promise<void>) {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", async () => {
      if (b.disabled) return;
      b.disabled = true;
      status.textContent = "";
      try { await run(); }
      catch (error) { status.textContent = error instanceof Error ? error.message : "Not available."; }
      finally { b.disabled = false; }
    });
    return b;
  }
  function check(label: string) {
    const wrap = doc.createElement("label"), box = doc.createElement("input");
    box.type = "checkbox";
    wrap.append(box, " " + label);
    return { wrap, box };
  }

  function owner() {
    const list = doc.createElement("ul"), code = doc.createElement("div");
    const allow = check("Also allow downloads. They use the shared allowance.");
    const devices = (rows: PairedDevice[]) => {
      list.replaceChildren(...rows.map(d => {
        const item = doc.createElement("li");
        item.append(d.name + " · " + (d.download ? "saved weather and downloads" : "saved weather only") +
          " · until " + new Date(d.expires).toLocaleDateString() + " ", button("Remove", async () => devices(await service.revoke(d.id))));
        return item;
      }));
      title.textContent = "Phone access · " + (rows.length ? rows.length + " paired" : "off");
    };
    body.replaceChildren(
      text("p", "A paired phone on this Wi-Fi can use the forecasts saved here, which include route positions. Other devices cannot."),
      allow.wrap, button("Create pairing code", async () => {
        const next = await service.startPairing(allow.box.checked);
        const value = text("code", next.code.slice(0, 4) + " " + next.code.slice(4));
        code.replaceChildren(text("p", "On the phone, open " + next.addresses.join(" or ") + ", then Voyage planner, and enter:"), value,
          text("p", "Works once, until " + new Date(next.expires).toLocaleTimeString() + ". " +
            (allow.box.checked ? "Allows downloads." : "Saved weather only.")),
          button("Cancel code", async () => { await service.cancelPairing(); code.replaceChildren(); }));
      }), code, button("Update list", async () => devices(await service.devices())), list);
    title.textContent = "Phone access";
    void service.devices().then(devices, error => { status.textContent = error instanceof Error ? error.message : ""; });
  }
  function codeEntry(...before: Node[]) {
    const input = doc.createElement("input"), label = doc.createElement("label");
    input.inputMode = "numeric";
    input.autocomplete = "off";
    input.maxLength = 12;
    label.append("Pairing code ", input);
    body.replaceChildren(...before, label,
      button("Pair", async () => {
        const code = input.value.replace(/\D/g, "");
        if (code.length !== 8) { status.textContent = "Enter the 8 digits shown on the computer."; return; }
        const agent = doc.defaultView?.navigator.userAgent ?? "";
        await service.pair(code, /iPad|Tablet/.test(agent) ? "Tablet" : /Android/.test(agent) ? "Android phone" : /iPhone/.test(agent) ? "iPhone" : "Device");
        await recheck();
      }));
  }
  function unpaired() {
    title.textContent = "Connect this device to shared weather";
    codeEntry(text("p", "This device cannot see or download weather yet. On the SailboatOS computer, open the Voyage planner, " +
      "then Phone access, and create a code. Timing without weather works now."));
    panel.open = true;
  }
  function show(access: Access | undefined, reason = "") {
    const key = access ? access.role + access.download : "lost";
    if (key !== shown) {
      shown = key;
      status.textContent = "";
      panel.open = false;
      if (!access) {
        title.textContent = "SailboatOS weather unavailable";
        body.replaceChildren(text("p", "Saved weather and downloads need the SailboatOS computer. Nothing is downloaded another way."), button("Reconnect", recheck));
        panel.open = true;
      } else if (access.role === "owner") owner();
      else if (access.role === "unpaired") unpaired();
      else {
        title.textContent = "Connected to shared weather" + (access.download ? "" : " · saved forecasts only");
        if (access.download) body.replaceChildren(text("p", "Downloads here use the same allowance as the SailboatOS computer."));
        else codeEntry(text("p", "Downloads are off for this device. The computer can still download. To allow them here, create a new code there with downloads allowed."));
      }
    }
    if (reason) status.textContent = reason;
  }
  return { panel, show };
}

/** Forecasts an earlier version kept only in this browser. They are left alone and never uploaded. */
export async function browserForecasts(): Promise<number> {
  try {
    const name = "sailboat.desktop-playback.icon-global.gusts.v1";
    // Look first. Opening would create an empty database on a new phone.
    if (!(await indexedDB.databases()).some(db => db.name === name)) return 0;
    const { weatherArchive } = await import("./voyage-weather-cache");
    return (await weatherArchive().list()).length;
  } catch { return 0; }
}
