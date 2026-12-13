import { useId } from "react";

import { COLOR } from "./tokens";

// OneSign's own mark, drawn for this project: a ring and one stroke leaving
// it, on a tile that runs from the brand's blue to its pink. It is a lowercase sigma, the letter cryptography writes a signature
// with, and it is the "O" of "One" signed once. The stroke ends in a slanted
// cut, like the end of a pen line. `public/favicon.svg` is the same drawing.

type LogoMarkProps = {
  /** Layout only: its size. */
  className?: string;
};

/** The mark on its tile of the brand's blue. Decorative: the name is next to it. */
export function LogoMark({ className = "size-8" }: LogoMarkProps) {
  const id = useId();
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={`shrink-0 ${className}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={COLOR.brand} />
          <stop offset="1" stopColor={COLOR.accent} />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id})`} />
      <circle cx="13.8" cy="16" r="6.4" fill="none" stroke={COLOR.white} strokeWidth="3.6" />
      <path d="M13.8 7.8H26.4L24.5 11.4H13.8z" fill={COLOR.white} />
    </svg>
  );
}

/** The mark and the name: how OneSign signs the app. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[1.1875rem] font-semibold leading-none tracking-[-0.02em] text-ink">
        OneSign
      </span>
    </span>
  );
}
