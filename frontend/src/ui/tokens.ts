// The design system: Liquid Glass with 3D reliefs.
//
// Glass is the material. A surface is a translucent white pane with a blur
// behind it, a bright bevel on its top edge and a faint dark one underneath;
// a button is a small solid block, lit from above, that sinks a pixel when it
// is pressed. Colour is used for meaning:
//
//   blue  - the brand and the main action;
//   pink  - what is alive and well: active, charged, OK, live;
//   dark  - what was taken away or refused (revoked, rejected), marked with a
//           red edge and a red icon, never with a pink or reddish fill;
//   red   - solid, for real errors only.
//
// Every class name here is written out in full: Tailwind finds its classes by
// reading the sources, and does not see a name that is put together at run
// time.

/**
 * The palette as plain values, for what cannot take a class (the chart) and
 * for the contrast tests.
 */
export const COLOR = {
  blue: "#0033AD",
  blueLight: "#1952E0",
  blueDeep: "#002685",
  indigo: "#3B3CE0",
  cyan: "#38BDF8",
  pink: "#EC4899",
  pinkLight: "#F472B6",
  pinkGlow: "#F9A8D4",
  pinkSoft: "#FCE7F3",
  pinkEdge: "#FBCFE8",
  pinkText: "#BE185D",
  ink: "#0F172A",
  slate600: "#475569",
  slate500: "#64748B",
  slate400: "#94A3B8",
  red: "#DC2626",
  white: "#FFFFFF",
} as const;

// --------------------------------------------------------------- the page

/** The page: a pale wash from blue to pink, under the orbs of `ORBS`. */
export const PAGE_BACKGROUND = "bg-linear-to-br from-[#EEF4FF] via-[#F4F8FC] to-[#FCEFF7]";

/** Four out-of-focus lights behind everything: two blues and two pinks. */
export const ORBS = [
  "-left-40 -top-48 size-[34rem] bg-[#0033AD]/14 blur-[100px]",
  "-right-32 top-[6%] size-[30rem] bg-[#38BDF8]/16 blur-[90px]",
  "-bottom-48 left-[16%] size-[32rem] bg-[#EC4899]/18 blur-[100px]",
  "bottom-[4%] -right-24 size-[28rem] bg-[#F472B6]/22 blur-[90px]",
] as const;

// ---------------------------------------------------------------- surfaces

/** A pane of glass: what every card is made of. It lifts a little on hover. */
export const GLASS_CARD =
  "rounded-3xl border border-white/85 bg-white/68 backdrop-blur-xl " +
  "shadow-[0_18px_40px_-18px_rgba(15,23,42,0.10),0_10px_28px_-14px_rgba(0,51,173,0.06),inset_0_1.5px_1px_rgba(255,255,255,0.95),inset_0_-1.5px_2px_rgba(15,23,42,0.04)] " +
  "transition-transform duration-300 ease-out hover:-translate-y-0.5 " +
  "motion-reduce:transition-none motion-reduce:hover:translate-y-0";

/** A well pressed into a card: for figures, fields and quiet notes. */
export const GLASS_INSET =
  "rounded-2xl border border-white/75 bg-slate-100/55 backdrop-blur-md " +
  "shadow-[inset_0_2px_6px_rgba(15,23,42,0.07),0_1px_0_rgba(255,255,255,0.9)]";

/** A small raised tile of white glass: the capsule of an icon. */
export const GLASS_CAPSULE =
  "border border-white bg-white/90 " +
  "shadow-[0_6px_14px_-6px_rgba(15,23,42,0.22),inset_0_1.5px_1px_rgba(255,255,255,1),inset_0_-1.5px_2px_rgba(15,23,42,0.06)]";

/** The frame of the sidebar and of the bottom bar. */
export const GLASS_RAIL =
  "border border-white/85 bg-white/62 backdrop-blur-2xl " +
  "shadow-[0_18px_44px_-18px_rgba(15,23,42,0.16),0_8px_24px_-12px_rgba(0,51,173,0.08),inset_0_1.5px_1px_rgba(255,255,255,0.95),inset_0_-1.5px_2px_rgba(15,23,42,0.04)]";

/** The scrim under a modal, and the modal's own card. */
export const MODAL_BACKDROP = "backdrop:bg-slate-900/35 backdrop:backdrop-blur-md";
export const MODAL_CARD =
  "rounded-3xl border border-white/80 bg-white/85 backdrop-blur-2xl " +
  "shadow-[0_32px_80px_-24px_rgba(15,23,42,0.45),inset_0_1.5px_1px_rgba(255,255,255,0.95)]";

/** A toast: dark glass. */
export const TOAST =
  "rounded-2xl border border-white/20 bg-[#0F172A]/85 text-white backdrop-blur-xl " +
  "shadow-[0_18px_40px_-14px_rgba(15,23,42,0.6),inset_0_1px_0_rgba(255,255,255,0.12)]";

// ----------------------------------------------------------------- buttons

/** What every button shares: its shape, its press, its focus ring, and how it looks disabled. */
export const BTN_BASE =
  "relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap border font-semibold " +
  "select-none transition-[transform,box-shadow,filter,opacity] duration-150 ease-out " +
  "enabled:cursor-pointer enabled:hover:brightness-[1.07] enabled:active:translate-y-[1px] enabled:active:brightness-95 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033AD] " +
  // Disabled is flat: no lift, no glow, washed out. It cannot be mistaken for a button that works.
  "disabled:cursor-not-allowed disabled:opacity-45 disabled:saturate-50 disabled:shadow-none " +
  "motion-reduce:transition-none";

