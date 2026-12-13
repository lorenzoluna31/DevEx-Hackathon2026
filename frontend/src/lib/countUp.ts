// The arithmetic of a figure that counts up from zero (ui/useCountUp.ts): fast
// at first, slowing into place, in `COUNT_MS`.

/** How long a figure takes to count up from zero. */
export const COUNT_MS = 1100;

/** Fast at first, then slowing into place: 0 at 0, 1 at 1. */
export function easeOutQuart(t: number): number {
  return 1 - (1 - t) ** 4;
}

/** The value drawn at `t` (0 to 1, clamped) of the count up to `target`. */
export function countAt(target: number, t: number): number {
  const progress = Math.min(1, Math.max(0, t));
  return progress === 1 ? target : target * easeOutQuart(progress);
}
