import { Ban } from "lucide-react";
import type { ReactNode } from "react";

import { BADGE_ALERT, BADGE_BASE, BADGE_BLUE, BADGE_NEUTRAL, BADGE_PINK, DOT_PINK } from "./tokens";

const TONE = {
  pink: BADGE_PINK,
  neutral: BADGE_NEUTRAL,
  blue: BADGE_BLUE,
  alert: BADGE_ALERT,
} as const;

export type BadgeTone = keyof typeof TONE;

type BadgeProps = {
  /**
   * What the badge means: `pink` for alive and well (active, charged, live),
   * `alert` for taken away or refused (revoked, rejected), `neutral` and
   * `blue` for everything in between.
   */
  tone?: BadgeTone;
  /** A pink badge can carry its dot; `pulse` makes the dot breathe: it is live. */
  dot?: boolean;
  pulse?: boolean;
  children: ReactNode;
};

export function Badge({ tone = "neutral", dot = false, pulse = false, children }: BadgeProps) {
  return (
    <span className={`${BADGE_BASE} ${TONE[tone]}`}>
      {tone === "alert" && <Ban aria-hidden className="size-3.5 text-[#DC2626]" strokeWidth={2.5} />}
      {tone === "pink" && dot && <LiveDot pulse={pulse} />}
      {children}
    </span>
  );
}

/** The pink dot of whatever is live: a wallet that is connected, a network that answers. */
export function LiveDot({ pulse = false }: { pulse?: boolean }) {
  return (
    <span aria-hidden className="relative inline-flex size-2">
      {pulse && (
        <span className="absolute inset-0 rounded-full bg-[#F472B6] opacity-75 motion-safe:animate-ping" />
      )}
      <span className={`relative size-2 ${DOT_PINK}`} />
    </span>
  );
}
