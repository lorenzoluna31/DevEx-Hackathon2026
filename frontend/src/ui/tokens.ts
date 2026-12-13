// The design system: a ledger, not a showcase.
//
// OneSign moves people's money, so the interface is quiet and exact. Surfaces
// are flat white panels on a pale canvas, told apart by a hairline and by
// space; the one thing with a colour of its own is the account. Numbers lead:
// balances, amounts and countdowns are set large, in tabular figures.
//
// Colour says one thing at a time:
//
//   brand - Cardano blue: the main action, the place you are, the account;
//   ok    - it went well, or it is live: charged, active, funds untouched;
//   warn  - it waits for something: a delay, a step that is left;
//   bad   - it failed, was refused, or takes something away: an error, Revoke;
//   ink   - everything else, in three strengths.
//
// The values live in `index.css` as theme variables, from which Tailwind
// makes the utilities used here (`bg-brand`, `text-ink-2`, `border-line`…).
// Every class name is written out in full: Tailwind finds its classes by
// reading the sources, and does not see a name put together at run time.

/**
 * The palette as plain values, for what cannot take a class (the favicon, a
 * `theme-color`) and for the contrast tests. The same values as `index.css`.
 */
export const COLOR = {
  canvas: "#F3F5FB",
  surface: "#FFFFFF",
  sunken: "#F1F3F9",
  line: "#E3E7F0",
  lineStrong: "#C9D0DE",
  lineControl: "#7F8B9D",
  ink: "#0B1020",
  ink2: "#3B4558",
  ink3: "#5A6478",
  brand: "#0033AD",
  brandStrong: "#002A8F",
  brandDeep: "#002071",
  brandSoft: "#EDF2FF",
  brandLine: "#C5D3F5",
  brandOnDark: "#A9C0FF",
  brandInk: "#0033AD",
  accountEnd: "#BE185D",
  ok: "#0A6A3B",
  okSoft: "#E8F6EE",
  okLine: "#B4DFC5",
  okOnDark: "#5FD39A",
  warn: "#87490A",
  warnSoft: "#FFF5E0",
  warnLine: "#F0D08F",
  warnOnDark: "#F5C561",
  bad: "#B42318",
  badStrong: "#912018",
  badSolid: "#B42318",
  badSoft: "#FEF1EF",
  badLine: "#F3C1BB",
  badOnDark: "#FF8F85",
  off: "#E9EDF2",
  offInk: "#6B7888",
  toast: "#0B1020",
  white: "#FFFFFF",
  accent: "#BE185D",
  accentInk: "#BE185D",
  accentSoft: "#FDEEF5",
} as const;

/** What the dark theme changes in the palette: the same names, other values. */
export const COLOR_DARK = {
  canvas: "#080B14",
  surface: "#111726",
  sunken: "#171E30",
  line: "#232C42",
  lineStrong: "#35415E",
  lineControl: "#6F7F9E",
  ink: "#F2F5FB",
  ink2: "#BAC3D6",
  ink3: "#8E99B2",
  brandStrong: "#1444C4",
  brandSoft: "#121F45",
  brandLine: "#283B7C",
  brandInk: "#9DB8FF",
  ok: "#5FD39A",
  okSoft: "#0E2A1F",
  okLine: "#1F5A40",
  warn: "#F5C561",
  warnSoft: "#2E2410",
  warnLine: "#6B5420",
  bad: "#FF8F85",
  badSoft: "#33161A",
  badLine: "#7A2F2B",
  off: "#1B2438",
  offInk: "#7E8AA3",
  toast: "#1B2745",
  accentInk: "#F9A8D4",
  accentSoft: "#2E1222",
} as const;

/** How long things take to move, in ms: a press, and what opens. */
export const MOTION = { fast: 120, standard: 200 } as const;

// ---------------------------------------------------------------- surfaces

/** A panel: what a section of a view sits on. */
export const SURFACE = "rounded-card border border-line bg-surface shadow-card";

/** A well inside a panel: a figure, a quiet note, a row of a list. */
export const WELL = "rounded-control border border-line bg-sunken";

/** The frame of the sidebar and of the bars of a narrow screen. */
export const RAIL = "border-line bg-surface";

/** The scrim under a dialog, and the dialog's own panel. */
export const DIALOG_BACKDROP = "backdrop:bg-black/60";
export const DIALOG_PANEL = "rounded-panel border border-line bg-surface shadow-overlay";

/** A toast: ink, with white words on it. */
export const TOAST = "rounded-card border border-white/10 bg-toast text-white shadow-overlay";

/**
 * The account: the one surface with a colour of its own, and the one gradient
 * of the app. It is the brand's blue for most of its width and turns to a
 * deep pink at its far corner: the one place the pink of OneSign's first
 * design is kept. White reads on every stop of it.
 */
export const ACCOUNT_PANEL =
  "rounded-panel bg-brand bg-linear-to-br from-brand via-brand via-45% to-account-end text-white shadow-raised";

// ------------------------------------------------------------------- focus

/** The ring of whatever holds the keyboard's focus, on a light surface. */
export const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink";

