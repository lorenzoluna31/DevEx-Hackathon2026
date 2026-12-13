import { useEffect, useState } from "react";

import { COUNT_MS, countAt } from "@/lib/countUp";
import { useRevealed } from "@/lib/reveal";

// A figure that counts up from zero the first time it is in view after the
// app opens: the balance and what was paid start at 0 and run up to what they
// are, fast at first and slowing into place. Each figure counts once per
// visit, from the moment it first shows a value that is not zero (a figure
// whose data is still on its way waits at 0); a figure drawn again during its
// count (a page left and come back to) carries on where it was, and one drawn
// after its count shows its value at once. Whoever asks for less motion sees
// the value at once.

/** When each figure began its count, by its key: once per visit. */
const started = new Map<string, number>();

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function progress(key: string, now: number): number | null {
  const start = started.get(key);
  return start === undefined ? null : (now - start) / COUNT_MS;
}

/** `target` as it is drawn now: 0 before its count, `target` after it. */
export function useCountUp(key: string, target: number): number {
  const revealed = useRevealed();
  const [now, setNow] = useState(() => performance.now());

  const t = progress(key, now);
  const done = still() || (t !== null && t >= 1);

  const zero = target === 0;
  useEffect(() => {
    if (!revealed || done || zero) return;
    if (!started.has(key)) started.set(key, performance.now());
    let frame = requestAnimationFrame(function tick(time) {
      setNow(time);
      const current = progress(key, time);
      if (current !== null && current < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [key, revealed, done, zero]);

  if (done) return target;
  return t === null ? 0 : countAt(target, t);
}
