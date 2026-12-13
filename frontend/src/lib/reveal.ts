import { useSyncExternalStore } from "react";

// The splash of index.html: OneSign's mark on the canvas, from the first paint
// until the app has drawn itself and has reconnected the wallet of the last
// visit, so that the page shown is the right one, not the one of a visitor
// for an instant. It stays at least `SPLASH_MIN_MS` from the start of the
// page, long enough for its mark to come in, so that a fast load does not
// flash it, and at most `SPLASH_MAX_MS`, so that a slow wallet does not hold
// the app; then it fades in `SPLASH_OUT_MS`, and the app is revealed: the
// figures that count up from zero may start. Whoever asks for less motion
// gets the app as soon as it is there, with no fade.

/** The least time the splash is on the screen, from the start of the page. */
export const SPLASH_MIN_MS = 600;

/** The most time the splash waits for the wallet, from the start of the page. */
export const SPLASH_MAX_MS = 1500;

/** How long the splash takes to fade away (index.html). */
export const SPLASH_OUT_MS = 340;

/** How long the splash still waits before it goes, `elapsed` ms after the page began. */
export function splashWait(elapsed: number, still: boolean): number {
  return still ? 0 : Math.max(0, SPLASH_MIN_MS - elapsed);
}

let revealed = false;
const listeners = new Set<() => void>();

function reveal(): void {
  if (revealed) return;
  revealed = true;
  for (const listener of listeners) listener();
}

export function isRevealed(): boolean {
  return revealed;
}

export function subscribeRevealed(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the splash has gone (or is going), so that the app is in view. */
export function useRevealed(): boolean {
  return useSyncExternalStore(subscribeRevealed, isRevealed, () => true);
}

/**
 * Take the splash away once the app has drawn itself and the splash has been
 * seen long enough. Safe to call more than once.
 */
export function revealApp(): void {
  const splash = document.getElementById("splash");
  if (splash === null) {
    reveal();
    return;
  }
  if (splash.dataset.going !== undefined) return;
  splash.dataset.going = "";
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.setTimeout(() => {
    splash.classList.add("splash-out");
    reveal();
    window.setTimeout(() => splash.remove(), still ? 0 : SPLASH_OUT_MS);
  }, splashWait(performance.now(), still));
}
