import { describe, expect, it } from "vitest";

import { formatAmount, parseAmount } from "./format";

// Security audit, area C (frontend). What the amount fields of the deposit and
// payment forms read: an amount is never read as more than what was typed, and
// nothing but plain decimal digits is taken. Each passes while that holds.

describe("audit: an amount typed into a form", () => {
  it("is not read from a sign, an exponent, another base or other digits", () => {
    const refused = [
      "-5",
      "+5",
      "−5",
      "1e3",
      "1E3",
      "0x10",
      "0b11",
      "1_000",
      "1 000",
      "1 000", // a no-break space, as some locales group
      "1'000",
      "٣", // Arabic-Indic three
      "१२", // Devanagari twelve
      "１２", // full-width twelve
      "Infinity",
      "NaN",
      "12tUSDM",
      "1.2.3",
      "1,2,3",
      "1.000,5",
      "1,000.5",
      ".",
      ",5",
    ];
    for (const text of refused) expect(parseAmount(text, 6), JSON.stringify(text)).toBeNull();
  });

  it("is never negative, and never has more decimals than the token", () => {
    for (const text of ["0", "0.0", "00012", "7", "7.123456", "0,000001"]) {
      const read = parseAmount(text, 6);
      expect(read, text).not.toBeNull();
      expect((read ?? -1n) >= 0n, text).toBe(true);
    }
    expect(parseAmount("0.0000001", 6)).toBeNull();
    expect(parseAmount("1.5", 0)).toBeNull();
    expect(parseAmount("3", 0)).toBe(3n);
  });

  it("is exact for figures a Number cannot hold", () => {
    expect(parseAmount("9007199254740993", 6)).toBe(9_007_199_254_740_993_000_000n);
    expect(parseAmount("123456789012345678901234567890.123456", 6)).toBe(
      123_456_789_012_345_678_901_234_567_890_123_456n,
    );
  });

  it("refuses ambiguous thousands-separator shapes and respects the active locale (OS-20)", () => {
    // "1,000" and "1.000" are ambiguous between thousands and decimals: refused.
    for (const text of ["1,000", "1.000", "25,000", "999.999"]) {
      expect(parseAmount(text, 6), text).toBeNull();
    }
    // Unambiguous decimals (including leading 0) still parse.
    for (const text of ["0.001", "0,001", "1,5", "1.5", "12", "0,1"]) {
      const read = parseAmount(text, 6);
      expect(read, text).not.toBeNull();
      const largest = BigInt(text.replace(/[.,]/g, "")) * 1_000_000n;
      expect((read ?? largest + 1n) <= largest, text).toBe(true);
    }
    expect(parseAmount("12.5", 6, "en-US")).toBe(12_500_000n);
    expect(parseAmount("12,5", 6, "en-US")).toBeNull();
    expect(parseAmount("12,5", 6, "es-AR")).toBe(12_500_000n);
    expect(parseAmount("12.5", 6, "es-AR")).toBeNull();
    // With a locale, three decimals are decimals, not a thousands separator.
    expect(parseAmount("1,250", 6, "es-AR")).toBe(1_250_000n);
    expect(parseAmount("12.500", 6, "en-US")).toBe(12_500_000n);
    expect(parseAmount("1.250", 6, "es-AR")).toBeNull();
  });
});

describe("audit: an amount written on screen", () => {
  it("is cut off, never rounded up, in both languages", () => {
    for (const locale of ["en-US", "es-AR"]) {
      const two = { locale, minFractionDigits: 2, maxFractionDigits: 2 };
      expect(formatAmount(19_999_999n, 6, two).replace(",", ".")).toBe("19.99");
      expect(formatAmount(999_999n, 6, two).replace(",", ".")).toBe("0.99");
      expect(formatAmount(1n, 6, two).replace(",", ".")).toBe("0.00");
    }
  });
});
