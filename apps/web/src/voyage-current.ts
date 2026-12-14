import { polarSpeed, type Propulsion, type PerformanceModel } from "./voyage-polar";

export type Current = { speed: number; toward: number };
export type CurrentField = (row: number, lane: number, time: number) => Current | null;
const rad = Math.PI / 180;

// Wind bearings are FROM, current bearings are TOWARD. Similar bearings oppose.
export function opposingFlow(wind: number, from: number, flow: Current) {
  const difference = Math.abs((from - flow.toward + 540) % 360 - 180);
  if (wind <= 0 || flow.speed <= 0 || difference > 45) return 0;
  return flow.speed * Math.cos(difference * rad);
}

export function blend(a: Current, b: Current, fraction: number): Current {
  const component = (fn: (r: number) => number) =>
    (1 - fraction) * a.speed * fn(a.toward * rad) + fraction * b.speed * fn(b.toward * rad);
  const east = component(Math.sin), north = component(Math.cos);
  const speed = Math.hypot(east, north);
  return speed < 1e-10 ? { speed: 0, toward: 0 } :
    { speed, toward: (Math.atan2(east, north) / rad + 360) % 360 };
}

// Hold the intended ground track by cancelling the cross-track current.
export function groundTrack(course: number, through: number, current: Current) {
  if (current.speed === 0 && through > 0) return { ground: through, through, heading: course };
  const angle = (current.toward - course) * rad;
  const across = current.speed * Math.sin(angle);
  if (!(through > 0) || Math.abs(across) > through) return null;
  const ground = Math.sqrt(through * through - across * across) + current.speed * Math.cos(angle);
  if (!(ground > 1e-8)) return null;
  return { ground, through, heading: (course - Math.asin(across / through) / rad + 360) % 360 };
}

export function progress(course: number, current: Current, propulsion: Propulsion, fixed: number,
    wind: number, windFrom?: number, model?: PerformanceModel) {
  const powered = () => {
    const track = groundTrack(course, propulsion === "fallback" ? model?.motorKn ?? fixed : fixed, current);
    return track && { ...track, motor: propulsion === "fallback" };
  };
  if (propulsion === "fixed") return powered();
  if (windFrom == null) return null;
  // Iterate the polar lookup because the steering correction changes the wind angle.
  let heading = course;
  for (let i = 0; i < 10; i++) {
    const angle = Math.abs((windFrom - heading + 540) % 360 - 180);
    const through = polarSpeed(wind, angle, model?.polar);
    // A proposed tack must remain under sail. Reject a sub-threshold
    // manoeuvre and let the normal fallback edge use the motor instead.
    if (model?.minSailingKn !== undefined && (through === null || through < model.minSailingKn))
      return propulsion === "fallback" ? powered() : null;
    if (through === null) return null;
    if (!through) return propulsion === "fallback" ? powered() : null;
    const track = groundTrack(course, through, current);
    if (!track) return null;
    if (Math.abs((track.heading - heading + 540) % 360 - 180) < .01) return { ...track, motor: false };
    heading = track.heading;
  }
  return null;
}
