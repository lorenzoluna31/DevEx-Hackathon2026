import { describe, expect, it } from "vitest";

import {
  clockSkew,
  durationParts,
  formatAmount,
  formatClock,
  formatCountdown,
  formatDateTime,
  formatSignedAmount,
  initialsOf,
  parseAmount,
  shorten,
} from "./format";

const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);

describe("formatAmount", () => {
  it("writes base units as a decimal number", () => {
    expect(formatAmount(12_500_000n, 6)).toBe("12.5");
    expect(formatAmount(80_000_000n, 6)).toBe("80");
    expect(formatAmount(1n, 6)).toBe("0.000001");
    expect(formatAmount(0n, 6)).toBe("0");
    expect(formatAmount(42n, 0)).toBe("42");
  });

  it("groups thousands and marks decimals as the locale does", () => {
    expect(formatAmount(1_234_567_890_000n, 6, { locale: "en-US" })).toBe("1,234,567.89");
    expect(formatAmount(1_234_567_890_000n, 6, { locale: "es-AR" })).toBe("1.234.567,89");
  });

  it("cuts decimals off instead of rounding up", () => {
    expect(formatAmount(4_519_999n, 6, { maxFractionDigits: 2 })).toBe("4.51");
    expect(formatAmount(999_999n, 6, { maxFractionDigits: 2 })).toBe("0.99");
  });

  it("pads to the fewest decimals asked for", () => {
    const twoDecimals = { minFractionDigits: 2, maxFractionDigits: 2 };
    expect(formatAmount(80_000_000n, 6, twoDecimals)).toBe("80.00");
    expect(formatAmount(4_500_000n, 6, twoDecimals)).toBe("4.50");
  });

  it("marks what is lost with a minus sign, and zero with none", () => {
    expect(formatAmount(-20_000_000n, 6)).toBe("−20");
    expect(formatAmount(-1n, 6, { maxFractionDigits: 2 })).toBe("0");
  });
});

describe("formatSignedAmount", () => {
  it("marks what is gained with a plus sign", () => {
    expect(formatSignedAmount(150_000_000n, 6)).toBe("+150");
    expect(formatSignedAmount(-20_000_000n, 6)).toBe("−20");
    expect(formatSignedAmount(0n, 6)).toBe("0");
  });
});

describe("parseAmount", () => {
  it("reads what a person types, with a point or a comma", () => {
    expect(parseAmount("12.5", 6)).toBe(12_500_000n);
    expect(parseAmount("12,5", 6)).toBe(12_500_000n);
    expect(parseAmount(" 20 ", 6)).toBe(20_000_000n);
    expect(parseAmount("0.000001", 6)).toBe(1n);
    expect(parseAmount("5.", 6)).toBe(5_000_000n);
  });

  it("refuses what is not an amount of that token", () => {
    for (const text of ["", "abc", "-5", ".5", "1.000,5", "1 000", "1.0000001"]) {
      expect(parseAmount(text, 6), text).toBeNull();
    }
  });
});

describe("shorten", () => {
  it("leaves the middle of a long identifier out", () => {
    const address = "addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55";
    expect(shorten(address)).toBe("addr_test1wr…prkl55");
    expect(shorten("7bc99ed4079fbd5a47c773b5229f5502644721459a0b207aa67e07f6", 6, 4)).toBe(
      "7bc99e…07f6",
    );
  });

  it("leaves a short text as it is", () => {
    expect(shorten("OneSign")).toBe("OneSign");
  });
});

describe("formatCountdown", () => {
  it("counts minutes and seconds", () => {
    expect(formatCountdown(272_000)).toBe("04:32");
    expect(formatCountdown(59_001)).toBe("01:00");
  });

  it("reads 00:01 until the instant itself, and 00:00 from then on", () => {
    expect(formatCountdown(1)).toBe("00:01");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-5_000)).toBe("00:00");
  });

  it("adds hours and days when there are any", () => {
    expect(formatCountdown(3_872_000)).toBe("1:04:32");
    expect(formatCountdown(183_845_000)).toBe("2d 03:04:05");
  });
});

describe("durationParts", () => {
  it("names a length of time in its natural units", () => {
    expect(durationParts(300_000)).toEqual([{ count: 5, unit: "minute" }]);
    expect(durationParts(20_000)).toEqual([{ count: 20, unit: "second" }]);
    expect(durationParts(5_400_000)).toEqual([
      { count: 1, unit: "hour" },
      { count: 30, unit: "minute" },
    ]);
    expect(durationParts(2_592_000_000)).toEqual([{ count: 30, unit: "day" }]);
  });

  it("uses weeks for whole weeks only", () => {
    expect(durationParts(604_800_000)).toEqual([{ count: 1, unit: "week" }]);
    expect(durationParts(1_209_600_000)).toEqual([{ count: 2, unit: "week" }]);
    expect(durationParts(691_200_000)).toEqual([{ count: 8, unit: "day" }]);
  });

  it("calls anything under a second zero seconds", () => {
    expect(durationParts(500)).toEqual([{ count: 0, unit: "second" }]);
  });
});

describe("dates", () => {
  it("writes a day and a time as the locale does", () => {
    expect(formatDateTime(T0, "en-US", "UTC")).toMatch(/Dec 10.*12:00/);
    expect(formatDateTime(T0, "es-AR", "UTC")).toMatch(/10 dic.*12:00/);
    expect(formatClock(T0 + 5 * 60_000, "en-US", "UTC")).toBe("12:05");
  });
});

describe("clockSkew", () => {
  const local = T0;

  it("takes a block a little old for what it is: no skew", () => {
    expect(clockSkew(local - 10_000, local)).toBe(0);
    expect(clockSkew(local - 170_000, local)).toBe(0);
  });

  it("follows the chain when the local clock is behind it", () => {
    expect(clockSkew(local + 5_000, local)).toBe(5_000);
  });

  it("follows the chain when the local clock is far ahead of it", () => {
    expect(clockSkew(local - 600_000, local)).toBe(-600_000);
  });
});

describe("initialsOf", () => {
  it("takes the first letters of the first and last words", () => {
    expect(initialsOf("Demo API Pro")).toBe("DP");
    expect(initialsOf("Demo Analytics")).toBe("DA");
    expect(initialsOf("nube de fotos")).toBe("NF");
    expect(initialsOf("Comercio 7BC9")).toBe("C7");
  });

  it("takes one letter of a one-word name, and a mark of an empty one", () => {
    expect(initialsOf("  Gimnasio ")).toBe("G");
    expect(initialsOf("Ñandú")).toBe("Ñ");
    expect(initialsOf("   ")).toBe("?");
  });
});