/** The same ring on the account panel and on a toast. */
export const FOCUS_ON_DARK =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

// ----------------------------------------------------------------- buttons

/**
 * What every button shares: its shape, its press and its focus ring. A
 * disabled one is flat and grey, so it cannot be mistaken for one that works;
 * whoever disables it says why next to it.
 */
export const BTN_BASE =
  "relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control border " +
  "font-semibold select-none transition-colors duration-[120ms] ease-standard " +
  "enabled:cursor-pointer disabled:cursor-not-allowed " +
  "motion-reduce:transition-none";

/** A touch needs 44 px: the small size grows where the pointer is a finger. */
export const BTN_SIZE = {
  sm: "h-9 px-3 text-small pointer-coarse:h-11 pointer-coarse:px-4",
  md: "h-11 px-4 text-body",
  lg: "h-12 px-5 text-[1rem]",
} as const;

const BTN_OFF = "disabled:border-transparent disabled:bg-off disabled:text-off-ink";

/** The main action of a view or of a dialog. One per group. */
export const BTN_PRIMARY =
  `border-transparent bg-brand text-white enabled:hover:bg-brand-strong enabled:active:bg-brand-deep ${BTN_OFF} ${FOCUS}`;

/** The action next to the main one. */
export const BTN_SECONDARY =
  `border-line-strong bg-surface text-ink enabled:hover:bg-sunken enabled:active:bg-off ${BTN_OFF} ${FOCUS}`;

/** The least of the three: an action that is there for whoever looks for it. */
export const BTN_GHOST =
  "border-transparent bg-transparent text-brand-ink enabled:hover:bg-brand-soft enabled:active:bg-brand-line/60 " +
  `disabled:text-off-ink ${FOCUS}`;

/** What takes something away, where it is confirmed: Revoke, in its dialog. */
export const BTN_DANGER =
  `border-transparent bg-bad-solid text-white enabled:hover:bg-bad-strong enabled:active:bg-bad-strong ${BTN_OFF} ${FOCUS}`;

/** The same, where it is only offered: Revoke, in a row. */
export const BTN_DANGER_QUIET =
  `border-bad-line bg-surface text-bad enabled:hover:bg-bad-soft enabled:active:bg-bad-line/50 ${BTN_OFF} ${FOCUS}`;

/** The main action on the account panel: white, with the brand's blue on it. */
export const BTN_INVERSE =
  "border-transparent bg-white text-brand enabled:hover:bg-white/90 enabled:active:bg-white/80 " +
  `disabled:bg-white/25 disabled:text-white/70 ${FOCUS_ON_DARK}`;

/** The action next to it. */
export const BTN_INVERSE_QUIET =
  "border-white/35 bg-white/8 text-white enabled:hover:bg-white/16 enabled:active:bg-white/22 " +
  `disabled:border-white/15 disabled:text-white/60 ${FOCUS_ON_DARK}`;

/** A square button that holds an icon alone. It always needs an `aria-label`. */
export const BTN_ICON =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors duration-[120ms] " +
  "pointer-coarse:size-11 enabled:cursor-pointer enabled:hover:bg-sunken enabled:hover:text-ink " +
  `disabled:cursor-not-allowed disabled:text-line-strong ${FOCUS}`;

export const BTN_ICON_ON_DARK =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-control text-white/80 transition-colors duration-[120ms] " +
  "pointer-coarse:size-11 enabled:cursor-pointer enabled:hover:bg-white/14 enabled:hover:text-white " +
  `disabled:cursor-not-allowed disabled:text-white/40 ${FOCUS_ON_DARK}`;

// ------------------------------------------------------------------- forms

/** A field. Its edge is the one line dark enough to be read as a control. */
export const INPUT =
  "w-full rounded-control border border-line-control bg-surface px-3.5 text-body text-ink " +
  "transition-colors duration-[120ms] placeholder:text-ink-3 hover:border-ink-3 " +
  "focus-visible:border-brand-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-ink/25 " +
  "aria-invalid:border-bad aria-invalid:focus-visible:outline-bad/25";

export const LABEL = "text-small font-semibold text-ink";

// -------------------------------------------------------------------- text

/** The title of a section of a view. */
export const HEADING = "text-heading text-ink";

/** What names a value: the word over a figure, the head of a column. */
export const CAPTION = "text-small text-ink-3";

/** A sentence that explains: under a title, next to a control. */
export const PROSE = "text-body text-ink-2";

/** A figure that leads its panel: a balance. Tabular, so it does not jump. */
export const DISPLAY = "text-display tabular-nums";

/** A figure inside a panel: a countdown, an amount per period. */
export const FIGURE = "text-figure tabular-nums";

/** Hashes and addresses: every character counts, so each gets its own width. */
export const MONO = "font-mono text-[0.8125rem] leading-5 tracking-tight";

/** A link in running text. */
export const LINK =
  `rounded-sm font-medium text-brand-ink underline decoration-brand-line underline-offset-[3px] hover:decoration-brand-ink ${FOCUS}`;
