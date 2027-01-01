/**
 * The hours of a forecast as a strip that is swiped under a needle that stays in the middle. It coasts as any page does
 * and then rests on a whole hour that the forecast has. It knows nothing of the forecast itself.
 */
const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Pixels from one step to the next. */
const STEP = 12;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** How far apart the times are, and whose clock is written. `gaps` marks the hours that are not among them. */
export type Scale = { stepMs: number; utcOffsetMinutes: number; gaps: boolean; /** Times to be found again, as lines along the bottom. */ bands?: readonly { from: number; until: number; kind: string }[] };
const HOURLY: Scale = { stepMs: HOUR, utcOffsetMinutes: 0, gaps: true };
export type TimeStrip = { draw: (hours: readonly number[], at: number, text: string, scale?: Scale) => void };

/** `pick` is for every hour that comes under the needle by hand, and `touched` for the moment a hand is laid on it. */
export function timeStrip(scroll: HTMLElement, track: HTMLElement, { pick, touched }: { pick: (at: number) => void; touched: () => void }): TimeStrip {
  const doc = scroll.ownerDocument, win = doc.defaultView;
  let hours: readonly number[] = [];
  let scale = HOURLY;
  let at = NaN;
  /** A finger or the mouse is on it. */
  let held = false;
  /** It moves because of the crew, also while it coasts. Other movements choose nothing. */
  let driven = false;
  let dragged = false;
  let grip: { x: number; left: number } | null = null;
  let frame = 0, target = 0, turned = 0;
  let rest: ReturnType<typeof setTimeout> | undefined;
  const left = () => scroll.scrollLeft || 0;
  const leftOf = (time: number) => ((time - hours[0]!) / scale.stepMs) * STEP;
  const nearest = (from: number) => {
    const time = hours[0]! + (from / STEP) * scale.stepMs;
    return hours.reduce((best, hour) => (Math.abs(hour - time) < Math.abs(best - time) ? hour : best));
  };
  /** The next one that way, also from a time in between. */
  const beside = (by: number) => (by > 0 ? hours.find((hour) => hour > at) : hours.filter((hour) => hour < at).at(-1));
  const halt = () => { if (frame) win!.cancelAnimationFrame(frame); frame = 0; };
  function glide(to: number): void {
    if (frame && target === to) return;
    halt();
    const from = left();
    target = to;
    if (Math.abs(to - from) < 1 || !win?.requestAnimationFrame || win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      if (to !== from) scroll.scrollLeft = to;
      return;
    }
    let begun: number | null = null;
    const move = (now: number) => {
      begun ??= now;
      const part = Math.min(1, (now - begun) / 240);
      scroll.scrollLeft = from + (to - from) * part;
      frame = part < 1 ? win.requestAnimationFrame(move) : 0;
    };
    frame = win.requestAnimationFrame(move);
  }
  const settle = () => {
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (held) return;
      driven = false;
      glide(leftOf(at));
    }, 120);
  };
  const choose = (time: number | undefined) => { if (time !== undefined && time !== at) pick(time); };
  const grasp = () => { halt(); held = driven = true; dragged = false; touched(); };
  const release = () => { held = false; settle(); };

  scroll.addEventListener("scroll", () => {
    if (!driven || frame || !hours.length) return;
    choose(nearest(left()));
    settle();
  });
  // A finger moves it as it moves any page. The mouse does not, so it is done here.
  scroll.addEventListener("touchstart", grasp, { passive: true });
  for (const end of ["touchend", "touchcancel"]) scroll.addEventListener(end, release);
  scroll.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    grasp();
    grip = { x: event.clientX, left: left() };
    scroll.setPointerCapture(event.pointerId);
  });
  scroll.addEventListener("pointermove", (event) => {
    if (!grip) return;
    if (Math.abs(event.clientX - grip.x) > 3) dragged = true;
    if (dragged) scroll.scrollLeft = grip.left - (event.clientX - grip.x);
  });
  for (const end of ["pointerup", "pointercancel"] as const) scroll.addEventListener(end, () => { if (grip) { grip = null; release(); } });
  scroll.addEventListener("click", (event) => {
    if (dragged || !hours.length) return;
    const box = scroll.getBoundingClientRect();
    driven = false;
    choose(nearest(left() + event.clientX - box.left - box.width / 2));
  });
  scroll.addEventListener("wheel", (event) => {
    touched();
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) { halt(); driven = true; return; }
    const by = Math.sign(event.deltaY);
    const next = beside(by);
    // At either end the page goes on.
    if (next === undefined) return;
    event.preventDefault();
    turned = Math.sign(turned) === by ? turned + event.deltaY : event.deltaY;
    if (Math.abs(turned) < 40) return;
    turned = 0;
    choose(next);
  }, { passive: false });
  scroll.addEventListener("keydown", (event) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    const day = { PageDown: -1, PageUp: 1 }[event.key];
    if (!hours.length || (by === undefined && day === undefined && event.key !== "Home" && event.key !== "End")) return;
    event.preventDefault();
    event.stopPropagation();
    touched();
    choose(by !== undefined ? beside(by) : day !== undefined ? nearest(leftOf(at + day * DAY)) : event.key === "Home" ? hours[0] : hours.at(-1));
  });

  function build(): void {
    const first = hours[0]!, last = hours.at(-1)!;
    const known = new Set(hours);
    const make = (tag: string, name: string, text = "") => { const element = doc.createElement(tag); element.className = name; element.textContent = text; return element; };
    const days: HTMLElement[] = [];
    const { stepMs, gaps } = scale, shift = scale.utcOffsetMinutes * 60_000, perHour = (STEP * HOUR) / stepMs;
    const end = gaps ? last + HOUR : last;
    for (let start = Math.floor((first + shift) / DAY) * DAY - shift; start < end; start += DAY) {
      const from = Math.max(start, first), until = Math.min(start + DAY, end);
      const day = make("div", "strip-day");
      day.style.setProperty("left", `${leftOf(from)}px`);
      day.style.setProperty("width", `${leftOf(until) - leftOf(from)}px`);
      const date = new Date(start + shift);
      day.append(make("b", "", `${DAYS[date.getUTCDay()]} ${date.getUTCDate()}`));
      for (let hour = Math.ceil((from + shift) / stepMs) * stepMs - shift; hour < until; hour += stepMs) {
        const clock = new Date(hour + shift).getUTCHours();
        const tick = make("i", "", (hour + shift) % HOUR || (perHour < 36 && clock % 3) ? "" : `${String(clock).padStart(2, "0")}${perHour < 36 ? "" : ":00"}`);
        tick.style.setProperty("left", `${leftOf(hour) - leftOf(from)}px`);
        if (gaps && !known.has(hour)) tick.dataset.missing = "true";
        day.append(tick);
      }
      days.push(day);
    }
    track.style.setProperty("width", `${leftOf(last)}px`);
    // Its own box inside the two empty halves, so that the days are measured from the needle.
    const inside = make("div", "strip-days");
    inside.append(...days, ...(scale.bands ?? []).map(({ from, until, kind }) => {
      const band = make("span", "strip-band");
      band.dataset.kind = kind;
      band.style.setProperty("left", `${leftOf(from)}px`);
      band.style.setProperty("width", `${leftOf(until) - leftOf(from)}px`);
      return band;
    }));
    track.replaceChildren(inside);
    scroll.setAttribute("aria-valuemin", "0");
    scroll.setAttribute("aria-valuemax", String(hours.length - 1));
  }

  return {
    draw(next, time, text, wanted = HOURLY) {
      at = time;
      const same = wanted.stepMs === scale.stepMs && wanted.utcOffsetMinutes === scale.utcOffsetMinutes && wanted.gaps === scale.gaps && JSON.stringify(wanted.bands ?? []) === JSON.stringify(scale.bands ?? []);
      if (!same || next.length !== hours.length || next.some((hour, index) => hour !== hours[index])) {
        halt();
        hours = [...next];
        scale = wanted;
        build();
        scroll.scrollLeft = leftOf(at);
      } else if (!driven) glide(leftOf(at));
      scroll.setAttribute("aria-valuenow", String(hours.filter((hour) => hour <= at).length - 1));
      scroll.setAttribute("aria-valuetext", text);
    },
  };
}
