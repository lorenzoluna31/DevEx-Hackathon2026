import type { ReactNode } from "react";

// How something stands, in a word. A status is a dot and the word, with no
// box around it: the word says it, the dot's colour repeats it. A tag is a
// small label for a kind of thing or a count, and is the only one with a box.

const DOT = {
  ok: "bg-ok",
  brand: "bg-brand-ink",
  warn: "bg-warn",
  bad: "bg-bad",
  neutral: "bg-ink-3",
} as const;

const DOT_ON_DARK = {
  ok: "bg-ok-on-dark",
  brand: "bg-brand-on-dark",
  warn: "bg-warn-on-dark",
  bad: "bg-bad-on-dark",
  neutral: "bg-white/60",
} as const;

export type Tone = keyof typeof DOT;

type DotProps = {
  tone?: Tone;
  /** It is happening now: a ring widens around the dot, unless motion is reduced. */
  live?: boolean;
  /** For a dot on the account panel or on a toast. */
  onDark?: boolean;
};

/** The dot of a status, alone: next to a wallet that is connected, say. */
export function Dot({ tone = "ok", live = false, onDark = false }: DotProps) {
  const colour = (onDark ? DOT_ON_DARK : DOT)[tone];
  return (
    <span aria-hidden className="relative inline-flex size-2 shrink-0">
      {live && (
        <span className={`absolute inset-0 rounded-full motion-safe:animate-live ${colour}`} />
      )}
      <span className={`relative size-2 rounded-full ${colour}`} />
    </span>
  );
}

type StatusProps = DotProps & {
  children: ReactNode;
  /** Layout only. */
  className?: string;
};

/**
 * How a thing stands: `ok` for what went well or is live (active, charged),
 * `warn` for what waits (pending), `bad` for what was refused or taken away,
 * `neutral` for what is over.
 */
export function Status({ tone = "ok", live = false, onDark = false, children, className = "" }: StatusProps) {
  return (
    <span
      className={`inline-flex items-center gap-2 whitespace-nowrap text-small font-semibold ${
        onDark ? "text-white" : "text-ink"
      } ${className}`}
    >
      <Dot tone={tone} live={live} onDark={onDark} />
      {children}
    </span>
  );
}

const TAG = {
  neutral: "border-line bg-sunken text-ink-2",
  brand: "border-brand-line bg-brand-soft text-brand-ink",
  ok: "border-ok-line bg-ok-soft text-ok",
  warn: "border-warn-line bg-warn-soft text-warn",
  bad: "border-bad-line bg-bad-soft text-bad",
} as const;

type TagProps = {
  tone?: keyof typeof TAG;
  /** The name of a script: set in the monospaced face. */
  code?: boolean;
  children: ReactNode;
};

/** A small label: a count, a kind, the name of who refused. */
export function Tag({ tone = "neutral", code = false, children }: TagProps) {
  return (
    <span
      className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-caption font-semibold ${TAG[tone]} ${
        code ? "font-mono tracking-tight" : ""
      }`}
    >
      {children}
    </span>
  );
}
