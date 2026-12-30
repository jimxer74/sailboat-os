import { electricalReplay, paths, type ReplayFrame } from "./index.js";

// A fixed, fictional hour. Each checkpoint is a discrete observation, not a
// promise that its instantaneous rates persisted between samples.
export function demoAt(start: number, now: number) {
  const vessel = "urn:fixture:house";
  let session = 1;
  let reader = electricalReplay(vessel, session, "five-meter-fixture");
  for (let i = 0; i <= 4; i++) {
    const receivedAt = start + i * 15 * 60_000;
    if (receivedAt > now) break;
    if (i === 3) reader = electricalReplay(vessel, ++session, "five-meter-fixture");
    const timestamp = new Date(receivedAt).toISOString();
    const frame: Omit<ReplayFrame, "data" | "kind"> = { mode: "simulation", session, context: vessel, receivedAt };
    const delta = (source: string, values: Partial<Record<keyof typeof paths, number>>) => {
      reader.apply({ ...frame, kind: "delta", data: { updates: [{
        timestamp, $source: source,
        values: Object.entries(values).map(([key, value]) => ({ path: paths[key as keyof typeof paths], value })),
      }] } });
    };
    const current = i === 3 ? -5 : 5;
    const soc = [0.7, 0.703125, 0.70625, 0.709375, 0.70625][i]!;
    if (i === 0 || i === 3) {
      const leaf = (value: number) => ({ timestamp, $source: "shunt", value });
      reader.apply({ ...frame, kind: "snapshot", data: { electrical: { batteries: { house: {
        voltage: leaf(12), current: leaf(current), capacity: { stateOfCharge: leaf(soc) },
      } } } } });
    } else {
      delta("shunt", { houseVoltage: 12, houseCurrent: current, houseSoc: soc });
    }
    delta("controller1", { mppt1V: 12, mppt1A: 10 });
    delta("controller2", { mppt2V: 12, mppt2A: 5 });
    delta("bus", { shore: 0, dcDc: 0 });
    if (i !== 1) delta("wind", { wind: 20 });
    if (i === 2) delta("other", { wind: 40 });
  }
  return reader.read(now);
}
