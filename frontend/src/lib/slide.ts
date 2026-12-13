// "Deslizá para confirmar": the decisions of the slider, apart from the page,
// so that they can be tested. The knob runs along a track; letting it go past
// most of the way confirms, and anywhere before that it springs back.

/** Past this share of the track, letting go confirms. */
export const CONFIRM_AT = 0.85;
/** How far one arrow key moves the knob. */
export const KEY_STEP = 0.25;

/** How far along the track the knob is, from 0 to 1, after moving `dx` px of `travel`. */
export function slideShare(dx: number, travel: number): number {
  if (!(travel > 0) || !Number.isFinite(dx)) return 0;
  return Math.min(1, Math.max(0, dx / travel));
}

/** What letting the knob go at `share` does. */
export function release(share: number): "confirm" | "back" {
  return share >= CONFIRM_AT ? "confirm" : "back";
}

/**
 * What a key does to the slider at `share`: Enter and Space confirm, as End
 * does; the arrows move the knob a step, and the last step confirms; Home
 * takes it back. Null for a key it does not use.
 */
export function slideKey(key: string, share: number): { confirm: true } | { share: number } | null {
  switch (key) {
    case "Enter":
    case " ":
    case "Spacebar":
    case "End":
      return { confirm: true };
    case "Home":
      return { share: 0 };
    case "ArrowRight":
    case "ArrowUp": {
      const next = Math.min(1, share + KEY_STEP);
      return next >= 1 ? { confirm: true } : { share: next };
    }
    case "ArrowLeft":
    case "ArrowDown":
      return { share: Math.max(0, share - KEY_STEP) };
    default:
      return null;
  }
}
