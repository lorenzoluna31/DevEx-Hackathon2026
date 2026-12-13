// How amounts, addresses and times are written on screen. Pure functions:
// the same input gives the same text, whatever the chain says.

const MINUS = "−";

type Separators = { format: Intl.NumberFormat; decimal: string };
const separatorsByLocale = new Map<string, Separators>();

/** The digit grouping and the decimal separator of a language. */
export function separators(locale: string): Separators {
  let found = separatorsByLocale.get(locale);
  if (found === undefined) {
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const decimal =
      new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === "decimal")
        ?.value ?? ".";
    found = { format, decimal };
    separatorsByLocale.set(locale, found);
  }
  return found;
}

export type AmountOptions = {
  /** A BCP 47 tag: it decides the grouping and the decimal mark. */
  locale?: string;
  /** The most decimals to show. Further ones are cut off, never rounded up. */
  maxFractionDigits?: number;
  /** The fewest decimals to show: zeros are added up to it. */
  minFractionDigits?: number;
};

/**
 * An amount in base units as a decimal number: 12_500_000 with 6 decimals is
 * "12.5". Decimals beyond `maxFractionDigits` are cut off, so a balance is
 * never shown as more than it is.
 */
export function formatAmount(
  quantity: bigint,
  decimals: number,
  options: AmountOptions = {},
): string {
  const { locale = "en-US" } = options;
  const max = Math.max(0, Math.min(options.maxFractionDigits ?? decimals, decimals));
  const min = Math.max(0, Math.min(options.minFractionDigits ?? 0, max));
  const base = 10n ** BigInt(decimals);
  const magnitude = quantity < 0n ? -quantity : quantity;

  const whole = magnitude / base;
  const fraction = (decimals === 0 ? "" : (magnitude % base).toString().padStart(decimals, "0"))
    .slice(0, max)
    .replace(/0+$/, "")
    .padEnd(min, "0");

  const { format, decimal } = separators(locale);
  const shownAsZero = whole === 0n && !/[1-9]/.test(fraction);
  const sign = quantity < 0n && !shownAsZero ? MINUS : "";
  return sign + format.format(whole) + (fraction === "" ? "" : decimal + fraction);
}

/** `formatAmount`, with a plus sign on what is gained. */
export function formatSignedAmount(
  quantity: bigint,
  decimals: number,
  options: AmountOptions = {},
): string {
  const text = formatAmount(quantity, decimals, options);
  return quantity > 0n && !text.startsWith(MINUS) ? `+${text}` : text;
}

/**
 * What a person typed as an amount ("12.5", "12,5"), in base units. `null`
 * when it is not a positive-or-zero number with at most `decimals` decimals.
 * When `locale` is given, accepts only that locale's decimal separator, so
 * three decimals ("1,250" in Spanish) are read as decimals; without one,
 * ambiguous thousands-separator shapes like "1,000" or "1.000" are refused.
 */
export function parseAmount(text: string, decimals: number, locale?: string): bigint | null {
  const trimmed = text.trim();
  if (locale !== undefined) {
    // The locale says which mark is the decimal one, so "1,250" in Spanish is
    // 1.25; the other mark is a thousands separator, and refused.
    const { decimal } = separators(locale);
    const other = decimal === "." ? "," : ".";
    if (trimmed.includes(other)) return null;
  } else if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(trimmed)) {
    // Without a locale, "1,000" or "1.000" could be either: refused.
    return null;
  }
  const match = /^(\d+)(?:[.,](\d*))?$/.exec(trimmed);
  if (match === null) return null;
  const [, whole = "0", fraction = ""] = match;
  if (fraction.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
}

/** A long identifier with its middle left out: "addr_test1wrk9…kl55". */
export function shorten(text: string, head = 12, tail = 6): string {
  return text.length <= head + tail + 1 ? text : `${text.slice(0, head)}…${text.slice(-tail)}`;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const pad = (value: number) => value.toString().padStart(2, "0");

/**
 * The time left, as a clock: "04:32", "1:04:32" from an hour on, "2d 03:04:32"
 * from a day on. It counts whole seconds still to go, so it reads "00:01"
 * until the instant itself, and "00:00" from then on.
 */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / SECOND));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

export type DurationUnit = "week" | "day" | "hour" | "minute" | "second";
export type DurationPart = { count: number; unit: DurationUnit };

/**
 * A length of time in its natural units: 300 000 ms is 5 minutes, 5 400 000 is
 * 1 hour and 30 minutes. Weeks are used only for whole weeks. Anything under
 * a second is left out; a length shorter than that is 0 seconds.
 */
export function durationParts(ms: number): DurationPart[] {
  let left = Math.max(0, Math.floor(ms / SECOND)) * SECOND;
  if (left === 0) return [{ count: 0, unit: "second" }];
  if (left % WEEK === 0) return [{ count: left / WEEK, unit: "week" }];
  const parts: DurationPart[] = [];
  for (const [unit, size] of [
    ["day", DAY],
    ["hour", HOUR],
    ["minute", MINUTE],
    ["second", SECOND],
  ] as const) {
    const count = Math.floor(left / size);
    if (count > 0) parts.push({ count, unit });
    left -= count * size;
  }
  return parts;
}

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

function dateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = dateTimeFormats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, options);
    dateTimeFormats.set(key, format);
  }
  return format;
}

/** A day and a time, in the person's own time zone: "11 dic, 00:10". */
export function formatDateTime(ms: number, locale = "en-US", timeZone?: string): string {
  return dateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(ms);
}

/** A time of day, in the person's own time zone: "00:10". */
export function formatClock(ms: number, locale = "en-US", timeZone?: string): string {
  return dateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(ms);
}

/**
 * How far the local clock is from the chain's, in ms to add to `Date.now()`.
 *
 * The latest block is normally a little old: up to a few minutes behind the
 * local clock is no skew at all. A block from the future, or one far in the
 * past, means the local clock is off, and the countdowns follow the chain.
 */
export function clockSkew(blockTime: number, localNow: number, tolerance = 3 * MINUTE): number {
  const behind = localNow - blockTime;
  return behind >= 0 && behind <= tolerance ? 0 : blockTime - localNow;
}

/**
 * The initials of a name for a round badge: the first letters of its first
 * and last words ("Demo API Pro" is "DP", "Demo Analytics" is "DA"), or the
 * first letter of a one-word name.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) return "?";
  const first = [...words[0]!][0]!;
  const last = words.length > 1 ? [...words[words.length - 1]!][0]! : "";
  return (first + last).toLocaleUpperCase();
}
