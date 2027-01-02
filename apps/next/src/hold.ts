/**
 * Press and hold on a picture. A ring fills where the finger or the mouse is held, and the hold counts once when it is
 * full. Letting go, moving, a second finger or anything else that takes the attention away ends it without a trace.
 */
export const HOLD_MS = 950;
/** A finger is never quite still. The map may start to move sooner, under a mouse, and then that ends the hold. */
export const HOLD_MOVE_PX = 10;

export type Hold = { cancel: () => void; /** True once after a hold that counted, for the click that follows it. */ spent: () => boolean };

export function watchHold(on: HTMLElement, ring: HTMLElement, held: (x: number, y: number) => void, allowed: (target: Element) => boolean): Hold {
  const win = on.ownerDocument.defaultView!;
  const down = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;
  let [startX, startY] = [0, 0];
  let counted = false;
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    if (frame !== null) win.cancelAnimationFrame(frame);
    timer = frame = null;
    ring.hidden = true;
  };
  on.addEventListener("pointerdown", (event) => {
    down.add(event.pointerId);
    counted = false;
    cancel();
    if (down.size > 1 || event.button !== 0 || !allowed(event.target as Element)) return;
    [startX, startY] = [event.clientX, event.clientY];
    const { left, top } = on.getBoundingClientRect();
    ring.style.setProperty("left", `${startX - left}px`);
    ring.style.setProperty("top", `${startY - top}px`);
    ring.style.setProperty("--hold", `${HOLD_MS}ms`);
    ring.dataset.touch = String(event.pointerType === "touch");
    ring.hidden = false;
    timer = setTimeout(() => {
      // On a busy computer a movement or a release may have happened and not been told yet. It is told before the next picture is drawn.
      frame = win.requestAnimationFrame(() => {
        frame = win.requestAnimationFrame(() => {
          cancel();
          counted = true;
          held(startX, startY);
        });
      });
    }, HOLD_MS);
  });
  win.addEventListener("pointermove", (event) => {
    if (timer !== null && Math.hypot(event.clientX - startX, event.clientY - startY) > HOLD_MOVE_PX) cancel();
  });
  for (const type of ["pointerup", "pointercancel"] as const)
    win.addEventListener(type, (event) => {
      down.delete(event.pointerId);
      cancel();
    });
  for (const type of ["wheel", "scroll", "keydown"]) win.addEventListener(type, cancel, { capture: true, passive: true });
  // The window only: a button that loses the focus to the map, because the map is pressed, is not in the way.
  win.addEventListener("blur", (event) => {
    if (!(event.target as Partial<Node>).nodeType) cancel();
  }, true);
  on.ownerDocument.addEventListener("visibilitychange", cancel);
  // A long press opens the browser's menu on a phone. A right click still does.
  on.addEventListener("contextmenu", (event) => {
    if (timer !== null || counted) event.preventDefault();
  });
  return {
    cancel,
    spent: () => {
      const was = counted;
      counted = false;
      return was;
    },
  };
}
