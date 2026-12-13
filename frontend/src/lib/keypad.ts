// The keypad of "Enviar" on a phone: what a key does to the amount being
// typed. Kept apart from the screen so that it can be tested without one.

/** The longest amount the keypad writes. */
export const AMOUNT_MAX = 12;

/** A key: a digit, the decimal separator of the language, or "back". */
export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "sep" | "back";

/**
 * The amount after a key. The keypad writes dollars: one separator, at most
 * two decimals, no zero in front ("0" then "5" is "5"), and "0," when the
 * separator comes first.
 */
export function pressKey(value: string, key: PadKey, separator: "," | "."): string {
  if (key === "back") return value.slice(0, -1);
  const at = value.search(/[.,]/);
  if (key === "sep") {
    if (at >= 0 || value.length >= AMOUNT_MAX - 1) return value;
    return value === "" ? `0${separator}` : value + separator;
  }
  if (value.length >= AMOUNT_MAX) return value;
  if (at >= 0 && value.length - at > 2) return value;
  if (value === "0") return key;
  return value + key;
}

/** The order of the keys on the pad, row by row. */
export const PAD: readonly PadKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "sep", "0", "back"];
