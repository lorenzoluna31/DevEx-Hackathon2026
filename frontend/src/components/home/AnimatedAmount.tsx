import { useEffect, useRef, useState } from "react";

// An amount that counts to its new value when it changes, instead of jumping:
// about 400 ms, easing out. Whoever asks for less motion sees the new value
// straight away. Screen readers get the final value only, never the frames.

type AnimatedAmountProps = {
  value: number;
  format(value: number): string;
  /** Length of the count, in milliseconds. */
  duration?: number;
  className?: string;
};

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function AnimatedAmount({ value, format, duration = 240, className }: AnimatedAmountProps) {
  const [shown, setShown] = useState(value);
  // What is on screen right now, so a change mid-count starts from there.
  const current = useRef(value);

  useEffect(() => {
    const from = current.current;
    if (from === value) return;
    if (prefersReducedMotion() || duration <= 0) {
      current.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const next = t >= 1 ? value : from + (value - from) * easeOutCubic(t);
      current.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return (
    <span className={className}>
      <span aria-hidden>{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