export const BTN_SIZE = {
  sm: "h-9 rounded-xl px-3.5 text-[0.8125rem]",
  md: "h-11 rounded-2xl px-5 text-[0.9375rem]",
  // 19 px bold counts as large text for WCAG: see BTN_PINK_3D.
  lg: "h-14 rounded-[1.125rem] px-6 text-[1.1875rem] font-bold",
} as const;

/** The main action. */
export const BTN_BLUE_3D =
  "border-white/20 bg-linear-to-b from-[#1952E0] via-[#0033AD] to-[#002685] text-white " +
  "shadow-[0_12px_26px_-10px_rgba(0,51,173,0.48),inset_0_1.5px_1px_rgba(255,255,255,0.38),inset_0_-2px_2px_rgba(0,38,133,0.55)]";

/**
 * The action that adds: Deposit. A specular bevel on top, the pink in the
 * middle, its shadow underneath.
 *
 * White on `#EC4899` is 3.5:1, which passes WCAG AA for large text only: use
 * it at `BTN_SIZE.lg`, never for small labels. The light stop is kept to the
 * top edge so the label sits on the pink and the darker pink below it.
 */
export const BTN_PINK_3D =
  "border-white/25 bg-linear-to-b from-[#F9A8D4] via-[#EC4899] via-30% to-[#BE185D] text-white " +
  "[text-shadow:0_1px_1px_rgba(131,24,67,0.55)] " +
  "shadow-[0_12px_26px_-10px_rgba(236,72,153,0.5),inset_0_1.5px_1px_rgba(255,255,255,0.7),inset_0_-2px_2px_rgba(157,23,77,0.5)]";

/** The second action, next to a blue or a pink one. */
export const BTN_DARK_3D =
  "border-white/10 bg-linear-to-b from-[#273549] via-[#0F172A] to-[#080D1A] text-white " +
  "shadow-[0_12px_26px_-10px_rgba(15,23,42,0.5),inset_0_1.5px_1px_rgba(255,255,255,0.22),inset_0_-2px_2px_rgba(0,0,0,0.5)]";

/** A quiet button made of the same glass as the cards. */
export const BTN_GLASS =
  "border-slate-900/10 bg-white/80 text-[#0F172A] backdrop-blur-md " +
  "shadow-[0_8px_18px_-10px_rgba(15,23,42,0.28),inset_0_1.5px_1px_rgba(255,255,255,1),inset_0_-1.5px_2px_rgba(15,23,42,0.06)]";

/**
 * What takes something away: Revoke. Dark, with a red edge; its icon is red
 * too. Pink means "alive" here, so nothing that removes is tinted towards it.
 */
export const BTN_REVOKE =
  "border-[#DC2626] bg-linear-to-b from-[#1E293B] to-[#0F172A] text-slate-50 " +
  "shadow-[0_10px_22px_-10px_rgba(15,23,42,0.55),inset_0_1.5px_1px_rgba(255,255,255,0.16)]";

/** A square button that holds an icon alone. It always needs an `aria-label`. */
export const BTN_ICON =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-slate-500 " +
  "transition-colors enabled:cursor-pointer enabled:hover:bg-white/80 enabled:hover:text-[#0F172A] " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033AD] " +
  "disabled:cursor-not-allowed disabled:opacity-40";

// ------------------------------------------------------------------ badges

export const BADGE_BASE =
  "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold";

/** Alive and well: active, charged, OK, live. `#BE185D` on `#FCE7F3` is 5.1:1. */
export const BADGE_PINK = "border-[#FBCFE8] bg-[#FCE7F3] text-[#BE185D]";

/** Neither good nor bad: pending, ended. */
export const BADGE_NEUTRAL = "border-white/80 bg-slate-100/80 text-slate-600";

/** A fact about the brand's side: a step that is ours, a plan. */
export const BADGE_BLUE = "border-[#0033AD]/15 bg-[#0033AD]/8 text-[#0033AD]";

/** Taken away or refused: revoked, rejected. Dark, with a red edge and a red icon. */
export const BADGE_ALERT = "border-[#DC2626] bg-[#0F172A] text-slate-100";

/** The dot of a pink badge, of the logo and of whatever is live: pink, with its glow. */
export const DOT_PINK = "rounded-full bg-[#EC4899] shadow-[0_0_10px_2px_rgba(249,168,212,0.95)]";

// ------------------------------------------------------------------- forms

export const INPUT =
  "w-full rounded-2xl border border-white/75 bg-slate-100/60 px-4 text-[0.9375rem] text-[#0F172A] " +
  "shadow-[inset_0_2px_6px_rgba(15,23,42,0.08),0_1px_0_rgba(255,255,255,0.9)] " +
  "placeholder:text-slate-400 " +
  "focus-visible:border-[#0033AD]/40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0033AD] " +
  "aria-invalid:border-[#DC2626]";

export const LABEL = "text-sm font-semibold text-[#0F172A]";

// -------------------------------------------------------------------- text

/** A card's title. */
export const CARD_TITLE = "text-lg font-bold tracking-[-0.01em] text-[#0F172A]";

/** Metadata under or beside a value. */
export const META = "text-[0.8125rem] text-slate-500";

/** Hashes and addresses: every character counts, so each gets its own width. */
export const MONO = "font-mono text-[0.8125rem] tracking-tight";

/** An error that is real: solid red, white on it. */
export const ERROR_SOLID = "bg-[#DC2626] text-white";
